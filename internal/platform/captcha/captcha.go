// Package captcha verifies CAPTCHA tokens (Cloudflare Turnstile, and legacy
// reCAPTCHA). When no secret is configured it is a pass-through, so local dev and
// self-hosters without a CAPTCHA provider still work.
package captcha

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"
)

var client = &http.Client{Timeout: 8 * time.Second}

const turnstileVerifyURL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

// VerifyTurnstile validates a Cloudflare Turnstile token server-side (the browser
// must never call siteverify directly). Returns true when the token is valid, or
// when no secret is configured (dev / disabled). Fails closed on network/errors.
func VerifyTurnstile(ctx context.Context, secret, token, remoteIP string) bool {
	if secret == "" {
		return true // pass-through in dev / when disabled
	}
	if token == "" || len(token) > 2048 {
		return false
	}
	form := url.Values{"secret": {secret}, "response": {token}}
	if remoteIP != "" {
		form.Set("remoteip", remoteIP)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, turnstileVerifyURL, strings.NewReader(form.Encode()))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return false
	}
	var out struct {
		Success bool `json:"success"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return false
	}
	return out.Success
}

// Verify returns true if the token is valid (or if no secret is configured).
func Verify(ctx context.Context, secret, token, remoteIP string) bool {
	if secret == "" {
		return true // pass-through in dev / when disabled
	}
	if token == "" {
		return false
	}
	form := url.Values{"secret": {secret}, "response": {token}}
	if remoteIP != "" {
		form.Set("remoteip", remoteIP)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		"https://www.google.com/recaptcha/api/siteverify", strings.NewReader(form.Encode()))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	var out struct {
		Success bool `json:"success"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return false
	}
	return out.Success
}
