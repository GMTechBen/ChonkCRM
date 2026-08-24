// Package ai is the CRM's intelligence layer. It is deliberately thin: the heavy
// lifting (embeddings + chat) lives behind the ports.LLM adapter, so this package
// stays vendor-neutral. It provides semantic search (pgvector), a rule-based donor
// RFM score (no LLM needed — always available), and LLM-backed insights, email
// drafting, and natural-language "ask your CRM" (retrieval-augmented).
package ai

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// Service is the AI layer.
type Service struct {
	db  *pgxpool.Pool
	llm ports.LLM
}

// New builds the AI service.
func New(db *pgxpool.Pool, llm ports.LLM) *Service { return &Service{db: db, llm: llm} }

// Enabled reports whether an LLM endpoint is configured. Donor scoring works
// regardless; the LLM-backed features (search/insights/draft/ask) require this.
func (s *Service) Enabled() bool { return s.llm != nil && s.llm.Enabled() }

// ---------------------------------------------------------------------------
// Embeddings + semantic search
// ---------------------------------------------------------------------------

// contactContent builds the text we embed for a contact — the fields that make a
// contact findable by meaning ("lapsed sawyer in the Methow", "big monthly donor").
func contactContent(displayName, kind, lifecycle, emails, tags, notes string) string {
	var b strings.Builder
	b.WriteString(displayName)
	if kind != "" && kind != "person" {
		b.WriteString(" (" + kind + ")")
	}
	if lifecycle != "" {
		b.WriteString("\nLifecycle: " + lifecycle)
	}
	if emails != "" {
		b.WriteString("\nEmail: " + emails)
	}
	if tags != "" {
		b.WriteString("\nTags: " + tags)
	}
	if notes != "" {
		b.WriteString("\nNotes: " + notes)
	}
	return b.String()
}

// vecLiteral renders a float slice as a pgvector text literal: [0.1,0.2,...].
func vecLiteral(v []float32) string {
	var b strings.Builder
	b.WriteByte('[')
	for i, f := range v {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(strconv.FormatFloat(float64(f), 'f', -1, 32))
	}
	b.WriteByte(']')
	return b.String()
}

// CanEmbed reports whether a real vector index is available. When false, search
// and ask fall back to keyword (full-text) retrieval.
func (s *Service) CanEmbed() bool { return s.llm != nil && s.llm.CanEmbed() }

// IndexContact (re)computes and stores the embedding for a single contact.
func (s *Service) IndexContact(ctx context.Context, contactID string) error {
	if !s.CanEmbed() {
		return fmt.Errorf("ai: no embeddings endpoint configured (set AI_EMBED_BASE_URL); semantic search is using keyword fallback")
	}
	content, err := s.loadContactContent(ctx, contactID)
	if err != nil {
		return err
	}
	vecs, err := s.llm.Embed(ctx, []string{content})
	if err != nil {
		return err
	}
	if len(vecs) == 0 {
		return fmt.Errorf("ai: no embedding returned")
	}
	return s.upsertEmbedding(ctx, "contact", contactID, content, vecs[0])
}

func (s *Service) loadContactContent(ctx context.Context, contactID string) (string, error) {
	var displayName, kind string
	var lifecycle *string
	err := s.db.QueryRow(ctx,
		`select display_name, kind, lifecycle_stage from contacts where id=$1`, contactID).
		Scan(&displayName, &kind, &lifecycle)
	if err != nil {
		return "", err
	}
	emails := s.aggText(ctx, `select string_agg(address, ', ') from emails where contact_id=$1`, contactID)
	tags := s.aggText(ctx, `select string_agg(t.name, ', ') from taggables tg join tags t on t.id=tg.tag_id where tg.entity_type='contact' and tg.entity_id=$1`, contactID)
	notes := s.aggText(ctx, `select string_agg(body, ' | ') from (select body from notes where entity_type='contact' and entity_id=$1 order by created_at desc limit 5) n`, contactID)
	lc := ""
	if lifecycle != nil {
		lc = *lifecycle
	}
	return contactContent(displayName, kind, lc, emails, tags, notes), nil
}

// aggText runs a single-column aggregate query, tolerating NULL / missing rows.
func (s *Service) aggText(ctx context.Context, q, id string) string {
	var v *string
	if err := s.db.QueryRow(ctx, q, id).Scan(&v); err != nil || v == nil {
		return ""
	}
	return *v
}

func (s *Service) upsertEmbedding(ctx context.Context, entityType, entityID, content string, vec []float32) error {
	_, err := s.db.Exec(ctx,
		`insert into embeddings (entity_type, entity_id, content, embedding, updated_at)
		 values ($1,$2,$3,$4::vector, now())
		 on conflict (entity_type, entity_id)
		 do update set content=excluded.content, embedding=excluded.embedding, updated_at=now()`,
		entityType, entityID, content, vecLiteral(vec))
	return err
}

