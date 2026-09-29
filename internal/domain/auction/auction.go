// Package auction powers silent + live auctions attached to a fundraising moment.
// Bids are recorded per item; when an item is sold (closed to its high bidder, or
// hammered on the floor) the winning amount is recorded as a paid gift against the
// moment, so it counts on the live thermometer and leaderboard. Outbid donors get
// an SMS. Business logic reuses fundraising (gift), contact (resolve donor), and the
// SMS port (alerts); Postgres is used directly per the project's port rules.
package auction

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/contact"
	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// ErrNotFound is returned when an item does not exist.
var ErrNotFound = errors.New("not found")

// ErrBidTooLow is returned when a bid does not meet the minimum next bid.
var ErrBidTooLow = errors.New("bid too low")

type Service struct {
	db       *pgxpool.Pool
	fr       *fundraising.Service
	contacts *contact.Service
	sms      ports.SmsSender
	log      *slog.Logger
}

func New(db *pgxpool.Pool, fr *fundraising.Service, contacts *contact.Service, sms ports.SmsSender, log *slog.Logger) *Service {
	return &Service{db: db, fr: fr, contacts: contacts, sms: sms, log: log}
}

// Lot is an auction lot with its live bid state.
type Lot struct {
	ID                   string  `json:"id"`
	MomentID             string  `json:"moment_id"`
	Name                 string  `json:"name"`
	Description          *string `json:"description,omitempty"`
	Category             string  `json:"category"` // silent | live
	FairMarketValueCents int64   `json:"fair_market_value_cents"`
	StartingBidCents     int64   `json:"starting_bid_cents"`
	MinIncrementCents    int64   `json:"min_increment_cents"`
	ImageURL             *string `json:"image_url,omitempty"`
	Status               string  `json:"status"` // open | closed | sold
	WinnerContactID      *string `json:"winner_contact_id,omitempty"`
	WinnerName           string  `json:"winner_name,omitempty"`
	SoldCents            *int64  `json:"sold_cents,omitempty"`
	Sort                 int     `json:"sort"`
	// Live-computed:
	CurrentBidCents int64  `json:"current_bid_cents"`
	BidCount        int    `json:"bid_count"`
	HighBidderName  string `json:"high_bidder_name,omitempty"`
	MinNextBidCents int64  `json:"min_next_bid_cents"`
	Bids            []LotBid  `json:"bids,omitempty"`
}

type LotBid struct {
	ID          string    `json:"id"`
	ContactID   string    `json:"contact_id"`
	ContactName string    `json:"contact_name"`
	AmountCents int64     `json:"amount_cents"`
	Source      string    `json:"source"`
	CreatedAt   time.Time `json:"created_at"`
}

type LotInput struct {
	Name                 string
	Description          string
	Category             string
	FairMarketValueCents int64
	StartingBidCents     int64
	MinIncrementCents    int64
	ImageURL             string
	Sort                 int
}

