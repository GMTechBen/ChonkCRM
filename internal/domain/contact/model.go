// Package contact implements the core CRM contact model: contacts and their
// communication channels, tags, and JSONB custom fields (validated against the
// custom_field_defs registry).
package contact

import "time"

// Contact is a person, organization, or household.
type Contact struct {
	ID               string         `json:"id"`
	Kind             string         `json:"kind"`
	FirstName        *string        `json:"first_name,omitempty"`
	LastName         *string        `json:"last_name,omitempty"`
	OrgName          *string        `json:"org_name,omitempty"`
	DisplayName      string         `json:"display_name"`
	LifecycleStage   *string        `json:"lifecycle_stage,omitempty"`
	Source           *string        `json:"source,omitempty"`
	BirthDate        *string        `json:"birth_date,omitempty"`
	IsMinor          bool           `json:"is_minor"`
	IsDeceased       bool           `json:"is_deceased"`
	DoNotEmail       bool           `json:"do_not_email"`
	DoNotPhone       bool           `json:"do_not_phone"`
	DoNotSMS         bool           `json:"do_not_sms"`
	PreferredChannel *string        `json:"preferred_channel,omitempty"`
	PrimaryChapterID *string        `json:"primary_chapter_id,omitempty"`
	Custom           map[string]any `json:"custom"`
	CreatedAt        time.Time      `json:"created_at"`
	UpdatedAt        time.Time      `json:"updated_at"`

	Emails    []Email   `json:"emails,omitempty"`
	Phones    []Phone   `json:"phones,omitempty"`
	Addresses []Address `json:"addresses,omitempty"`
	TagIDs    []string  `json:"tag_ids,omitempty"`
}

// Email is a contact email address.
type Email struct {
	ID        string `json:"id,omitempty"`
	Address   string `json:"address"`
	Type      string `json:"type,omitempty"`
	IsPrimary bool   `json:"is_primary,omitempty"`
	IsBulkOK  *bool  `json:"is_bulk_ok,omitempty"` // nil => true
	OnHold    bool   `json:"on_hold,omitempty"`
}

// Phone is a contact phone number.
type Phone struct {
	ID         string `json:"id,omitempty"`
	NumberE164 string `json:"number_e164"`
	Type       string `json:"type,omitempty"`
	IsPrimary  bool   `json:"is_primary,omitempty"`
	SMSOK      bool   `json:"sms_ok,omitempty"`
}

// Address is a contact postal address.
type Address struct {
	ID         string `json:"id,omitempty"`
	Type       string `json:"type,omitempty"`
	Line1      string `json:"line1,omitempty"`
	Line2      string `json:"line2,omitempty"`
	City       string `json:"city,omitempty"`
	Region     string `json:"region,omitempty"`
	PostalCode string `json:"postal_code,omitempty"`
	Country    string `json:"country,omitempty"`
	IsPrimary  bool   `json:"is_primary,omitempty"`
}

// Input is the create/update payload (comms arrays fully replace on update).
type Input struct {
	Kind             string         `json:"kind,omitempty"`
	FirstName        *string        `json:"first_name,omitempty"`
	LastName         *string        `json:"last_name,omitempty"`
	OrgName          *string        `json:"org_name,omitempty"`
	DisplayName      *string        `json:"display_name,omitempty"`
	LifecycleStage   *string        `json:"lifecycle_stage,omitempty"`
	Source           *string        `json:"source,omitempty"`
	BirthDate        *string        `json:"birth_date,omitempty"`
	IsDeceased       *bool          `json:"is_deceased,omitempty"`
	PreferredChannel *string        `json:"preferred_channel,omitempty"`
	PrimaryChapterID *string        `json:"primary_chapter_id,omitempty"`
	DoNotEmail       *bool          `json:"do_not_email,omitempty"`
	DoNotPhone       *bool          `json:"do_not_phone,omitempty"`
	DoNotSMS         *bool          `json:"do_not_sms,omitempty"`
	Custom           map[string]any `json:"custom,omitempty"`
	Emails           *[]Email       `json:"emails,omitempty"`
	Phones           *[]Phone       `json:"phones,omitempty"`
	Addresses        *[]Address     `json:"addresses,omitempty"`
}

// SearchParams controls list/search.
type SearchParams struct {
	Query     string
	ChapterID string
	TagID     string
	Limit     int
	Offset    int
	// ChapterScopes restricts results when the caller is chapter-scoped (empty = global).
	ChapterScopes []string
}

// SearchResult is a page of contacts plus the total count.
type SearchResult struct {
	Contacts []Contact `json:"contacts"`
	Total    int64     `json:"total"`
	Limit    int       `json:"limit"`
	Offset   int       `json:"offset"`
}
