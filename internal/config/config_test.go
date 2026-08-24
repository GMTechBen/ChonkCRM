package config

import (
	"testing"
)

func TestLoadDefaults(t *testing.T) {
	// With a clean environment, Load applies local-first defaults so the stack
	// runs with zero configuration.
	for _, k := range []string{
		"AI_BASE_URL", "AI_AUTH_SCHEME", "AI_CHAT_MODEL", "AI_EMBED_BASE_URL",
		"PAY_ADAPTER", "MAIL_ADAPTER", "CORS_ORIGINS", "DATABASE_URL",
	} {
		t.Setenv(k, "")
	}
	c, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if c.PayAdapter != "manual" {
		t.Errorf("PayAdapter = %q, want manual", c.PayAdapter)
	}
	if c.AIAuthScheme != "Bearer" {
		t.Errorf("AIAuthScheme = %q, want Bearer", c.AIAuthScheme)
	}
	if c.AIBaseURL != "" {
		t.Errorf("AIBaseURL should default empty (AI off), got %q", c.AIBaseURL)
	}
	if c.AIChatModel == "" {
		t.Error("AIChatModel should have a default")
	}
	if len(c.CORSOrigins) == 0 {
		t.Error("CORSOrigins should have a default")
	}
}

func TestLoadAIOverride(t *testing.T) {
	t.Setenv("AI_BASE_URL", "https://app.gmtech.com/v1")
	t.Setenv("AI_AUTH_SCHEME", "Api-Key")
	t.Setenv("AI_CHAT_MODEL", "gpt-4o")
	c, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if c.AIBaseURL != "https://app.gmtech.com/v1" || c.AIAuthScheme != "Api-Key" || c.AIChatModel != "gpt-4o" {
		t.Errorf("AI override not applied: %+v", struct{ U, S, M string }{c.AIBaseURL, c.AIAuthScheme, c.AIChatModel})
	}
}

func TestSplitCSV(t *testing.T) {
	got := splitCSV("http://a.com, http://b.com ,,http://c.com")
	if len(got) != 3 {
		t.Fatalf("got %d parts: %v", len(got), got)
	}
	if got[1] != "http://b.com" {
		t.Errorf("whitespace not trimmed: %q", got[1])
	}
	if len(splitCSV("")) != 0 {
		t.Error("empty string should yield no parts")
	}
}
