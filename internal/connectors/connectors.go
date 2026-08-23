// Package connectors is the pluggable integration framework: register a
// Connector implementation once and it becomes runnable from config + the API.
// Ships CSV-export and outbound-webhook reference connectors. This is the "export
// to / plug into any data source" story — new connectors are added here, not by
// rewriting core.
package connectors

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// ErrNotFound is returned when a connector is missing.
var ErrNotFound = errors.New("connectors: not found")

// Connector is a pluggable integration. Run performs the integration with the
// stored config and returns a human-readable detail string.
type Connector interface {
	Kind() string
	Run(ctx context.Context, cfg map[string]any) (string, error)
}

// Service manages + runs connectors.
type Service struct {
	db       *pgxpool.Pool
	registry map[string]Connector
}

// New builds the service with the built-in connectors registered.
func New(db *pgxpool.Pool, blob ports.BlobStore) *Service {
	s := &Service{db: db, registry: map[string]Connector{}}
	s.register(&CSVExport{db: db, blob: blob})
	s.register(&WebhookConnector{})
	return s
}

func (s *Service) register(c Connector) { s.registry[c.Kind()] = c }

// Kinds lists the available connector kinds.
func (s *Service) Kinds() []string {
	out := make([]string, 0, len(s.registry))
	for k := range s.registry {
		out = append(out, k)
	}
	return out
}

// ConnectorRow is a stored connector.
type ConnectorRow struct {
	ID       string         `json:"id"`
	Name     string         `json:"name"`
	Kind     string         `json:"kind"`
	Config   map[string]any `json:"config"`
	IsActive bool           `json:"is_active"`
}

// Create registers a configured connector.
func (s *Service) Create(ctx context.Context, name, kind string, config map[string]any) (*ConnectorRow, error) {
	if _, ok := s.registry[kind]; !ok {
		return nil, fmt.Errorf("unknown connector kind %q (available: %v)", kind, s.Kinds())
	}
	if config == nil {
		config = map[string]any{}
	}
	c := &ConnectorRow{Name: name, Kind: kind, Config: config, IsActive: true}
	err := s.db.QueryRow(ctx, `INSERT INTO connectors (name, kind, config) VALUES ($1,$2,$3) RETURNING id::text`,
		name, kind, config).Scan(&c.ID)
	return c, err
}

// List returns configured connectors.
func (s *Service) List(ctx context.Context) ([]ConnectorRow, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, name, kind, config, is_active FROM connectors ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ConnectorRow{}
	for rows.Next() {
		var c ConnectorRow
		if err := rows.Scan(&c.ID, &c.Name, &c.Kind, &c.Config, &c.IsActive); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// Run executes a connector and logs the outcome.
func (s *Service) Run(ctx context.Context, id string) (string, error) {
	var kind string
	var cfg map[string]any
	err := s.db.QueryRow(ctx, `SELECT kind, config FROM connectors WHERE id=$1 AND is_active`, id).Scan(&kind, &cfg)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	conn, ok := s.registry[kind]
	if !ok {
		return "", fmt.Errorf("connector kind %q not registered", kind)
	}
	detail, runErr := conn.Run(ctx, cfg)
	status := "ok"
	if runErr != nil {
		status = "failed"
		detail = runErr.Error()
	}
	_, _ = s.db.Exec(ctx, `INSERT INTO connector_runs (connector_id, status, detail) VALUES ($1,$2,$3)`, id, status, detail)
	return detail, runErr
}

// ---------- CSV export ----------

// CSVExport writes contacts to a CSV in object storage and returns its key.
type CSVExport struct {
	db   *pgxpool.Pool
	blob ports.BlobStore
}

func (c *CSVExport) Kind() string { return "csv_export" }

func (c *CSVExport) Run(ctx context.Context, cfg map[string]any) (string, error) {
	rows, err := c.db.Query(ctx, `SELECT c.display_name, COALESCE(e.address,'')
		FROM contacts c LEFT JOIN emails e ON e.contact_id=c.id AND e.is_primary
		WHERE c.deleted_at IS NULL ORDER BY lower(c.display_name)`)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{"display_name", "email"})
	n := 0
	for rows.Next() {
		var name, email string
		if err := rows.Scan(&name, &email); err != nil {
			return "", err
		}
		_ = w.Write([]string{name, email})
		n++
	}
	w.Flush()
	if err := rows.Err(); err != nil {
		return "", err
	}
	key := fmt.Sprintf("exports/contacts-%d.csv", time.Now().UnixNano())
	if c.blob != nil {
		if err := c.blob.Put(ctx, key, "text/csv", bytes.NewReader(buf.Bytes())); err != nil {
			return "", err
		}
	}
	return fmt.Sprintf("exported %d contacts to %s (%d bytes)", n, key, buf.Len()), nil
}

// ---------- Outbound webhook ----------

// WebhookConnector POSTs a JSON body to a configured URL (config: url, payload).
type WebhookConnector struct{}

func (WebhookConnector) Kind() string { return "webhook" }

func (WebhookConnector) Run(ctx context.Context, cfg map[string]any) (string, error) {
	url, _ := cfg["url"].(string)
	if url == "" {
		return "", errors.New("webhook connector requires config.url")
	}
	payload := cfg["payload"]
	if payload == nil {
		payload = map[string]any{"ping": true}
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("webhook returned HTTP %d", resp.StatusCode)
	}
	return fmt.Sprintf("POST %s -> %d", url, resp.StatusCode), nil
}
