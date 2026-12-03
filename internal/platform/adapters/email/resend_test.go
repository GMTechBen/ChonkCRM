package email

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"gitlab.com/gmtech1/chonk/internal/platform/ports"
)

func TestResendMailer_Send(t *testing.T) {
	var gotAuth, gotCT, gotMethod, gotPath string
	var gotBody resendPayload

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotCT = r.Header.Get("Content-Type")
		gotMethod = r.Method
		gotPath = r.URL.Path
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &gotBody)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"id":"re_123"}`))
	}))
	defer srv.Close()

	m := NewResendMailer("re_test_key", "no-reply@chonkcrm.com")
	m.endpoint = srv.URL
	m.http = srv.Client()

	err := m.Send(context.Background(), ports.Email{
		To:      []string{"member@example.com"},
		Subject: "Reset your password",
		HTML:    "<p>link</p>",
	})
	if err != nil {
		t.Fatalf("Send: %v", err)
	}
	if gotMethod != http.MethodPost {
		t.Errorf("method = %q, want POST", gotMethod)
	}
	if gotPath != "/" {
		t.Errorf("path = %q, want /", gotPath)
	}
	if gotAuth != "Bearer re_test_key" {
		t.Errorf("auth = %q, want Bearer re_test_key", gotAuth)
	}
	if gotCT != "application/json" {
		t.Errorf("content-type = %q", gotCT)
	}
	if gotBody.From != "no-reply@chonkcrm.com" { // default From applied
		t.Errorf("from = %q, want default", gotBody.From)
	}
	if len(gotBody.To) != 1 || gotBody.To[0] != "member@example.com" {
		t.Errorf("to = %v", gotBody.To)
	}
	if gotBody.Subject != "Reset your password" || gotBody.HTML != "<p>link</p>" {
		t.Errorf("subject/html mismatch: %q / %q", gotBody.Subject, gotBody.HTML)
	}
}

func TestResendMailer_Send_ErrorStatus(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnprocessableEntity)
		_, _ = w.Write([]byte(`{"message":"domain not verified"}`))
	}))
	defer srv.Close()

	m := NewResendMailer("re_test_key", "no-reply@chonkcrm.com")
	m.endpoint = srv.URL
	m.http = srv.Client()

	err := m.Send(context.Background(), ports.Email{To: []string{"x@example.com"}, Subject: "s"})
	if err == nil {
		t.Fatal("expected error on non-2xx status")
	}
}
