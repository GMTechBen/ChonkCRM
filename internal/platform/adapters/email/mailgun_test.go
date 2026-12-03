package email

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"gitlab.com/gmtech1/chonk/internal/platform/ports"
)

func TestMailgunMailer_Send(t *testing.T) {
	var gotUser, gotPass string
	var gotOK bool
	var gotPath, gotCT string
	var gotForm url.Values

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotUser, gotPass, gotOK = r.BasicAuth()
		gotPath = r.URL.Path
		gotCT = r.Header.Get("Content-Type")
		_ = r.ParseForm()
		gotForm = r.PostForm
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"id":"<x@mg>","message":"Queued"}`))
	}))
	defer srv.Close()

	m := NewMailgunMailer("key-abc", "mg.chonkcrm.com", "no-reply@mg.chonkcrm.com", srv.URL)

	err := m.Send(context.Background(), ports.Email{
		To:      []string{"a@example.com", "b@example.com"},
		Subject: "Reset your password",
		HTML:    "<p>link</p>",
	})
	if err != nil {
		t.Fatalf("Send: %v", err)
	}
	if !gotOK || gotUser != "api" || gotPass != "key-abc" {
		t.Errorf("basic auth = %q:%q ok=%v, want api:key-abc", gotUser, gotPass, gotOK)
	}
	if !strings.HasSuffix(gotPath, "/mg.chonkcrm.com/messages") {
		t.Errorf("path = %q, want …/mg.chonkcrm.com/messages", gotPath)
	}
	if !strings.HasPrefix(gotCT, "application/x-www-form-urlencoded") {
		t.Errorf("content-type = %q", gotCT)
	}
	if gotForm.Get("from") != "no-reply@mg.chonkcrm.com" {
		t.Errorf("from = %q, want default", gotForm.Get("from"))
	}
	if to := gotForm["to"]; len(to) != 2 || to[0] != "a@example.com" || to[1] != "b@example.com" {
		t.Errorf("to = %v, want both recipients", to)
	}
	if gotForm.Get("subject") != "Reset your password" || gotForm.Get("html") != "<p>link</p>" {
		t.Errorf("subject/html mismatch: %q / %q", gotForm.Get("subject"), gotForm.Get("html"))
	}
}

func TestMailgunMailer_Send_ErrorStatus(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte("Forbidden"))
	}))
	defer srv.Close()

	m := NewMailgunMailer("bad", "mg.chonkcrm.com", "no-reply@mg.chonkcrm.com", srv.URL)
	if err := m.Send(context.Background(), ports.Email{To: []string{"x@example.com"}, Subject: "s"}); err == nil {
		t.Fatal("expected error on non-2xx status")
	}
}

func TestNewMailgunMailer_DefaultRegion(t *testing.T) {
	m := NewMailgunMailer("k", "d", "f", "")
	if m.baseURL != defaultMailgunBaseURL {
		t.Errorf("baseURL = %q, want default US region", m.baseURL)
	}
}
