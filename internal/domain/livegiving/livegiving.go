// Package livegiving powers live fundraising "moments" — the gala / raise-the-paddle
// experience. A moment anchors on a campaign (goal + running total) and gathers
// paid gifts (orders) and commitments (pledges) tagged to it, so a big-screen
// display can show a live thermometer, fund-a-need levels, a recent-gifts ticker,
// and a leaderboard. Real-time push lives in the httpapi layer (SSE + LISTEN/NOTIFY);
// this package only reads/writes and computes snapshots.
package livegiving

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/contact"
	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
	"gitlab.com/gmtech1/opencrm/internal/domain/pledges"
)

// ErrNotFound is returned when a moment or level does not exist.
var ErrNotFound = errors.New("not found")

// Service reads/writes moments and records floor gifts.
type Service struct {
	db       *pgxpool.Pool
	fr       *fundraising.Service
	pl       *pledges.Service
	contacts *contact.Service
}

// New builds the service. It reuses the fundraising (paid gifts), pledges
// (commitments), and contact (find-or-create) services so live gifts land in the
// same tables as everything else.
func New(db *pgxpool.Pool, fr *fundraising.Service, pl *pledges.Service, contacts *contact.Service) *Service {
	return &Service{db: db, fr: fr, pl: pl, contacts: contacts}
}

// Moment is a live fundraising event.
type Moment struct {
	ID              string     `json:"id"`
	Slug            string     `json:"slug"`
	Name            string     `json:"name"`
	CampaignID      string     `json:"campaign_id"`
	EventID         *string    `json:"event_id,omitempty"`
	FundID          *string    `json:"fund_id,omitempty"`
	Status          string     `json:"status"`
	MatchPoolCents  int64      `json:"match_pool_cents"`
	MatchMultiplier float64    `json:"match_multiplier"`
	TextKeyword     *string    `json:"text_keyword,omitempty"`
	StartsAt        *time.Time `json:"starts_at,omitempty"`
	EndsAt          *time.Time `json:"ends_at,omitempty"`
	Levels          []GivingLevel    `json:"levels,omitempty"`
	// Populated by ListMoments for the events list/history (0 elsewhere).
	GoalCents   int64 `json:"goal_cents,omitempty"`
	RaisedCents int64 `json:"raised_cents,omitempty"`
}

// Paddle maps a bidder paddle number to a contact within a moment.
type Paddle struct {
	ID           string `json:"id"`
	PaddleNumber int    `json:"paddle_number"`
	ContactID    string `json:"contact_id"`
	ContactName  string `json:"contact_name"`
}

// GivingLevel is a fund-a-need giving tier.
type GivingLevel struct {
	ID          string `json:"id"`
	Label       string `json:"label"`
	AmountCents int64  `json:"amount_cents"`
	GoalQty     int    `json:"goal_qty"`
	Sort        int    `json:"sort"`
}

// Snapshot is the full live state a display renders. Rebuilt on every change.
type Snapshot struct {
	MomentID        string          `json:"moment_id"`
	Slug            string          `json:"slug"`
	Name            string          `json:"name"`
	Status          string          `json:"status"`
	GoalCents       int64           `json:"goal_cents"`
	RaisedCents     int64           `json:"raised_cents"` // paid + committed
	PaidCents       int64           `json:"paid_cents"`
	CommittedCents  int64           `json:"committed_cents"`
	GiftCount       int             `json:"gift_count"`
	DonorCount      int             `json:"donor_count"`
	MatchPoolCents  int64           `json:"match_pool_cents"`
	MatchMultiplier float64         `json:"match_multiplier"`
	MatchedCents    int64           `json:"matched_cents"`          // match applied so far (capped at pool)
	TotalWithMatchCents int64       `json:"total_with_match_cents"` // raised + matched (thermometer value)
	Levels          []LevelProgress `json:"levels"`
	Recent          []GiftLine      `json:"recent"`
	Leaders         []LeaderLine    `json:"leaders"`
	ChapterLeaders  []LeaderLine    `json:"chapter_leaders"` // top chapters (friendly competition)
	Config          map[string]any  `json:"config"`          // display theme/branding (display_config)
	UpdatedAt       time.Time       `json:"updated_at"`
}