// ReindexContacts embeds every contact (batched). Returns the number indexed.
func (s *Service) ReindexContacts(ctx context.Context) (int, error) {
	if !s.CanEmbed() {
		return 0, fmt.Errorf("ai: no embeddings endpoint configured (set AI_EMBED_BASE_URL); semantic search is using keyword fallback")
	}
	rows, err := s.db.Query(ctx, `select id from contacts order by created_at`)
	if err != nil {
		return 0, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return 0, err
		}
		ids = append(ids, id)
	}
	rows.Close()

	const batch = 64
	indexed := 0
	for start := 0; start < len(ids); start += batch {
		end := start + batch
		if end > len(ids) {
			end = len(ids)
		}
		chunk := ids[start:end]
		contents := make([]string, len(chunk))
		for i, id := range chunk {
			c, err := s.loadContactContent(ctx, id)
			if err != nil {
				return indexed, err
			}
			contents[i] = c
		}
		vecs, err := s.llm.Embed(ctx, contents)
		if err != nil {
			return indexed, err
		}
		for i, id := range chunk {
			if err := s.upsertEmbedding(ctx, "contact", id, contents[i], vecs[i]); err != nil {
				return indexed, err
			}
			indexed++
		}
	}
	return indexed, nil
}

// SearchHit is one semantic-search result.
type SearchHit struct {
	ContactID   string  `json:"contact_id"`
	DisplayName string  `json:"display_name"`
	Snippet     string  `json:"snippet"`
	Distance    float64 `json:"distance"` // cosine-ish distance; lower = closer
}

