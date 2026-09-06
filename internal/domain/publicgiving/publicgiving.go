// Package publicgiving powers the public, unauthenticated donation experience:
// donation pages, peer-to-peer pages, and guest donations that match-or-create a
// contact and route through the fundraising order model.
package publicgiving

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/contact"
	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
)

// ErrNotFound is returned when a page/slug is missing.
var ErrNotFound = errors.New("publicgiving: not found")

// ValidationError signals bad input (HTTP 422).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Service coordinates public giving.
type Service struct {
	db       *pgxpool.Pool
	fr       *fundraising.Service
	contacts *contact.Service
}

// New builds the service.
func New(db *pgxpool.Pool, fr *fundraising.Service, contacts *contact.Service) *Service {
	return &Service{db: db, fr: fr, contacts: contacts}
}

// DonationPage is an embeddable donation form's configuration.
type DonationPage struct {
	ID                      string         `json:"id"`
	Slug                    string         `json:"slug"`
	Title                   string         `json:"title"`
	Intro                   *string        `json:"intro,omitempty"`
	IsActive                bool           `json:"is_active"`
	CampaignID              *string        `json:"campaign_id,omitempty"`
	DefaultFundID           *string        `json:"default_fund_id,omitempty"`
	AllowRecurring          bool           `json:"allow_recurring"`
	AllowChapterDesignation bool           `json:"allow_chapter_designation"`
	Config                  map[string]any `json:"config"`
}

// P2PPage is a peer-to-peer fundraising page with progress.
type P2PPage struct {
	ID          string  `json:"id"`
	Slug        string  `json:"slug"`
	Title       string  `json:"title"`
	Story       *string `json:"story,omitempty"`
	OwnerName   string  `json:"owner_name"`
	CampaignID  *string `json:"campaign_id,omitempty"`
	GoalCents   int64   `json:"goal_cents"`
	RaisedCents int64   `json:"raised_cents"`
	Currency    string  `json:"currency"`
}

// PublicChapter is a chapter option for designation.
type PublicChapter struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Slug string `json:"slug"`
}

// DonateInput is a guest donation submission.
type DonateInput struct {
	PageSlug   string `json:"page_slug,omitempty"`
	P2PSlug    string `json:"p2p_slug,omitempty"`
	Email      string `json:"email"`
	FirstName  string `json:"first_name,omitempty"`
	LastName   string `json:"last_name,omitempty"`
	AmountCents int64 `json:"amount_cents"`
	Recurring  bool   `json:"recurring,omitempty"`
	Frequency  string `json:"frequency,omitempty"`
	ChapterID  string `json:"chapter_id,omitempty"`
	FundID     string `json:"fund_id,omitempty"`
	Method     string `json:"method,omitempty"`
	Token      string `json:"token,omitempty"`
	// GiftCardCode applies a gift card to (part of) the gift; the route resolves it
	// to GiftCardCreditCents before calling Donate.
	GiftCardCode        string `json:"gift_card_code,omitempty"`
	GiftCardCreditCents int64  `json:"-"`
}

// DonateResult confirms a public donation.
type DonateResult struct {
	OrderID   string `json:"order_id,omitempty"`
	PlanID    string `json:"plan_id,omitempty"`
	Status    string `json:"status"`
	AmountCents int64 `json:"amount_cents"`
	Recurring bool   `json:"recurring"`
}

// ---------- Management (staff) ----------

// CreatePage creates a donation page.
func (s *Service) CreatePage(ctx context.Context, p DonationPage) (*DonationPage, error) {
	if p.Config == nil {
		p.Config = map[string]any{}
	}
	err := s.db.QueryRow(ctx, `INSERT INTO donation_pages
		(slug, title, intro, campaign_id, default_fund_id, allow_recurring, allow_chapter_designation, config)
		VALUES ($1,$2,$3,NULLIF($4,'')::uuid,NULLIF($5,'')::uuid,$6,$7,$8) RETURNING id::text`,
		p.Slug, p.Title, p.Intro, ptrToStr(p.CampaignID), ptrToStr(p.DefaultFundID),
		p.AllowRecurring, p.AllowChapterDesignation, p.Config).Scan(&p.ID)
	if err != nil {
		return nil, err
	}
	p.IsActive = true
	return &p, nil
}