// FeedItem is one gift in the staff moderation feed. Unlike Snapshot.Recent it
// includes hidden gifts and the real donor name, so staff can moderate/anonymize.
type FeedItem struct {
	ID          string    `json:"id"`
	Kind        string    `json:"kind"` // "paid" | "pledge"
	Name        string    `json:"name"`
	AmountCents int64     `json:"amount_cents"`
	At          time.Time `json:"at"`
	Anonymous   bool      `json:"anonymous"`
	Hidden      bool      `json:"hidden"`
}

type LevelProgress struct {
	GivingLevel
	Claimed     int   `json:"claimed"`
	RaisedCents int64 `json:"raised_cents"`
}

type GiftLine struct {
	Name        string    `json:"name"`
	AmountCents int64     `json:"amount_cents"`
	Kind        string    `json:"kind"` // "paid" | "pledge"
	At          time.Time `json:"at"`
}

type LeaderLine struct {
	Name        string `json:"name"`
	AmountCents int64  `json:"amount_cents"`
}

// ---- Moment CRUD ----

type MomentInput struct {
	Slug            string
	Name            string
	CampaignID      string
	EventID         string
	FundID          string
	MatchPoolCents  int64
	MatchMultiplier float64
	TextKeyword     string
}

func (s *Service) CreateMoment(ctx context.Context, in MomentInput) (*Moment, error) {
	if in.MatchMultiplier <= 0 {
		in.MatchMultiplier = 1
	}
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO fundraising_moments
		(slug, name, campaign_id, event_id, fund_id, match_pool_cents, match_multiplier, text_keyword)
		VALUES ($1,$2,$3,NULLIF($4,'')::uuid,NULLIF($5,'')::uuid,$6,$7,NULLIF($8,'')) RETURNING id::text`,
		in.Slug, in.Name, in.CampaignID, in.EventID, in.FundID, in.MatchPoolCents, in.MatchMultiplier, in.TextKeyword).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.GetMoment(ctx, id)
}

type MomentUpdate struct {
	Name            *string
	Status          *string
	MatchPoolCents  *int64
	MatchMultiplier *float64
	FundID          *string
	TextKeyword     *string
	DisplayConfig   *string // raw JSON object for display theme/branding
}

func (s *Service) UpdateMoment(ctx context.Context, id string, u MomentUpdate) (*Moment, error) {
	if _, err := s.db.Exec(ctx, `UPDATE fundraising_moments SET
		name=COALESCE($2,name),
		status=COALESCE($3,status),
		match_pool_cents=COALESCE($4,match_pool_cents),
		match_multiplier=COALESCE($5,match_multiplier),
		fund_id=CASE WHEN $6::text IS NULL THEN fund_id ELSE NULLIF($6,'')::uuid END,
		text_keyword=CASE WHEN $7::text IS NULL THEN text_keyword ELSE NULLIF($7,'') END,
		display_config=CASE WHEN $8::text IS NULL THEN display_config ELSE $8::jsonb END,
		updated_at=now() WHERE id=$1`,
		id, u.Name, u.Status, u.MatchPoolCents, u.MatchMultiplier, u.FundID, u.TextKeyword, u.DisplayConfig); err != nil {
		return nil, err
	}
	return s.GetMoment(ctx, id)
}

func (s *Service) DeleteMoment(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM fundraising_moments WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) GetMoment(ctx context.Context, id string) (*Moment, error) {
	return s.scanMoment(ctx, `WHERE id=$1`, id)
}

func (s *Service) GetMomentBySlug(ctx context.Context, slug string) (*Moment, error) {
	return s.scanMoment(ctx, `WHERE slug=$1`, slug)
}

func (s *Service) scanMoment(ctx context.Context, where string, arg any) (*Moment, error) {
	var m Moment
	err := s.db.QueryRow(ctx, `SELECT id::text, slug, name, campaign_id::text, event_id::text, fund_id::text,
		status, match_pool_cents, match_multiplier, text_keyword, starts_at, ends_at
		FROM fundraising_moments `+where, arg).Scan(
		&m.ID, &m.Slug, &m.Name, &m.CampaignID, &m.EventID, &m.FundID,
		&m.Status, &m.MatchPoolCents, &m.MatchMultiplier, &m.TextKeyword, &m.StartsAt, &m.EndsAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	levels, err := s.ListLevels(ctx, m.ID)
	if err != nil {
		return nil, err
	}
	m.Levels = levels
	return &m, nil
}

func (s *Service) ListMoments(ctx context.Context) ([]Moment, error) {
	rows, err := s.db.Query(ctx, `SELECT m.id::text, m.slug, m.name, m.campaign_id::text, m.event_id::text, m.fund_id::text,
		m.status, m.match_pool_cents, m.match_multiplier, m.text_keyword, m.starts_at, m.ends_at,
		c.goal_cents,
		COALESCE((SELECT sum(total_cents) FROM orders WHERE fundraising_moment_id=m.id AND status='completed'),0)
		+ COALESCE((SELECT sum(amount_cents) FROM pledges WHERE fundraising_moment_id=m.id),0) AS raised
		FROM fundraising_moments m JOIN campaigns c ON c.id=m.campaign_id ORDER BY m.created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Moment{}
	for rows.Next() {
		var m Moment
		if err := rows.Scan(&m.ID, &m.Slug, &m.Name, &m.CampaignID, &m.EventID, &m.FundID,
			&m.Status, &m.MatchPoolCents, &m.MatchMultiplier, &m.TextKeyword, &m.StartsAt, &m.EndsAt,
			&m.GoalCents, &m.RaisedCents); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// ---- Levels ----

func (s *Service) ListLevels(ctx context.Context, momentID string) ([]GivingLevel, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, label, amount_cents, goal_qty, sort
		FROM giving_levels WHERE moment_id=$1 ORDER BY sort, amount_cents DESC`, momentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []GivingLevel{}
	for rows.Next() {
		var l GivingLevel
		if err := rows.Scan(&l.ID, &l.Label, &l.AmountCents, &l.GoalQty, &l.Sort); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

func (s *Service) AddLevel(ctx context.Context, momentID string, l GivingLevel) (*GivingLevel, error) {
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO giving_levels (moment_id, label, amount_cents, goal_qty, sort)
		VALUES ($1,$2,$3,$4,$5) RETURNING id::text`,
		momentID, l.Label, l.AmountCents, l.GoalQty, l.Sort).Scan(&id)
	if err != nil {
		return nil, err
	}
	l.ID = id
	return &l, nil
}

func (s *Service) DeleteLevel(ctx context.Context, id string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM giving_levels WHERE id=$1`, id)
	return err
}

// ---- Recording floor gifts ----

// FloorGiftInput is a gift entered live (staff console or mobile give). Kind
// defaults to "pledge" (commit now, collect later); "paid" charges immediately.
type FloorGiftInput struct {
	MomentID    string
	ContactID   string // optional; else resolved from Email/name
	Email       string
	FirstName   string
	LastName    string
	AmountCents  int64
	LevelID      string
	Kind         string // "pledge" (default) | "paid"
	Method       string // for paid: cash|check|card|...
	Anonymous    bool   // show as "Anonymous" on the public display
	PaddleNumber int    // if >0 and no contact/email, resolve the donor from their paddle
}

// FloorGiftResult reports what was recorded.
type FloorGiftResult struct {
	Kind       string `json:"kind"`
	ContactID  string `json:"contact_id"`
	PledgeID   string `json:"pledge_id,omitempty"`
	OrderID    string `json:"order_id,omitempty"`
	Amount     int64  `json:"amount_cents"`
	MomentID   string `json:"moment_id"`
	CampaignID string `json:"campaign_id"`
}

// RecordFloorGift records a live gift against a moment: a pledge by default, or a
// paid gift. It reuses pledges.Create / fundraising.RecordDonation so the gift
// flows into the CRM normally, then tags it to the moment + level.
func (s *Service) RecordFloorGift(ctx context.Context, in FloorGiftInput, actorID string) (*FloorGiftResult, error) {
	if in.AmountCents <= 0 {
		return nil, errors.New("amount must be positive")
	}
	m, err := s.GetMoment(ctx, in.MomentID)
	if err != nil {
		return nil, err
	}
	contactID := in.ContactID
	if contactID == "" && in.PaddleNumber > 0 {
		if err := s.db.QueryRow(ctx, `SELECT contact_id::text FROM paddles WHERE moment_id=$1 AND paddle_number=$2`,
			m.ID, in.PaddleNumber).Scan(&contactID); err != nil {
			return nil, errors.New("paddle number not found")
		}
	}
	if contactID == "" {
		if in.Email == "" {
			return nil, errors.New("contact_id, paddle, or email required")
		}
		contactID, err = s.contacts.FindOrCreateByEmail(ctx, in.Email, in.FirstName, in.LastName, "")
		if err != nil {
			return nil, err
		}
	}
	res := &FloorGiftResult{ContactID: contactID, Amount: in.AmountCents, MomentID: m.ID, CampaignID: m.CampaignID}

	if in.Kind == "paid" {
		method := in.Method
		if method == "" {
			method = "cash"
		}
		campaignID := m.CampaignID
		di := fundraising.DonationInput{
			ContactID:   contactID,
			AmountCents: in.AmountCents,
			CampaignID:  &campaignID,
			FundID:      m.FundID,
			Method:      method,
			Source:      "gala",
		}
		order, err := s.fr.RecordDonation(ctx, di, actorID)
		if err != nil {
			return nil, err
		}
		if _, err := s.db.Exec(ctx, `UPDATE orders SET fundraising_moment_id=$1, giving_level_id=NULLIF($2,'')::uuid, gift_anonymous=$3 WHERE id=$4`,
			m.ID, in.LevelID, in.Anonymous, order.ID); err != nil {
			return nil, err
		}
		res.Kind = "paid"
		res.OrderID = order.ID
		return res, nil
	}

	// Default: a pledge (commit now, collect later).
	fundID := ""
	if m.FundID != nil {
		fundID = *m.FundID
	}
	pl, err := s.pl.Create(ctx, pledges.Input{
		ContactID:    contactID,
		AmountCents:  in.AmountCents,
		Installments: 1,
		Frequency:    "month",
		CampaignID:   m.CampaignID,
		FundID:       fundID,
		Notes:        "Raise the paddle",
	})
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(ctx, `UPDATE pledges SET fundraising_moment_id=$1, giving_level_id=NULLIF($2,'')::uuid, gift_anonymous=$3 WHERE id=$4`,
		m.ID, in.LevelID, in.Anonymous, pl.ID); err != nil {
		return nil, err
	}
	res.Kind = "pledge"
	res.PledgeID = pl.ID
	return res, nil
}

// ---- Snapshot ----

// Snapshot computes the full live state for a moment (by id). Paid gifts come
// from completed orders; commitments from pledges; both tagged to the moment.
func (s *Service) Snapshot(ctx context.Context, momentID string) (*Snapshot, error) {
	snap := &Snapshot{MomentID: momentID, UpdatedAt: time.Now()}
	var cfgRaw []byte
	err := s.db.QueryRow(ctx, `SELECT m.slug, m.name, m.status, m.match_pool_cents, m.match_multiplier, m.display_config, c.goal_cents
		FROM fundraising_moments m JOIN campaigns c ON c.id=m.campaign_id WHERE m.id=$1`, momentID).Scan(
		&snap.Slug, &snap.Name, &snap.Status, &snap.MatchPoolCents, &snap.MatchMultiplier, &cfgRaw, &snap.GoalCents)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if len(cfgRaw) > 0 {
		_ = json.Unmarshal(cfgRaw, &snap.Config)
	}

	// Paid totals (completed orders).
	var paidCount int
	_ = s.db.QueryRow(ctx, `SELECT COALESCE(sum(total_cents),0), count(*)
		FROM orders WHERE fundraising_moment_id=$1 AND status='completed'`, momentID).Scan(&snap.PaidCents, &paidCount)
	// Committed totals (pledges).
	var pledgeCount int
	_ = s.db.QueryRow(ctx, `SELECT COALESCE(sum(amount_cents),0), count(*)
		FROM pledges WHERE fundraising_moment_id=$1`, momentID).Scan(&snap.CommittedCents, &pledgeCount)
	snap.RaisedCents = snap.PaidCents + snap.CommittedCents
	snap.GiftCount = paidCount + pledgeCount
	_ = s.db.QueryRow(ctx, `SELECT count(*) FROM (
		SELECT contact_id FROM orders WHERE fundraising_moment_id=$1 AND status='completed'
		UNION SELECT contact_id FROM pledges WHERE fundraising_moment_id=$1) u`, momentID).Scan(&snap.DonorCount)

	// Matching: every dollar raised is multiplied, capped at the match pool. The
	// thermometer shows raised + matched (this is how galas count a match to goal).
	if snap.MatchMultiplier > 1 && snap.MatchPoolCents > 0 {
		matched := int64(math.Round(float64(snap.RaisedCents) * (snap.MatchMultiplier - 1)))
		if matched > snap.MatchPoolCents {
			matched = snap.MatchPoolCents
		}
		snap.MatchedCents = matched
	}
	snap.TotalWithMatchCents = snap.RaisedCents + snap.MatchedCents

	// GivingLevel progress.
	levels, err := s.ListLevels(ctx, momentID)
	if err != nil {
		return nil, err
	}
	claimed := map[string]struct {
		n   int
		amt int64
	}{}
	rows, err := s.db.Query(ctx, `SELECT giving_level_id::text, count(*), COALESCE(sum(amt),0) FROM (
		SELECT giving_level_id, total_cents amt FROM orders WHERE fundraising_moment_id=$1 AND status='completed' AND giving_level_id IS NOT NULL
		UNION ALL
		SELECT giving_level_id, amount_cents FROM pledges WHERE fundraising_moment_id=$1 AND giving_level_id IS NOT NULL
	) u GROUP BY giving_level_id`, momentID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id string
		var n int
		var amt int64
		if err := rows.Scan(&id, &n, &amt); err != nil {
			rows.Close()
			return nil, err
		}
		claimed[id] = struct {
			n   int
			amt int64
		}{n, amt}
	}
	rows.Close()
	snap.Levels = make([]LevelProgress, 0, len(levels))
	for _, l := range levels {
		c := claimed[l.ID]
		snap.Levels = append(snap.Levels, LevelProgress{GivingLevel: l, Claimed: c.n, RaisedCents: c.amt})
	}

	// Recent gifts (paid + pledges), newest first. Anonymized, hidden ones omitted
	// — this is the public on-screen ticker.
	snap.Recent = []GiftLine{}
	rrows, err := s.db.Query(ctx, `SELECT CASE WHEN anon THEN 'Anonymous' ELSE name END, amt, kind, at FROM (
		SELECT ct.display_name name, o.total_cents amt, 'paid' kind, o.created_at at, o.gift_anonymous anon
		FROM orders o JOIN contacts ct ON ct.id=o.contact_id
		WHERE o.fundraising_moment_id=$1 AND o.status='completed' AND NOT o.gift_hidden
		UNION ALL
		SELECT ct.display_name, p.amount_cents, 'pledge', p.created_at, p.gift_anonymous
		FROM pledges p JOIN contacts ct ON ct.id=p.contact_id
		WHERE p.fundraising_moment_id=$1 AND NOT p.gift_hidden
	) u ORDER BY at DESC LIMIT 20`, momentID)
	if err != nil {
		return nil, err
	}
	for rrows.Next() {
		var g GiftLine
		if err := rrows.Scan(&g.Name, &g.AmountCents, &g.Kind, &g.At); err != nil {
			rrows.Close()
			return nil, err
		}
		snap.Recent = append(snap.Recent, g)
	}
	rrows.Close()

	// Leaderboard (top givers across paid + pledged). Anonymous gifts collapse into
	// a single "Anonymous" row so no name is revealed.
	snap.Leaders = []LeaderLine{}
	lrows, err := s.db.Query(ctx, `SELECT name, sum(amt) total FROM (
		SELECT CASE WHEN o.gift_anonymous THEN 'Anonymous' ELSE ct.display_name END name, o.total_cents amt
		FROM orders o JOIN contacts ct ON ct.id=o.contact_id WHERE o.fundraising_moment_id=$1 AND o.status='completed'
		UNION ALL
		SELECT CASE WHEN p.gift_anonymous THEN 'Anonymous' ELSE ct.display_name END, p.amount_cents
		FROM pledges p JOIN contacts ct ON ct.id=p.contact_id WHERE p.fundraising_moment_id=$1
	) u GROUP BY name ORDER BY total DESC LIMIT 10`, momentID)
	if err != nil {
		return nil, err
	}
	for lrows.Next() {
		var l LeaderLine
		if err := lrows.Scan(&l.Name, &l.AmountCents); err != nil {
			lrows.Close()
			return nil, err
		}
		snap.Leaders = append(snap.Leaders, l)
	}
	lrows.Close()

	// Chapter leaderboard (friendly inter-chapter competition). Donors with no
	// chapter are excluded.
	snap.ChapterLeaders = []LeaderLine{}
	crows, err := s.db.Query(ctx, `SELECT ch.name, sum(amt) total FROM (
		SELECT contact_id, total_cents amt FROM orders WHERE fundraising_moment_id=$1 AND status='completed'
		UNION ALL
		SELECT contact_id, amount_cents FROM pledges WHERE fundraising_moment_id=$1
	) u JOIN contacts ct ON ct.id=u.contact_id JOIN chapters ch ON ch.id=ct.primary_chapter_id
	GROUP BY ch.name ORDER BY total DESC LIMIT 8`, momentID)
	if err != nil {
		return nil, err
	}
	for crows.Next() {
		var l LeaderLine
		if err := crows.Scan(&l.Name, &l.AmountCents); err != nil {
			crows.Close()
			return nil, err
		}
		snap.ChapterLeaders = append(snap.ChapterLeaders, l)
	}
	crows.Close()

	return snap, nil
}

// ---- Moderation ----

// Feed is the staff moderation view: recent gifts including hidden ones, with the
// real donor name and flags, so staff can hide or confirm what shows on screen.
func (s *Service) Feed(ctx context.Context, momentID string) ([]FeedItem, error) {
	rows, err := s.db.Query(ctx, `SELECT id, name, amt, kind, at, anon, hidden FROM (
		SELECT o.id::text id, ct.display_name name, o.total_cents amt, 'paid' kind, o.created_at at, o.gift_anonymous anon, o.gift_hidden hidden
		FROM orders o JOIN contacts ct ON ct.id=o.contact_id WHERE o.fundraising_moment_id=$1 AND o.status='completed'
		UNION ALL
		SELECT p.id::text, ct.display_name, p.amount_cents, 'pledge', p.created_at, p.gift_anonymous, p.gift_hidden
		FROM pledges p JOIN contacts ct ON ct.id=p.contact_id WHERE p.fundraising_moment_id=$1
	) u ORDER BY at DESC LIMIT 40`, momentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FeedItem{}
	for rows.Next() {
		var f FeedItem
		if err := rows.Scan(&f.ID, &f.Name, &f.AmountCents, &f.Kind, &f.At, &f.Anonymous, &f.Hidden); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// Moderate hides or reveals a single gift on the public ticker. kind selects the
// table; only "paid" (orders) and "pledge" (pledges) are accepted.
func (s *Service) Moderate(ctx context.Context, kind, giftID string, hidden bool) error {
	table := "orders"
	if kind == "pledge" {
		table = "pledges"
	} else if kind != "paid" {
		return errors.New("kind must be paid or pledge")
	}
	_, err := s.db.Exec(ctx, "UPDATE "+table+" SET gift_hidden=$1 WHERE id=$2", hidden, giftID)
	return err
}

// ---- Paddles ----

func (s *Service) ListPaddles(ctx context.Context, momentID string) ([]Paddle, error) {
	rows, err := s.db.Query(ctx, `SELECT p.id::text, p.paddle_number, p.contact_id::text, ct.display_name
		FROM paddles p JOIN contacts ct ON ct.id=p.contact_id WHERE p.moment_id=$1 ORDER BY p.paddle_number`, momentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Paddle{}
	for rows.Next() {
		var p Paddle
		if err := rows.Scan(&p.ID, &p.PaddleNumber, &p.ContactID, &p.ContactName); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// AssignPaddle maps a paddle number to a contact (resolving/creating by email when
// no contact id is given). Re-assigning a number updates its holder.
func (s *Service) AssignPaddle(ctx context.Context, momentID string, number int, contactID, email, first, last string) (*Paddle, error) {
	if number <= 0 {
		return nil, errors.New("paddle_number must be positive")
	}
	if contactID == "" {
		if email == "" {
			return nil, errors.New("contact_id or email required")
		}
		var err error
		contactID, err = s.contacts.FindOrCreateByEmail(ctx, email, first, last, "")
		if err != nil {
			return nil, err
		}
	}
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO paddles (moment_id, paddle_number, contact_id)
		VALUES ($1,$2,$3) ON CONFLICT (moment_id, paddle_number) DO UPDATE SET contact_id=EXCLUDED.contact_id
		RETURNING id::text`, momentID, number, contactID).Scan(&id)
	if err != nil {
		return nil, err
	}
	var p Paddle
	err = s.db.QueryRow(ctx, `SELECT p.id::text, p.paddle_number, p.contact_id::text, ct.display_name
		FROM paddles p JOIN contacts ct ON ct.id=p.contact_id WHERE p.id=$1`, id).Scan(
		&p.ID, &p.PaddleNumber, &p.ContactID, &p.ContactName)
	return &p, err
}