// SemanticSearch returns the contacts most relevant to a query. When an
// embeddings endpoint is configured it ranks by vector similarity (true semantic
// search); otherwise it falls back to Postgres full-text keyword search so the
// feature still works on chat-only providers (e.g. GMTech).
func (s *Service) SemanticSearch(ctx context.Context, query string, limit int) ([]SearchHit, error) {
	if limit <= 0 || limit > 50 {
		limit = 10
	}
	if !s.CanEmbed() {
		return s.keywordSearch(ctx, query, limit)
	}
	vecs, err := s.llm.Embed(ctx, []string{query})
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(ctx,
		`select e.entity_id, c.display_name, e.content, e.embedding <=> $1::vector as distance
		 from embeddings e join contacts c on c.id = e.entity_id
		 where e.entity_type='contact'
		 order by e.embedding <=> $1::vector
		 limit $2`,
		vecLiteral(vecs[0]), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var hits []SearchHit
	for rows.Next() {
		var h SearchHit
		var content string
		if err := rows.Scan(&h.ContactID, &h.DisplayName, &content, &h.Distance); err != nil {
			return nil, err
		}
		h.Snippet = snippet(content, 160)
		hits = append(hits, h)
	}
	return hits, rows.Err()
}

// keywordSearch is the no-embeddings fallback: Postgres full-text over the
// contact search vector, plus a name/email ILIKE, ranked by ts_rank. Distance is
// reported as (1 - rank) so lower still means "closer", matching the vector path.
func (s *Service) keywordSearch(ctx context.Context, query string, limit int) ([]SearchHit, error) {
	q := strings.TrimSpace(query)
	if q == "" {
		return nil, nil
	}
	rows, err := s.db.Query(ctx,
		`select c.id, c.display_name,
		        coalesce((select string_agg(e.address, ', ') from emails e where e.contact_id=c.id), '') as emails,
		        ts_rank(c.search_tsv, websearch_to_tsquery('simple', $1)) as rank
		 from contacts c
		 where c.search_tsv @@ websearch_to_tsquery('simple', $1)
		    or c.display_name ilike '%'||$1||'%'
		 order by rank desc, c.display_name
		 limit $2`,
		q, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var hits []SearchHit
	for rows.Next() {
		var h SearchHit
		var emails string
		var rank float64
		if err := rows.Scan(&h.ContactID, &h.DisplayName, &emails, &rank); err != nil {
			return nil, err
		}
		content := h.DisplayName
		if emails != "" {
			content += "\nEmail: " + emails
		}
		h.Snippet = snippet(content, 160)
		h.Distance = 1 - rank
		hits = append(hits, h)
	}
	return hits, rows.Err()
}

func snippet(s string, n int) string {
	s = strings.ReplaceAll(s, "\n", " · ")
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

// ---------------------------------------------------------------------------
// Donor RFM score (rule-based — no LLM required)
// ---------------------------------------------------------------------------

// DonorScore is a recency/frequency/monetary summary + composite 0-100 score.
type DonorScore struct {
	ContactID     string     `json:"contact_id"`
	Score         int        `json:"score"` // 0-100
	Tier          string     `json:"tier"`  // Champion|Loyal|Promising|Dormant|New
	GiftCount     int        `json:"gift_count"`
	LifetimeCents int64      `json:"lifetime_cents"`
	LargestCents  int64      `json:"largest_cents"`
	FirstGift     *time.Time `json:"first_gift,omitempty"`
	LastGift      *time.Time `json:"last_gift,omitempty"`
	RecencyDays   *int       `json:"recency_days,omitempty"`
}

// DonorScore computes the RFM score for a contact from completed payments.
func (s *Service) DonorScore(ctx context.Context, contactID string) (*DonorScore, error) {
	var (
		freq          int
		lifetime      int64
		largest       *int64
		first, last   *time.Time
	)
	err := s.db.QueryRow(ctx,
		`select
		   count(distinct o.id) filter (where p.status='completed'),
		   coalesce(sum(p.amount_cents) filter (where p.status='completed'), 0),
		   max(p.amount_cents) filter (where p.status='completed'),
		   min(o.created_at) filter (where p.status='completed'),
		   max(o.created_at) filter (where p.status='completed')
		 from orders o left join payments p on p.order_id = o.id
		 where o.contact_id = $1`,
		contactID).Scan(&freq, &lifetime, &largest, &first, &last)
	if err != nil {
		return nil, err
	}
	ds := &DonorScore{ContactID: contactID, GiftCount: freq, LifetimeCents: lifetime, FirstGift: first, LastGift: last}
	if largest != nil {
		ds.LargestCents = *largest
	}
	if last != nil {
		days := int(time.Since(*last).Hours() / 24)
		ds.RecencyDays = &days
	}
	ds.Score, ds.Tier = rfmScore(freq, lifetime, ds.RecencyDays)
	return ds, nil
}

// rfmScore is the pure recency/frequency/monetary scoring: a 0-100 score and a
// tier. Kept separate from the DB query so it's deterministic and unit-testable.
// recencyDays is nil when the contact has never given.
func rfmScore(freq int, lifetimeCents int64, recencyDays *int) (int, string) {
	rScore := 0
	if recencyDays != nil {
		switch d := *recencyDays; {
		case d <= 90:
			rScore = 40
		case d <= 365:
			rScore = 25
		case d <= 730:
			rScore = 12
		default:
			rScore = 5
		}
	}
	fScore := 0
	switch {
	case freq >= 10:
		fScore = 30
	case freq >= 5:
		fScore = 20
	case freq >= 2:
		fScore = 12
	case freq == 1:
		fScore = 5
	}
	mScore := 0
	switch {
	case lifetimeCents >= 100000:
		mScore = 30
	case lifetimeCents >= 50000:
		mScore = 20
	case lifetimeCents >= 10000:
		mScore = 10
	case lifetimeCents > 0:
		mScore = 5
	}
	score := rScore + fScore + mScore
	if score > 100 {
		score = 100
	}
	var tier string
	switch {
	case freq == 0:
		tier = "New"
	case score >= 75:
		tier = "Champion"
	case score >= 50:
		tier = "Loyal"
	case score >= 25:
		tier = "Promising"
	default:
		tier = "Dormant"
	}
	return score, tier
}

// ---------------------------------------------------------------------------
// LLM-backed features: insights, drafting, ask
// ---------------------------------------------------------------------------

func dollars(cents int64) string { return fmt.Sprintf("$%.2f", float64(cents)/100) }

// donorContext builds a compact factual brief the model reasons over.
func (s *Service) donorContext(ctx context.Context, contactID string) (string, string, error) {
	var displayName string
	if err := s.db.QueryRow(ctx, `select display_name from contacts where id=$1`, contactID).Scan(&displayName); err != nil {
		return "", "", err
	}
	ds, err := s.DonorScore(ctx, contactID)
	if err != nil {
		return "", "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Contact: %s\n", displayName)
	fmt.Fprintf(&b, "Donor tier: %s (score %d/100)\n", ds.Tier, ds.Score)
	fmt.Fprintf(&b, "Lifetime giving: %s across %d gifts; largest %s\n", dollars(ds.LifetimeCents), ds.GiftCount, dollars(ds.LargestCents))
	if ds.LastGift != nil {
		fmt.Fprintf(&b, "Last gift: %s", ds.LastGift.Format("2006-01-02"))
		if ds.RecencyDays != nil {
			fmt.Fprintf(&b, " (%d days ago)", *ds.RecencyDays)
		}
		b.WriteByte('\n')
	} else {
		b.WriteString("No recorded gifts yet.\n")
	}
	if tags := s.aggText(ctx, `select string_agg(t.name, ', ') from taggables tg join tags t on t.id=tg.tag_id where tg.entity_type='contact' and tg.entity_id=$1`, contactID); tags != "" {
		fmt.Fprintf(&b, "Tags: %s\n", tags)
	}
	// Recent activity timeline for extra color.
	if acts := s.aggText(ctx, `select string_agg(subject, '; ') from (select subject from activities where contact_id=$1 order by occurred_at desc limit 5) a`, contactID); acts != "" {
		fmt.Fprintf(&b, "Recent activity: %s\n", acts)
	}
	return displayName, b.String(), nil
}

// Insights returns an LLM-written summary + suggested next action for a contact.
func (s *Service) Insights(ctx context.Context, contactID string) (string, error) {
	if !s.Enabled() {
		return "", fmt.Errorf("ai: not configured")
	}
	_, brief, err := s.donorContext(ctx, contactID)
	if err != nil {
		return "", err
	}
	return s.llm.Chat(ctx, []ports.ChatMessage{
		{Role: "system", Content: "You are a concise nonprofit fundraising analyst for a mountain-bike alliance. " +
			"Given a donor brief, produce 2-4 short bullet insights and one concrete recommended next action. " +
			"Be specific and warm; never invent facts not in the brief."},
		{Role: "user", Content: brief},
	})
}

// EmailDraft is a generated subject + body.
type EmailDraft struct {
	Subject string `json:"subject"`
	Body    string `json:"body"`
}

// DraftEmail writes an email to a contact given a staffer's instruction, grounded
// in the contact's giving context.
func (s *Service) DraftEmail(ctx context.Context, contactID, instruction string) (*EmailDraft, error) {
	if !s.Enabled() {
		return nil, fmt.Errorf("ai: not configured")
	}
	name, brief, err := s.donorContext(ctx, contactID)
	if err != nil {
		return nil, err
	}
	out, err := s.llm.Chat(ctx, []ports.ChatMessage{
		{Role: "system", Content: "You draft warm, personal fundraising and stewardship emails for Chonk Cat Collective. " +
			"Return the email as: first line 'Subject: <subject>', then a blank line, then the body. " +
			"Address the recipient by first name. Keep it under 180 words. Do not invent specific facts."},
		{Role: "user", Content: fmt.Sprintf("Recipient brief:\n%s\n\nInstruction: %s", brief, instruction)},
	})
	if err != nil {
		return nil, err
	}
	return parseDraft(out, name), nil
}

func parseDraft(out, _ string) *EmailDraft {
	out = strings.TrimSpace(out)
	lines := strings.SplitN(out, "\n", 2)
	if len(lines) == 2 && strings.HasPrefix(strings.ToLower(strings.TrimSpace(lines[0])), "subject:") {
		subj := strings.TrimSpace(lines[0][strings.IndexByte(lines[0], ':')+1:])
		return &EmailDraft{Subject: subj, Body: strings.TrimSpace(lines[1])}
	}
	return &EmailDraft{Subject: "", Body: out}
}

// AskResult answers a natural-language question, citing the contacts it used.
type AskResult struct {
	Answer  string      `json:"answer"`
	Sources []SearchHit `json:"sources"`
}

// Ask answers a free-text question about the CRM using retrieval-augmented
// generation: it semantically retrieves the most relevant contacts, then has the
// model answer grounded in that context.
func (s *Service) Ask(ctx context.Context, question string) (*AskResult, error) {
	if !s.Enabled() {
		return nil, fmt.Errorf("ai: not configured")
	}
	hits, err := s.SemanticSearch(ctx, question, 8)
	if err != nil {
		return nil, err
	}
	var cb strings.Builder
	for i, h := range hits {
		fmt.Fprintf(&cb, "%d. %s — %s\n", i+1, h.DisplayName, h.Snippet)
	}
	if cb.Len() == 0 {
		cb.WriteString("(no matching contacts found)")
	}
	answer, err := s.llm.Chat(ctx, []ports.ChatMessage{
		{Role: "system", Content: "You are the assistant for a nonprofit CRM. Answer the staffer's question using ONLY the retrieved contact context. " +
			"If the context is insufficient, say so and suggest a better query. Reference contacts by name."},
		{Role: "user", Content: fmt.Sprintf("Question: %s\n\nRetrieved contacts:\n%s", question, cb.String())},
	})
	if err != nil {
		return nil, err
	}
	return &AskResult{Answer: answer, Sources: hits}, nil
}

// ensure pgx import is used even if a future refactor drops direct references.
var _ = pgx.ErrNoRows
