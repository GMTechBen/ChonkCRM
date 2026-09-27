package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/livegiving"
)

// liveChannel is the Postgres LISTEN/NOTIFY channel carrying moment ids that
// changed. Any API instance that records a gift NOTIFYs it; every instance's
// listener wakes, rebuilds that moment's snapshot, and pushes to its SSE clients.
const liveChannel = "opencrm_live"

// liveHub fans out per-moment snapshot pushes to connected SSE clients (gala
// displays). It needs no external broker — Postgres LISTEN/NOTIFY is the bus, so
// it works across multiple API instances and stays within the local-first,
// plain-Postgres constraints.
type liveHub struct {
	db  *pgxpool.Pool
	log *slog.Logger
	lg  *livegiving.Service

	mu   sync.Mutex
	subs map[string]map[chan []byte]struct{} // momentID -> subscriber channels
}

func newLiveHub(db *pgxpool.Pool, log *slog.Logger, lg *livegiving.Service) *liveHub {
	return &liveHub{db: db, log: log, lg: lg, subs: map[string]map[chan []byte]struct{}{}}
}

func (h *liveHub) subscribe(moment string) chan []byte {
	ch := make(chan []byte, 8)
	h.mu.Lock()
	if h.subs[moment] == nil {
		h.subs[moment] = map[chan []byte]struct{}{}
	}
	h.subs[moment][ch] = struct{}{}
	h.mu.Unlock()
	return ch
}

func (h *liveHub) unsubscribe(moment string, ch chan []byte) {
	h.mu.Lock()
	if set := h.subs[moment]; set != nil {
		delete(set, ch)
		if len(set) == 0 {
			delete(h.subs, moment)
		}
	}
	h.mu.Unlock()
}

func (h *liveHub) broadcast(moment string, data []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs[moment] {
		select {
		case ch <- data:
		default: // drop for a slow client; the next snapshot supersedes it anyway
		}
	}
}

// notify tells all instances that a moment changed. Called after recording a gift.
func (h *liveHub) notify(ctx context.Context, momentID string) {
	if _, err := h.db.Exec(ctx, `SELECT pg_notify($1, $2)`, liveChannel, momentID); err != nil {
		h.log.Warn("live notify", "err", err)
	}
}

// listen consumes NOTIFYs on a dedicated connection for the process lifetime,
// rebuilding and broadcasting the affected moment's snapshot. Reconnects on error.
func (h *liveHub) listen(ctx context.Context) {
	for ctx.Err() == nil {
		if err := h.listenOnce(ctx); err != nil && ctx.Err() == nil {
			h.log.Warn("live listen; retrying", "err", err)
			time.Sleep(2 * time.Second)
		}
	}
}

func (h *liveHub) listenOnce(ctx context.Context) error {
	conn, err := h.db.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()
	if _, err := conn.Exec(ctx, "LISTEN "+liveChannel); err != nil {
		return err
	}
	for {
		n, err := conn.Conn().WaitForNotification(ctx)
		if err != nil {
			return err
		}
		momentID := n.Payload
		snap, err := h.lg.Snapshot(ctx, momentID)
		if err != nil {
			h.log.Warn("live snapshot", "moment", momentID, "err", err)
			continue
		}
		if b, err := json.Marshal(snap); err == nil {
			h.broadcast(momentID, b)
		}
	}
}

// serveSSE streams live snapshots for a moment (by slug) to a browser EventSource.
// Mounted as a raw handler (Huma can't stream). Public: no auth, wildcard CORS is
// already applied by corsMiddleware for /public/*.
func (h *liveHub) serveSSE(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("slug")
	m, err := h.lg.GetMomentBySlug(r.Context(), slug)
	if err != nil {
		http.Error(w, "moment not found", http.StatusNotFound)
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no") // stop nginx/proxies buffering the stream
	w.WriteHeader(http.StatusOK)

	ch := h.subscribe(m.ID)
	defer h.unsubscribe(m.ID, ch)

	// Send the current state immediately so a fresh (or reconnecting) display is
	// correct before any new gift arrives.
	if snap, err := h.lg.Snapshot(r.Context(), m.ID); err == nil {
		if b, err := json.Marshal(snap); err == nil {
			writeSSE(w, flusher, b)
		}
	}

	heartbeat := time.NewTicker(20 * time.Second)
	defer heartbeat.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case b := <-ch:
			writeSSE(w, flusher, b)
		case <-heartbeat.C:
			fmt.Fprint(w, ": ping\n\n") // comment line keeps the connection alive
			flusher.Flush()
		}
	}
}

func writeSSE(w http.ResponseWriter, flusher http.Flusher, b []byte) {
	fmt.Fprintf(w, "data: %s\n\n", b)
	flusher.Flush()
}
