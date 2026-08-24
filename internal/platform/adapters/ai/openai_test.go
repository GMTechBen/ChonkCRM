package ai

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

func TestEnabledAndCanEmbed(t *testing.T) {
	off := New(Config{})
	if off.Enabled() {
		t.Error("empty base URL should be disabled")
	}
	if off.CanEmbed() {
		t.Error("empty embed base URL should not embed")
	}
	chatOnly := New(Config{BaseURL: "https://app.gmtech.com/v1", APIKey: "k"})
	if !chatOnly.Enabled() {
		t.Error("chat should be enabled")
	}
	if chatOnly.CanEmbed() {
		t.Error("chat-only must not report CanEmbed")
	}
	full := New(Config{BaseURL: "https://x/v1", EmbedBaseURL: "https://y/v1"})
	if !full.CanEmbed() {
		t.Error("embed endpoint should enable CanEmbed")
	}
}

func TestConfigDefaultsAndFallbacks(t *testing.T) {
	c := New(Config{
		BaseURL: "https://x/v1/", APIKey: "chatkey", AuthScheme: "Api-Key",
		EmbedBaseURL: "https://y/v1",
	})
	if c.cfg.AuthScheme != "Api-Key" {
		t.Errorf("scheme = %q", c.cfg.AuthScheme)
	}
	// Embed auth scheme + key default to the chat endpoint's when unset.
	if c.cfg.EmbedAuthScheme != "Api-Key" {
		t.Errorf("embed scheme fallback = %q, want Api-Key", c.cfg.EmbedAuthScheme)
	}
	if c.cfg.EmbedAPIKey != "chatkey" {
		t.Errorf("embed key fallback = %q, want chatkey", c.cfg.EmbedAPIKey)
	}
	// Trailing slash is trimmed so path joins don't double up.
	if strings.HasSuffix(c.cfg.BaseURL, "/") {
		t.Errorf("base URL not trimmed: %q", c.cfg.BaseURL)
	}
	// Default scheme is Bearer.
	d := New(Config{BaseURL: "https://x/v1"})
	if d.cfg.AuthScheme != "Bearer" {
		t.Errorf("default scheme = %q, want Bearer", d.cfg.AuthScheme)
	}
}

func TestChatSendsApiKeySchemeAndParsesReply(t *testing.T) {
	var gotAuth, gotPath string
	var gotBody chatReq
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotPath = r.URL.Path
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &gotBody)
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"choices":[{"message":{"role":"assistant","content":"  PONG  "}}]}`)
	}))
	defer srv.Close()

	c := New(Config{BaseURL: srv.URL + "/v1", APIKey: "secret", AuthScheme: "Api-Key", ChatModel: "gpt-4o"})
	out, err := c.Chat(context.Background(), []ports.ChatMessage{{Role: "user", Content: "ping"}})
	if err != nil {
		t.Fatal(err)
	}
	if out != "PONG" {
		t.Errorf("reply = %q, want trimmed PONG", out)
	}
	if gotAuth != "Api-Key secret" {
		t.Errorf("auth header = %q, want 'Api-Key secret'", gotAuth)
	}
	if gotPath != "/v1/chat/completions" {
		t.Errorf("path = %q", gotPath)
	}
	if gotBody.Model != "gpt-4o" || len(gotBody.Messages) != 1 {
		t.Errorf("request body = %+v", gotBody)
	}
}

func TestChatSurfacesEndpointError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNotFound)
		io.WriteString(w, `{"error":{"message":"no such model"}}`)
	}))
	defer srv.Close()
	c := New(Config{BaseURL: srv.URL, APIKey: "k", ChatModel: "bad"})
	_, err := c.Chat(context.Background(), []ports.ChatMessage{{Role: "user", Content: "x"}})
	if err == nil || !strings.Contains(err.Error(), "no such model") {
		t.Errorf("expected surfaced endpoint error, got %v", err)
	}
}

func TestEmbedDisabledErrors(t *testing.T) {
	c := New(Config{BaseURL: "https://x/v1", APIKey: "k"}) // no embed endpoint
	_, err := c.Embed(context.Background(), []string{"hi"})
	if err == nil || !strings.Contains(err.Error(), "no embeddings endpoint") {
		t.Errorf("expected embeddings-disabled error, got %v", err)
	}
}

func TestEmbedRoundTrip(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req embedReq
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &req)
		// echo one vector per input
		out := embedResp{}
		for range req.Input {
			out.Data = append(out.Data, struct {
				Embedding []float32 `json:"embedding"`
			}{Embedding: []float32{0.1, 0.2}})
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(out)
	}))
	defer srv.Close()
	c := New(Config{BaseURL: "https://chat/v1", EmbedBaseURL: srv.URL + "/v1", EmbedModel: "e", APIKey: "k"})
	vecs, err := c.Embed(context.Background(), []string{"a", "b"})
	if err != nil {
		t.Fatal(err)
	}
	if len(vecs) != 2 || len(vecs[0]) != 2 {
		t.Fatalf("vecs = %v", vecs)
	}
}
