// Package surveys implements CiviCampaign-style surveys and petitions: staff build
// a form, publish it to a public URL, and public submissions feed back into the CRM
// as matched-or-created contacts plus a logged activity.
package surveys

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when a survey is missing or not public.
var ErrNotFound = errors.New("surveys: not found")

// ValidationError signals bad input (HTTP 422).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Service coordinates surveys.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// Survey is a form definition with a response count.
type Survey struct {
	ID            string          `json:"id"`
	Slug          string          `json:"slug"`
	Title         string          `json:"title"`
	Description   string          `json:"description"`
	Kind          string          `json:"kind"`
	Status        string          `json:"status"`
	Fields        json.RawMessage `json:"fields"`
	Settings      json.RawMessage `json:"settings"`
	CampaignID    *string         `json:"campaign_id,omitempty"`
	ResponseCount int64           `json:"response_count"`
	CreatedAt     time.Time       `json:"created_at"`
	UpdatedAt     time.Time       `json:"updated_at"`
	PublishedAt   *time.Time      `json:"published_at,omitempty"`
}

// SurveyResponse is a single submission.
type SurveyResponse struct {
	ID          string          `json:"id"`
	SurveyID    string          `json:"survey_id"`
	ContactID   *string         `json:"contact_id,omitempty"`
	DisplayName string          `json:"display_name"`
	Email       string          `json:"email"`
	Answers     json.RawMessage `json:"answers"`
	Comment     string          `json:"comment"`
	SubmittedAt time.Time       `json:"submitted_at"`
}

const cols = `s.id::text, s.slug, s.title, s.description, s.kind, s.status, s.fields, s.settings,
	s.campaign_id::text, (SELECT count(*) FROM survey_responses r WHERE r.survey_id=s.id),
	s.created_at, s.updated_at, s.published_at`

func scan(row pgx.Row) (*Survey, error) {
	var s Survey
	err := row.Scan(&s.ID, &s.Slug, &s.Title, &s.Description, &s.Kind, &s.Status, &s.Fields, &s.Settings,
		&s.CampaignID, &s.ResponseCount, &s.CreatedAt, &s.UpdatedAt, &s.PublishedAt)
	return &s, err
}

// List returns all surveys (newest first).
func (s *Service) List(ctx context.Context) ([]Survey, error) {
	rows, err := s.db.Query(ctx, `SELECT `+cols+` FROM surveys s ORDER BY s.created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Survey{}
	for rows.Next() {
		sv, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *sv)
	}
	return out, rows.Err()
}

// Get returns one survey (staff).
func (s *Service) Get(ctx context.Context, id string) (*Survey, error) {
	sv, err := scan(s.db.QueryRow(ctx, `SELECT `+cols+` FROM surveys s WHERE s.id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return sv, err
}

// BySlug returns a published survey for public rendering.
func (s *Service) BySlug(ctx context.Context, slug string) (*Survey, error) {
	sv, err := scan(s.db.QueryRow(ctx, `SELECT `+cols+` FROM surveys s WHERE s.slug=$1 AND s.status='published'`, slug))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return sv, err
}

// Input creates or updates a survey.
type Input struct {
	Slug        string
	Title       string
	Description string
	Kind        string
	Fields      string
	Settings    string
	CampaignID  string
}

func slugify(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	var b strings.Builder
	prevDash := false
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			prevDash = false
		default:
			if !prevDash {
				b.WriteRune('-')
				prevDash = true
			}
		}
	}
	return strings.Trim(b.String(), "-")
}

// Create inserts a survey.
func (s *Service) Create(ctx context.Context, in Input) (*Survey, error) {
	slug := in.Slug
	if slug == "" {
		slug = slugify(in.Title)
	}
	if slug == "" {
		return nil, &ValidationError{Msg: "title or slug required"}
	}
	if in.Kind == "" {
		in.Kind = "survey"
	}
	if in.Fields == "" {
		in.Fields = "[]"
	}
	if in.Settings == "" {
		in.Settings = "{}"
	}
	id := ""
	err := s.db.QueryRow(ctx, `INSERT INTO surveys (slug, title, description, kind, fields, settings, campaign_id)
		VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,NULLIF($7,'')::uuid) RETURNING id::text`,
		slug, in.Title, in.Description, in.Kind, in.Fields, in.Settings, in.CampaignID).Scan(&id)
	if err != nil {
		if strings.Contains(err.Error(), "surveys_slug_key") {
			return nil, &ValidationError{Msg: "a survey with that slug already exists"}
		}
		return nil, err
	}
	return s.Get(ctx, id)
}

