package comms

import (
	"context"
	"encoding/base64"
	"errors"
	"net/url"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
)

// transparent1x1GIF is a 43-byte transparent GIF returned by the open-tracking pixel.
var transparent1x1GIF, _ = base64.StdEncoding.DecodeString(
	"R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7")

// PixelGIF returns the transparent tracking-pixel bytes.
func PixelGIF() []byte { return transparent1x1GIF }

var hrefRe = regexp.MustCompile(`(?i)href="(https?://[^"]+)"`)

// injectTracking rewrites http(s) links to route through the click endpoint and
// appends a transparent open-tracking pixel. It is a no-op when trackBase is empty.
func (s *Service) injectTracking(body, token string) string {
	if s.trackBase == "" {
		return body
	}
	base := strings.TrimRight(s.trackBase, "/")
	tracked := hrefRe.ReplaceAllStringFunc(body, func(m string) string {
		sub := hrefRe.FindStringSubmatch(m)
		if len(sub) != 2 {
			return m
		}
		return `href="` + base + "/t/c/" + token + "?u=" + url.QueryEscape(sub[1]) + `"`
	})
	pixel := `<img src="` + base + "/t/o/" + token + `" width="1" height="1" alt="" style="display:none"/>`
	if i := strings.LastIndex(strings.ToLower(tracked), "</body>"); i >= 0 {
		return tracked[:i] + pixel + tracked[i:]
	}
	return tracked + pixel
}

// RecordOpen attributes an open to a send token (idempotent on opened_at).
func (s *Service) RecordOpen(ctx context.Context, token string) {
	var id string
	err := s.db.QueryRow(ctx, `UPDATE email_sends SET opened_at=COALESCE(opened_at, now())
		WHERE track_token=$1 RETURNING id::text`, token).Scan(&id)
	if err != nil {
		return
	}
	_, _ = s.db.Exec(ctx, `INSERT INTO email_events (email_send_id, type) VALUES ($1,'open')`, id)
}

// RecordClick attributes a click to a send token and returns the destination URL
// to redirect to. A click implies an open, so opened_at is stamped too.
func (s *Service) RecordClick(ctx context.Context, token, dest string) string {
	if dest == "" || !(strings.HasPrefix(dest, "http://") || strings.HasPrefix(dest, "https://")) {
		dest = s.trackBase
	}
	var id string
	err := s.db.QueryRow(ctx, `UPDATE email_sends
		SET clicked_at=COALESCE(clicked_at, now()), opened_at=COALESCE(opened_at, now())
		WHERE track_token=$1 RETURNING id::text`, token).Scan(&id)
	if err == nil {
		_, _ = s.db.Exec(ctx, `INSERT INTO email_events (email_send_id, type, url) VALUES ($1,'click',$2)`, id, dest)
	}
	return dest
}

// ---------- Analytics ----------

// EmailTemplateStat is per-template email performance.
type EmailTemplateStat struct {
	TemplateID string  `json:"template_id"`
	Name       string  `json:"name"`
	Sent       int64   `json:"sent"`
	Opened     int64   `json:"opened"`
	Clicked    int64   `json:"clicked"`
	OpenRate   float64 `json:"open_rate"`
	ClickRate  float64 `json:"click_rate"`
}

// EmailDayPoint is one day of the email timeline.
type EmailDayPoint struct {
	Day     string `json:"day"`
	Sent    int64  `json:"sent"`
	Opened  int64  `json:"opened"`
	Clicked int64  `json:"clicked"`
}

// EmailLinkStat is a clicked link with its count.
type EmailLinkStat struct {
	URL    string `json:"url"`
	Clicks int64  `json:"clicks"`
}

// EmailAnalytics is the comms performance dashboard rollup.
type EmailAnalytics struct {
	TotalSent  int64               `json:"total_sent"`
	Opened     int64               `json:"opened"`
	Clicked    int64               `json:"clicked"`
	Suppressed int64               `json:"suppressed"`
	Failed     int64               `json:"failed"`
	OpenRate   float64             `json:"open_rate"`
	ClickRate  float64             `json:"click_rate"`
	ByTemplate []EmailTemplateStat `json:"by_template"`
	Timeline   []EmailDayPoint     `json:"timeline"`
	TopLinks   []EmailLinkStat     `json:"top_links"`
}

func rate(num, den int64) float64 {
	if den == 0 {
		return 0
	}
	return float64(num) / float64(den) * 100
}

// Analytics computes email open/click performance across all sends.
func (s *Service) Analytics(ctx context.Context) (*EmailAnalytics, error) {
	a := &EmailAnalytics{ByTemplate: []EmailTemplateStat{}, Timeline: []EmailDayPoint{}, TopLinks: []EmailLinkStat{}}
	if err := s.db.QueryRow(ctx, `SELECT
		count(*) FILTER (WHERE status IN ('sent','sending')),
		count(*) FILTER (WHERE opened_at IS NOT NULL),
		count(*) FILTER (WHERE clicked_at IS NOT NULL),
		count(*) FILTER (WHERE status='suppressed'),
		count(*) FILTER (WHERE status='failed')
		FROM email_sends`).Scan(&a.TotalSent, &a.Opened, &a.Clicked, &a.Suppressed, &a.Failed); err != nil {
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
	}
	a.OpenRate = rate(a.Opened, a.TotalSent)
	a.ClickRate = rate(a.Clicked, a.TotalSent)

	rows, err := s.db.Query(ctx, `SELECT COALESCE(t.id::text,''), COALESCE(t.name,'(no template)'),
		count(*) FILTER (WHERE e.status IN ('sent','sending')),
		count(*) FILTER (WHERE e.opened_at IS NOT NULL),
		count(*) FILTER (WHERE e.clicked_at IS NOT NULL)
		FROM email_sends e LEFT JOIN message_templates t ON t.id=e.template_id
		GROUP BY t.id, t.name ORDER BY 3 DESC LIMIT 50`)
	if err == nil {
		for rows.Next() {
			var ts EmailTemplateStat
			if rows.Scan(&ts.TemplateID, &ts.Name, &ts.Sent, &ts.Opened, &ts.Clicked) == nil {
				ts.OpenRate = rate(ts.Opened, ts.Sent)
				ts.ClickRate = rate(ts.Clicked, ts.Sent)
				a.ByTemplate = append(a.ByTemplate, ts)
			}
		}
		rows.Close()
	}

	trows, err := s.db.Query(ctx, `SELECT to_char(date_trunc('day', created_at),'YYYY-MM-DD'),
		count(*) FILTER (WHERE status IN ('sent','sending')),
		count(*) FILTER (WHERE opened_at IS NOT NULL),
		count(*) FILTER (WHERE clicked_at IS NOT NULL)
		FROM email_sends WHERE created_at > now() - interval '30 days'
		GROUP BY 1 ORDER BY 1`)
	if err == nil {
		for trows.Next() {
			var d EmailDayPoint
			if trows.Scan(&d.Day, &d.Sent, &d.Opened, &d.Clicked) == nil {
				a.Timeline = append(a.Timeline, d)
			}
		}
		trows.Close()
	}

	lrows, err := s.db.Query(ctx, `SELECT url, count(*) FROM email_events
		WHERE type='click' AND url IS NOT NULL GROUP BY url ORDER BY 2 DESC LIMIT 10`)
	if err == nil {
		for lrows.Next() {
			var l EmailLinkStat
			if lrows.Scan(&l.URL, &l.Clicks) == nil {
				a.TopLinks = append(a.TopLinks, l)
			}
		}
		lrows.Close()
	}
	return a, nil
}