// LookupPaddle finds the holder of a paddle number (for the auctioneer).
func (s *Service) LookupPaddle(ctx context.Context, momentID string, number int) (*Paddle, error) {
	var p Paddle
	err := s.db.QueryRow(ctx, `SELECT p.id::text, p.paddle_number, p.contact_id::text, ct.display_name
		FROM paddles p JOIN contacts ct ON ct.id=p.contact_id WHERE p.moment_id=$1 AND p.paddle_number=$2`,
		momentID, number).Scan(&p.ID, &p.PaddleNumber, &p.ContactID, &p.ContactName)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func (s *Service) DeletePaddle(ctx context.Context, id string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM paddles WHERE id=$1`, id)
	return err
}

// ---- Text-to-give (inbound SMS) ----

// TextGiftResult carries the SMS reply to send back plus what was recorded.
type TextGiftResult struct {
	Reply       string
	Recorded    bool
	AmountCents int64
	MomentID    string
	ContactID   string
}

// TextToGive processes an inbound SMS "KEYWORD [amount]". With an amount it records
// a PLEDGE (no card on file over SMS — collected later) tied to the keyword's moment
// and returns a confirmation reply; without one it prompts for an amount.
func (s *Service) TextToGive(ctx context.Context, keyword, phone string, amountCents int64) (*TextGiftResult, error) {
	var mid, name string
	err := s.db.QueryRow(ctx, `SELECT id::text, name FROM fundraising_moments
		WHERE lower(text_keyword)=lower($1) AND status <> 'ended'`, keyword).Scan(&mid, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return &TextGiftResult{Reply: "Sorry, we didn't recognize that keyword. Text your event keyword and amount, e.g. GALA 100."}, nil
	}
	if err != nil {
		return nil, err
	}
	if amountCents <= 0 {
		return &TextGiftResult{MomentID: mid, Reply: fmt.Sprintf("Reply with an amount to give to %s — e.g. text %s 100", name, keyword)}, nil
	}
	contactID, err := s.contacts.FindOrCreateByPhone(ctx, phone, "", "")
	if err != nil {
		return nil, err
	}
	if _, err := s.RecordFloorGift(ctx, FloorGiftInput{MomentID: mid, ContactID: contactID, AmountCents: amountCents, Kind: "pledge"}, ""); err != nil {
		return nil, err
	}
	return &TextGiftResult{
		Recorded: true, AmountCents: amountCents, MomentID: mid, ContactID: contactID,
		Reply: fmt.Sprintf("Thank you! Your %s pledge to %s is confirmed. We'll follow up to collect. 🎉", usd(amountCents), name),
	}, nil
}

// usd formats integer cents as a human dollar string ($1,000 or $12.50).
func usd(cents int64) string {
	if cents%100 == 0 {
		return fmt.Sprintf("$%d", cents/100)
	}
	return fmt.Sprintf("$%d.%02d", cents/100, cents%100)
}

// ---- Post-event reconciliation report ----

// Report is the post-event settlement/reconciliation for a moment: headline totals,
// the outstanding pledges to collect, and auction results.
type Report struct {
	MomentID       string            `json:"moment_id"`
	Name           string            `json:"name"`
	GoalCents      int64             `json:"goal_cents"`
	PaidCents      int64             `json:"paid_cents"`
	CommittedCents int64             `json:"committed_cents"`
	MatchedCents   int64             `json:"matched_cents"`
	TotalCents     int64             `json:"total_cents"`
	GiftCount      int               `json:"gift_count"`
	DonorCount     int               `json:"donor_count"`
	Outstanding    []OutstandingRow  `json:"outstanding"`     // pledges still to collect
	OutstandingCents int64           `json:"outstanding_cents"`
	AuctionResults []AuctionResult   `json:"auction_results"` // sold lots
}

type OutstandingRow struct {
	ContactID   string `json:"contact_id"`
	Name        string `json:"name"`
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	AmountCents int64  `json:"amount_cents"`
}

type AuctionResult struct {
	Item        string `json:"item"`
	Winner      string `json:"winner"`
	AmountCents int64  `json:"amount_cents"`
}

// MomentReport builds the reconciliation report. Totals reuse the snapshot math;
// outstanding = pledges not yet completed (the collection worklist); auction results
// come from sold lots.
func (s *Service) MomentReport(ctx context.Context, momentID string) (*Report, error) {
	snap, err := s.Snapshot(ctx, momentID)
	if err != nil {
		return nil, err
	}
	r := &Report{
		MomentID: momentID, Name: snap.Name, GoalCents: snap.GoalCents,
		PaidCents: snap.PaidCents, CommittedCents: snap.CommittedCents, MatchedCents: snap.MatchedCents,
		TotalCents: snap.TotalWithMatchCents, GiftCount: snap.GiftCount, DonorCount: snap.DonorCount,
		Outstanding: []OutstandingRow{}, AuctionResults: []AuctionResult{},
	}

	orows, err := s.db.Query(ctx, `SELECT ct.id::text, ct.display_name,
		COALESCE(em.address,''), COALESCE(ph.number_e164,''), p.amount_cents
		FROM pledges p JOIN contacts ct ON ct.id=p.contact_id
		LEFT JOIN LATERAL (SELECT address FROM emails WHERE contact_id=ct.id ORDER BY is_primary DESC LIMIT 1) em ON true
		LEFT JOIN LATERAL (SELECT number_e164 FROM phones WHERE contact_id=ct.id ORDER BY is_primary DESC LIMIT 1) ph ON true
		WHERE p.fundraising_moment_id=$1 AND p.status <> 'completed'
		ORDER BY p.amount_cents DESC`, momentID)
	if err != nil {
		return nil, err
	}
	for orows.Next() {
		var o OutstandingRow
		if err := orows.Scan(&o.ContactID, &o.Name, &o.Email, &o.Phone, &o.AmountCents); err != nil {
			orows.Close()
			return nil, err
		}
		r.Outstanding = append(r.Outstanding, o)
		r.OutstandingCents += o.AmountCents
	}
	orows.Close()

	arows, err := s.db.Query(ctx, `SELECT i.name, COALESCE(wc.display_name,''), COALESCE(i.sold_cents,0)
		FROM auction_items i LEFT JOIN contacts wc ON wc.id=i.winner_contact_id
		WHERE i.moment_id=$1 AND i.status='sold' ORDER BY i.sold_cents DESC`, momentID)
	if err != nil {
		return nil, err
	}
	for arows.Next() {
		var a AuctionResult
		if err := arows.Scan(&a.Item, &a.Winner, &a.AmountCents); err != nil {
			arows.Close()
			return nil, err
		}
		r.AuctionResults = append(r.AuctionResults, a)
	}
	arows.Close()

	return r, nil
}

// Collect settles outstanding pledges for a moment in one batch (the gala cashier
// step): it records a payment for every pending installment, optionally limited to
// specific donors. Returns how many installments were paid and the total collected.
func (s *Service) Collect(ctx context.Context, momentID string, contactIDs []string, method, actorID string) (int, int64, error) {
	if method == "" {
		method = "card"
	}
	query := `SELECT pi.pledge_id::text, pi.id::text, pi.amount_cents
		FROM pledge_installments pi JOIN pledges p ON p.id=pi.pledge_id
		WHERE p.fundraising_moment_id=$1 AND pi.status='pending'`
	args := []any{momentID}
	if len(contactIDs) > 0 {
		query += ` AND p.contact_id = ANY($2)`
		args = append(args, contactIDs)
	}
	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return 0, 0, err
	}
	type due struct {
		pledgeID, instID string
		amount           int64
	}
	var list []due
	for rows.Next() {
		var d due
		if err := rows.Scan(&d.pledgeID, &d.instID, &d.amount); err != nil {
			rows.Close()
			return 0, 0, err
		}
		list = append(list, d)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, 0, err
	}
	var n int
	var cents int64
	for _, d := range list {
		if err := s.pl.Pay(ctx, d.pledgeID, d.instID, method, actorID); err != nil {
			continue // best-effort batch: skip a failed charge, keep collecting the rest
		}
		n++
		cents += d.amount
	}
	return n, cents, nil
}