// ListPages lists donation pages.
func (s *Service) ListPages(ctx context.Context) ([]DonationPage, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, slug, title, intro, is_active, campaign_id::text,
		default_fund_id::text, allow_recurring, allow_chapter_designation, config
		FROM donation_pages ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DonationPage{}
	for rows.Next() {
		var p DonationPage
		if err := rows.Scan(&p.ID, &p.Slug, &p.Title, &p.Intro, &p.IsActive, &p.CampaignID,
			&p.DefaultFundID, &p.AllowRecurring, &p.AllowChapterDesignation, &p.Config); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// GetPage fetches a donation page by id (staff view, any status).
func (s *Service) GetPage(ctx context.Context, id string) (*DonationPage, error) {
	var p DonationPage
	err := s.db.QueryRow(ctx, `SELECT id::text, slug, title, intro, is_active, campaign_id::text,
		default_fund_id::text, allow_recurring, allow_chapter_designation, config
		FROM donation_pages WHERE id=$1`, id).
		Scan(&p.ID, &p.Slug, &p.Title, &p.Intro, &p.IsActive, &p.CampaignID,
			&p.DefaultFundID, &p.AllowRecurring, &p.AllowChapterDesignation, &p.Config)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &p, err
}

// UpdatePage saves the builder's changes to a donation page.
// DeletePage removes a donation page.
func (s *Service) DeletePage(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM donation_pages WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteP2P removes a peer-to-peer page.
func (s *Service) DeleteP2P(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM p2p_pages WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) UpdatePage(ctx context.Context, p DonationPage) (*DonationPage, error) {
	if p.Config == nil {
		p.Config = map[string]any{}
	}
	ct, err := s.db.Exec(ctx, `UPDATE donation_pages SET
		title=$2, intro=$3, is_active=$4, allow_recurring=$5, allow_chapter_designation=$6,
		campaign_id=NULLIF($7,'')::uuid, default_fund_id=NULLIF($8,'')::uuid, config=$9, updated_at=now()
		WHERE id=$1`,
		p.ID, p.Title, p.Intro, p.IsActive, p.AllowRecurring, p.AllowChapterDesignation,
		ptrToStr(p.CampaignID), ptrToStr(p.DefaultFundID), p.Config)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.GetPage(ctx, p.ID)
}

// PageBySlug fetches a single active page (public view).
func (s *Service) PageBySlug(ctx context.Context, slug string) (*DonationPage, error) {
	var p DonationPage
	err := s.db.QueryRow(ctx, `SELECT id::text, slug, title, intro, is_active, campaign_id::text,
		default_fund_id::text, allow_recurring, allow_chapter_designation, config
		FROM donation_pages WHERE slug=$1 AND is_active`, slug).
		Scan(&p.ID, &p.Slug, &p.Title, &p.Intro, &p.IsActive, &p.CampaignID,
			&p.DefaultFundID, &p.AllowRecurring, &p.AllowChapterDesignation, &p.Config)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &p, err
}

// PublicChapters returns chapters for a designation dropdown.
func (s *Service) PublicChapters(ctx context.Context) ([]PublicChapter, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, name, slug FROM chapters WHERE is_active ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PublicChapter{}
	for rows.Next() {
		var c PublicChapter
		if err := rows.Scan(&c.ID, &c.Name, &c.Slug); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// CreateP2P creates a peer-to-peer page.
func (s *Service) CreateP2P(ctx context.Context, slug, title string, story *string, ownerContactID, campaignID string, goalCents int64) (*P2PPage, error) {
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO p2p_pages
		(slug, title, story, owner_contact_id, campaign_id, goal_cents)
		VALUES ($1,$2,$3,NULLIF($4,'')::uuid,NULLIF($5,'')::uuid,$6) RETURNING id::text`,
		slug, title, story, ownerContactID, campaignID, goalCents).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.P2PBySlug(ctx, slug)
}

// UpdateP2P edits a peer-to-peer page's title, story, goal, campaign, and active flag.
func (s *Service) UpdateP2P(ctx context.Context, id, title string, story *string, campaignID string, goalCents int64, active bool) (*P2PPage, error) {
	var slug string
	err := s.db.QueryRow(ctx, `UPDATE p2p_pages SET title=$1, story=$2, campaign_id=NULLIF($3,'')::uuid,
		goal_cents=$4, is_active=$5 WHERE id=$6 RETURNING slug`,
		title, story, campaignID, goalCents, active, id).Scan(&slug)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return s.P2PBySlug(ctx, slug)
}

// P2PBySlug fetches a p2p page with money raised.
func (s *Service) P2PBySlug(ctx context.Context, slug string) (*P2PPage, error) {
	var p P2PPage
	err := s.db.QueryRow(ctx, `
		SELECT pp.id::text, pp.slug, pp.title, pp.story, COALESCE(c.display_name,''),
		       pp.campaign_id::text, pp.goal_cents, pp.currency,
		       COALESCE((SELECT sum(o.total_cents) FROM orders o
		                 WHERE o.p2p_page_id=pp.id AND o.status='completed'),0)
		FROM p2p_pages pp LEFT JOIN contacts c ON c.id=pp.owner_contact_id
		WHERE pp.slug=$1 AND pp.is_active`, slug).
		Scan(&p.ID, &p.Slug, &p.Title, &p.Story, &p.OwnerName, &p.CampaignID,
			&p.GoalCents, &p.Currency, &p.RaisedCents)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &p, err
}

// ListP2P lists p2p pages with raised totals.
func (s *Service) ListP2P(ctx context.Context) ([]P2PPage, error) {
	rows, err := s.db.Query(ctx, `SELECT slug FROM p2p_pages WHERE is_active ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	var slugs []string
	for rows.Next() {
		var sl string
		_ = rows.Scan(&sl)
		slugs = append(slugs, sl)
	}
	rows.Close()
	out := []P2PPage{}
	for _, sl := range slugs {
		p, err := s.P2PBySlug(ctx, sl)
		if err != nil {
			return nil, err
		}
		out = append(out, *p)
	}
	return out, nil
}

// ---------- Public donation ----------

// Donate processes a guest donation: match/create the contact, then route through
// the fundraising order model (one-time) or a recurring plan (+ immediate first gift).
func (s *Service) Donate(ctx context.Context, in DonateInput) (*DonateResult, error) {
	if in.AmountCents <= 0 {
		return nil, &ValidationError{Msg: "amount must be positive"}
	}
	if in.Email == "" {
		return nil, &ValidationError{Msg: "email is required"}
	}
	method := in.Method
	if method == "" {
		method = "card"
	}

	// Resolve page / p2p attribution.
	var pageID, p2pID, campaignID, fundID, softCredit string
	fundID = in.FundID
	if in.PageSlug != "" {
		page, err := s.PageBySlug(ctx, in.PageSlug)
		if err != nil {
			return nil, err
		}
		pageID = page.ID
		if page.CampaignID != nil {
			campaignID = *page.CampaignID
		}
		if fundID == "" && page.DefaultFundID != nil {
			fundID = *page.DefaultFundID
		}
	}
	if in.P2PSlug != "" {
		p2p, err := s.P2PBySlug(ctx, in.P2PSlug)
		if err != nil {
			return nil, err
		}
		p2pID = p2p.ID
		if p2p.CampaignID != nil {
			campaignID = *p2p.CampaignID
		}
		// Credit the p2p owner via soft credit.
		_ = s.db.QueryRow(ctx, `SELECT owner_contact_id::text FROM p2p_pages WHERE id=$1`, p2pID).Scan(&softCredit)
	}

	contactID, err := s.contacts.FindOrCreateByEmail(ctx, in.Email, in.FirstName, in.LastName, in.ChapterID)
	if err != nil {
		return nil, err
	}

	di := fundraising.DonationInput{
		ContactID: contactID, AmountCents: in.AmountCents, Method: method, Token: in.Token,
		Source: "public", ChapterID: nz(in.ChapterID), FundID: nz(fundID),
		CampaignID: nz(campaignID), DonationPageID: nz(pageID), P2PPageID: nz(p2pID),
		SoftCreditContactID: nz(softCredit), GiftCardCreditCents: in.GiftCardCreditCents,
	}

	res := &DonateResult{AmountCents: in.AmountCents, Recurring: in.Recurring}
	// Always record the first gift immediately.
	order, err := s.fr.RecordDonation(ctx, di, "")
	if err != nil {
		return nil, err
	}
	res.OrderID = order.ID
	res.Status = order.Status

	if in.Recurring {
		freq := in.Frequency
		if freq == "" {
			freq = "month"
		}
		next := advanceMonth(freq)
		plan, err := s.fr.CreateRecurringPlan(ctx, fundraising.RecurringInput{
			ContactID: contactID, AmountCents: in.AmountCents, Frequency: freq,
			FundID: nz(fundID), CampaignID: nz(campaignID), Token: in.Token, StartAt: &next,
		})
		if err != nil {
			return nil, err
		}
		res.PlanID = plan.ID
	}
	return res, nil
}

func advanceMonth(freq string) time.Time {
	now := time.Now()
	switch freq {
	case "week":
		return now.AddDate(0, 0, 7)
	case "year":
		return now.AddDate(1, 0, 0)
	default:
		return now.AddDate(0, 1, 0)
	}
}

func nz(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func ptrToStr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}