// Update edits a survey's content (not slug/kind).
func (s *Service) Update(ctx context.Context, id string, in Input) (*Survey, error) {
	if in.Fields == "" {
		in.Fields = "[]"
	}
	if in.Settings == "" {
		in.Settings = "{}"
	}
	ct, err := s.db.Exec(ctx, `UPDATE surveys SET
		title=COALESCE(NULLIF($2,''),title), description=$3,
		fields=$4::jsonb, settings=$5::jsonb, campaign_id=NULLIF($6,'')::uuid, updated_at=now()
		WHERE id=$1`, id, in.Title, in.Description, in.Fields, in.Settings, in.CampaignID)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.Get(ctx, id)
}

// SetStatus publishes/closes/reopens a survey.
func (s *Service) SetStatus(ctx context.Context, id, status string) (*Survey, error) {
	if status != "draft" && status != "published" && status != "closed" {
		return nil, &ValidationError{Msg: "invalid status"}
	}
	ct, err := s.db.Exec(ctx, `UPDATE surveys SET status=$2,
		published_at=CASE WHEN $2='published' THEN COALESCE(published_at, now()) ELSE published_at END,
		updated_at=now() WHERE id=$1`, id, status)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.Get(ctx, id)
}

// Delete removes a survey and its responses.
func (s *Service) Delete(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM surveys WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// SubmitInput is a public submission.
type SubmitInput struct {
	FirstName string
	LastName  string
	Email     string
	Answers   string
	Comment   string
}

// Submit records a public response: it matches or creates a contact by email,
// stores the answers, and logs an activity so the response shows on the contact.
func (s *Service) Submit(ctx context.Context, slug string, in SubmitInput) (*SurveyResponse, error) {
	var surveyID, title, kind string
	err := s.db.QueryRow(ctx, `SELECT id::text, title, kind FROM surveys WHERE slug=$1 AND status='published'`, slug).
		Scan(&surveyID, &title, &kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	in.Email = strings.TrimSpace(strings.ToLower(in.Email))
	name := strings.TrimSpace(in.FirstName + " " + in.LastName)
	if kind == "petition" && (in.Email == "" || name == "") {
		return nil, &ValidationError{Msg: "name and email are required to sign"}
	}
	if in.Answers == "" {
		in.Answers = "{}"
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	// Match or create a contact by email.
	var contactID *string
	if in.Email != "" {
		var cid string
		e := tx.QueryRow(ctx, `SELECT contact_id::text FROM emails WHERE lower(address)=$1
			ORDER BY is_primary DESC LIMIT 1`, in.Email).Scan(&cid)
		if e == nil {
			contactID = &cid
		} else if errors.Is(e, pgx.ErrNoRows) {
			display := name
			if display == "" {
				display = in.Email
			}
			if err := tx.QueryRow(ctx, `INSERT INTO contacts (kind, first_name, last_name, display_name, source, lifecycle_stage)
				VALUES ('person',NULLIF($1,''),NULLIF($2,''),$3,'survey','prospect') RETURNING id::text`,
				in.FirstName, in.LastName, display).Scan(&cid); err != nil {
				return nil, err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO emails (contact_id, address, is_primary) VALUES ($1,$2,true)`, cid, in.Email); err != nil {
				return nil, err
			}
			contactID = &cid
		} else {
			return nil, e
		}
	}

	resp := &SurveyResponse{}
	if err := tx.QueryRow(ctx, `INSERT INTO survey_responses (survey_id, contact_id, display_name, email, answers, comment)
		VALUES ($1,$2,$3,$4,$5::jsonb,$6)
		RETURNING id::text, survey_id::text, contact_id::text, display_name, email, answers, comment, submitted_at`,
		surveyID, contactID, name, in.Email, in.Answers, in.Comment).
		Scan(&resp.ID, &resp.SurveyID, &resp.ContactID, &resp.DisplayName, &resp.Email, &resp.Answers, &resp.Comment, &resp.SubmittedAt); err != nil {
		return nil, err
	}

	if contactID != nil {
		verb := "Responded to survey"
		if kind == "petition" {
			verb = "Signed petition"
		}
		_, _ = tx.Exec(ctx, `INSERT INTO activities (contact_id, type, subject, body, source_type, source_id, occurred_at)
			VALUES ($1,'survey_response',$2,$3,'survey',$4,now())`,
			*contactID, verb+": "+title, in.Comment, surveyID)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return resp, nil
}

// Responses lists a survey's responses (newest first).
func (s *Service) Responses(ctx context.Context, surveyID string) ([]SurveyResponse, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, survey_id::text, contact_id::text, display_name, email, answers, comment, submitted_at
		FROM survey_responses WHERE survey_id=$1 ORDER BY submitted_at DESC LIMIT 500`, surveyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SurveyResponse{}
	for rows.Next() {
		var r SurveyResponse
		if err := rows.Scan(&r.ID, &r.SurveyID, &r.ContactID, &r.DisplayName, &r.Email, &r.Answers, &r.Comment, &r.SubmittedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ---------- Stats ----------

// OptionCount is one answer option and how many chose it.
type OptionCount struct {
	Value string `json:"value"`
	Count int64  `json:"count"`
}

// QuestionStat aggregates one choice question.
type QuestionStat struct {
	Key     string        `json:"key"`
	Label   string        `json:"label"`
	Type    string        `json:"type"`
	Answers int64         `json:"answers"`
	Options []OptionCount `json:"options"`
}

// SurveyDayCount is responses on a given day.
type SurveyDayCount struct {
	Day   string `json:"day"`
	Count int64  `json:"count"`
}

// SurveyStats is the analytics rollup for one survey.
type SurveyStats struct {
	ResponseCount int64            `json:"response_count"`
	ByDay         []SurveyDayCount `json:"by_day"`
	Questions     []QuestionStat   `json:"questions"`
}

type fieldDef struct {
	ID    string `json:"id"`
	Type  string `json:"type"`
	Props struct {
		Label   string   `json:"label"`
		Options []string `json:"options"`
	} `json:"props"`
}

func isChoice(t string) bool {
	switch t {
	case "radio", "select", "checkbox", "checkboxes", "dropdown":
		return true
	}
	return false
}

// Stats computes response counts, a daily timeline, and per-question breakdowns.
func (s *Service) Stats(ctx context.Context, surveyID string) (*SurveyStats, error) {
	st := &SurveyStats{ByDay: []SurveyDayCount{}, Questions: []QuestionStat{}}
	var fieldsRaw json.RawMessage
	if err := s.db.QueryRow(ctx, `SELECT fields FROM surveys WHERE id=$1`, surveyID).Scan(&fieldsRaw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	_ = s.db.QueryRow(ctx, `SELECT count(*) FROM survey_responses WHERE survey_id=$1`, surveyID).Scan(&st.ResponseCount)

	drows, err := s.db.Query(ctx, `SELECT to_char(date_trunc('day', submitted_at),'YYYY-MM-DD'), count(*)
		FROM survey_responses WHERE survey_id=$1 GROUP BY 1 ORDER BY 1`, surveyID)
	if err == nil {
		for drows.Next() {
			var d SurveyDayCount
			if drows.Scan(&d.Day, &d.Count) == nil {
				st.ByDay = append(st.ByDay, d)
			}
		}
		drows.Close()
	}

	var defs []fieldDef
	_ = json.Unmarshal(fieldsRaw, &defs)
	choice := []fieldDef{}
	for _, f := range defs {
		if isChoice(f.Type) {
			choice = append(choice, f)
		}
	}
	if len(choice) == 0 {
		return st, nil
	}

	// Tally choice answers across responses.
	tally := map[string]map[string]int64{} // fieldID -> value -> count
	answered := map[string]int64{}
	for _, f := range choice {
		tally[f.ID] = map[string]int64{}
	}
	arows, err := s.db.Query(ctx, `SELECT answers FROM survey_responses WHERE survey_id=$1`, surveyID)
	if err == nil {
		for arows.Next() {
			var raw json.RawMessage
			if arows.Scan(&raw) != nil {
				continue
			}
			var m map[string]json.RawMessage
			if json.Unmarshal(raw, &m) != nil {
				continue
			}
			for _, f := range choice {
				v, ok := m[f.ID]
				if !ok {
					continue
				}
				var single string
				if json.Unmarshal(v, &single) == nil && single != "" {
					tally[f.ID][single]++
					answered[f.ID]++
					continue
				}
				var multi []string
				if json.Unmarshal(v, &multi) == nil && len(multi) > 0 {
					for _, mv := range multi {
						tally[f.ID][mv]++
					}
					answered[f.ID]++
				}
			}
		}
		arows.Close()
	}

	for _, f := range choice {
		qs := QuestionStat{Key: f.ID, Label: f.Props.Label, Type: f.Type, Answers: answered[f.ID], Options: []OptionCount{}}
		seen := map[string]bool{}
		for _, opt := range f.Props.Options { // preserve author's option order
			qs.Options = append(qs.Options, OptionCount{Value: opt, Count: tally[f.ID][opt]})
			seen[opt] = true
		}
		for val, c := range tally[f.ID] { // include any write-ins not in the option list
			if !seen[val] {
				qs.Options = append(qs.Options, OptionCount{Value: val, Count: c})
			}
		}
		st.Questions = append(st.Questions, qs)
	}
	return st, nil
}