func (s *Service) CreateItem(ctx context.Context, momentID string, in LotInput) (*Lot, error) {
	if in.Category == "" {
		in.Category = "silent"
	}
	if in.MinIncrementCents <= 0 {
		in.MinIncrementCents = 500
	}
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO auction_items
		(moment_id, name, description, category, fair_market_value_cents, starting_bid_cents, min_increment_cents, image_url, sort)
		VALUES ($1,$2,NULLIF($3,''),$4,$5,$6,$7,NULLIF($8,''),$9) RETURNING id::text`,
		momentID, in.Name, in.Description, in.Category, in.FairMarketValueCents, in.StartingBidCents,
		in.MinIncrementCents, in.ImageURL, in.Sort).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.GetItem(ctx, id)
}

func (s *Service) DeleteItem(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM auction_items WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// scanItems runs the item query (with computed high bid) for a WHERE clause.
func (s *Service) scanItems(ctx context.Context, where string, arg any) ([]Lot, error) {
	rows, err := s.db.Query(ctx, `SELECT i.id::text, i.moment_id::text, i.name, i.description, i.category,
		i.fair_market_value_cents, i.starting_bid_cents, i.min_increment_cents, i.image_url, i.status,
		i.winner_contact_id::text, wc.display_name, i.sold_cents, i.sort,
		COALESCE(hb.amount,0) AS current_bid, COALESCE(hb.cnt,0) AS bid_count, hb.name AS high_name
		FROM auction_items i
		LEFT JOIN contacts wc ON wc.id=i.winner_contact_id
		LEFT JOIN LATERAL (
			SELECT max(b.amount_cents) AS amount, count(*) AS cnt,
			       (SELECT ct.display_name FROM auction_bids b2 JOIN contacts ct ON ct.id=b2.contact_id
			        WHERE b2.item_id=i.id ORDER BY b2.amount_cents DESC, b2.created_at ASC LIMIT 1) AS name
			FROM auction_bids b WHERE b.item_id=i.id
		) hb ON true
		`+where+` ORDER BY i.sort, i.created_at`, arg)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Lot{}
	for rows.Next() {
		var it Lot
		var winnerID, winnerName, highName *string
		if err := rows.Scan(&it.ID, &it.MomentID, &it.Name, &it.Description, &it.Category,
			&it.FairMarketValueCents, &it.StartingBidCents, &it.MinIncrementCents, &it.ImageURL, &it.Status,
			&winnerID, &winnerName, &it.SoldCents, &it.Sort,
			&it.CurrentBidCents, &it.BidCount, &highName); err != nil {
			return nil, err
		}
		it.WinnerContactID = winnerID
		if winnerName != nil {
			it.WinnerName = *winnerName
		}
		if highName != nil {
			it.HighBidderName = *highName
		}
		it.MinNextBidCents = s.minNext(it)
		out = append(out, it)
	}
	return out, rows.Err()
}

func (s *Service) minNext(it Lot) int64 {
	if it.CurrentBidCents > 0 {
		return it.CurrentBidCents + it.MinIncrementCents
	}
	if it.StartingBidCents > 0 {
		return it.StartingBidCents
	}
	return it.MinIncrementCents
}

func (s *Service) ListItems(ctx context.Context, momentID string) ([]Lot, error) {
	return s.scanItems(ctx, `WHERE i.moment_id=$1`, momentID)
}

func (s *Service) GetItem(ctx context.Context, id string) (*Lot, error) {
	items, err := s.scanItems(ctx, `WHERE i.id=$1`, id)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, ErrNotFound
	}
	it := items[0]
	bids, err := s.bids(ctx, id)
	if err != nil {
		return nil, err
	}
	it.Bids = bids
	return &it, nil
}

func (s *Service) bids(ctx context.Context, itemID string) ([]LotBid, error) {
	rows, err := s.db.Query(ctx, `SELECT b.id::text, b.contact_id::text, ct.display_name, b.amount_cents, b.source, b.created_at
		FROM auction_bids b JOIN contacts ct ON ct.id=b.contact_id WHERE b.item_id=$1
		ORDER BY b.amount_cents DESC, b.created_at ASC LIMIT 25`, itemID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LotBid{}
	for rows.Next() {
		var b LotBid
		if err := rows.Scan(&b.ID, &b.ContactID, &b.ContactName, &b.AmountCents, &b.Source, &b.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

// BidInput identifies the bidder (existing contact, or resolved by email/phone).
type BidInput struct {
	ContactID   string
	Email       string
	Phone       string
	FirstName   string
	LastName    string
	AmountCents int64
	Source      string // online (default) | floor
}

// BidResult reports the item's new state and whether a previous bidder was outbid.
type BidResult struct {
	Lot   *Lot `json:"item"`
	Outbid bool  `json:"outbid"`
}

// PlaceBid validates and records a bid, then (best-effort) texts the outbid donor.
func (s *Service) PlaceBid(ctx context.Context, itemID string, in BidInput) (*BidResult, error) {
	it, err := s.GetItem(ctx, itemID)
	if err != nil {
		return nil, err
	}
	if it.Status != "open" {
		return nil, errors.New("bidding is closed for this item")
	}
	minNext := s.minNext(*it)
	if in.AmountCents < minNext {
		return nil, fmt.Errorf("%w: minimum next bid is %s", ErrBidTooLow, usd(minNext))
	}

	// Resolve the bidder.
	contactID := in.ContactID
	if contactID == "" {
		switch {
		case in.Email != "":
			contactID, err = s.contacts.FindOrCreateByEmail(ctx, in.Email, in.FirstName, in.LastName, "")
		case in.Phone != "":
			contactID, err = s.contacts.FindOrCreateByPhone(ctx, in.Phone, in.FirstName, in.LastName)
		default:
			return nil, errors.New("contact_id, email, or phone required")
		}
		if err != nil {
			return nil, err
		}
	}

	// Who currently leads (before this bid) — they may be getting outbid.
	prevHigh := ""
	_ = s.db.QueryRow(ctx, `SELECT contact_id::text FROM auction_bids WHERE item_id=$1
		ORDER BY amount_cents DESC, created_at ASC LIMIT 1`, itemID).Scan(&prevHigh)

	source := in.Source
	if source != "floor" {
		source = "online"
	}
	if _, err := s.db.Exec(ctx, `INSERT INTO auction_bids (item_id, contact_id, amount_cents, source)
		VALUES ($1,$2,$3,$4)`, itemID, contactID, in.AmountCents, source); err != nil {
		return nil, err
	}

	outbid := prevHigh != "" && prevHigh != contactID
	if outbid {
		s.notifyOutbid(ctx, prevHigh, it.Name, in.AmountCents)
	}
	updated, err := s.GetItem(ctx, itemID)
	if err != nil {
		return nil, err
	}
	return &BidResult{Lot: updated, Outbid: outbid}, nil
}

// notifyOutbid best-effort texts the previous high bidder that they've been outbid.
func (s *Service) notifyOutbid(ctx context.Context, contactID, itemName string, newHigh int64) {
	if s.sms == nil {
		return
	}
	var phone string
	if err := s.db.QueryRow(ctx, `SELECT number_e164 FROM phones WHERE contact_id=$1 ORDER BY is_primary DESC LIMIT 1`, contactID).Scan(&phone); err != nil || phone == "" {
		return
	}
	msg := fmt.Sprintf("You've been outbid on \"%s\" — the high bid is now %s. Reply to bid again!", itemName, usd(newHigh))
	if err := s.sms.Send(ctx, phone, msg); err != nil {
		s.log.Warn("outbid sms", "err", err)
	}
}

// CloseItem ends a (silent) item, awarding it to the current high bidder and
// recording their winning bid as a gift on the moment. No-op winner if no bids.
func (s *Service) CloseItem(ctx context.Context, id string) (*Lot, error) {
	it, err := s.GetItem(ctx, id)
	if err != nil {
		return nil, err
	}
	if it.CurrentBidCents <= 0 {
		if _, err := s.db.Exec(ctx, `UPDATE auction_items SET status='closed', updated_at=now() WHERE id=$1`, id); err != nil {
			return nil, err
		}
		return s.GetItem(ctx, id)
	}
	var winner string
	if err := s.db.QueryRow(ctx, `SELECT contact_id::text FROM auction_bids WHERE item_id=$1
		ORDER BY amount_cents DESC, created_at ASC LIMIT 1`, id).Scan(&winner); err != nil {
		return nil, err
	}
	return s.sell(ctx, it, winner, it.CurrentBidCents)
}

// SellItem hammers a (live) item to an explicit winner at an explicit price.
func (s *Service) SellItem(ctx context.Context, id, winnerContactID string, soldCents int64) (*Lot, error) {
	it, err := s.GetItem(ctx, id)
	if err != nil {
		return nil, err
	}
	if winnerContactID == "" || soldCents <= 0 {
		return nil, errors.New("winner and sold amount required")
	}
	return s.sell(ctx, it, winnerContactID, soldCents)
}

// sell marks the item sold and records the winning amount as a gift on the moment.
func (s *Service) sell(ctx context.Context, it *Lot, winnerContactID string, soldCents int64) (*Lot, error) {
	if _, err := s.db.Exec(ctx, `UPDATE auction_items SET status='sold', winner_contact_id=$2, sold_cents=$3, updated_at=now() WHERE id=$1`,
		it.ID, winnerContactID, soldCents); err != nil {
		return nil, err
	}
	// Record the winning bid as a paid gift tagged to the moment (counts on the thermometer).
	var campaignID string
	var fundID *string
	if err := s.db.QueryRow(ctx, `SELECT campaign_id::text, fund_id::text FROM fundraising_moments WHERE id=$1`, it.MomentID).Scan(&campaignID, &fundID); err != nil {
		return nil, err
	}
	order, err := s.fr.RecordDonation(ctx, fundraising.DonationInput{
		ContactID: winnerContactID, AmountCents: soldCents, CampaignID: &campaignID, FundID: fundID,
		Method: "card", Source: "auction",
	}, "")
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(ctx, `UPDATE orders SET fundraising_moment_id=$1 WHERE id=$2`, it.MomentID, order.ID); err != nil {
		return nil, err
	}
	return s.GetItem(ctx, it.ID)
}

// MomentIDForItem returns the moment an item belongs to (for realtime fan-out).
func (s *Service) MomentIDForItem(ctx context.Context, itemID string) (string, error) {
	var mid string
	err := s.db.QueryRow(ctx, `SELECT moment_id::text FROM auction_items WHERE id=$1`, itemID).Scan(&mid)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return mid, err
}

func usd(cents int64) string {
	if cents%100 == 0 {
		return fmt.Sprintf("$%d", cents/100)
	}
	return fmt.Sprintf("$%d.%02d", cents/100, cents%100)
}
