package local

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// TwilioSMS sends real SMS via Twilio's REST API (SMS_ADAPTER=twilio). It mirrors
// the Stripe adapter's form-encoded POST + Basic auth shape.
type TwilioSMS struct {
	accountSID string
	authToken  string
	from       string
	http       *http.Client
	base       string
}

// NewTwilio builds the adapter. Credentials come from TWILIO_* env via config.
func NewTwilio(accountSID, authToken, from string) *TwilioSMS {
	return &TwilioSMS{
		accountSID: accountSID,
		authToken:  authToken,
		from:       from,
		http:       &http.Client{Timeout: 10 * time.Second},
		base:       "https://api.twilio.com",
	}
}

func (t *TwilioSMS) Send(ctx context.Context, to, body string) error {
	form := url.Values{"From": {t.from}, "To": {to}, "Body": {body}}
	path := fmt.Sprintf("/2010-04-01/Accounts/%s/Messages.json", t.accountSID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, t.base+path, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.SetBasicAuth(t.accountSID, t.authToken)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := t.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var e struct {
			Message string `json:"message"`
		}
		_ = json.NewDecoder(resp.Body).Decode(&e)
		return fmt.Errorf("twilio %s: %s", resp.Status, e.Message)
	}
	return nil
}

var _ ports.SmsSender = (*TwilioSMS)(nil)
