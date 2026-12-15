package auth

import (
	"testing"
	"time"
)

func TestPasswordHashAndCheck(t *testing.T) {
	hash, err := HashPassword("test-password-123")
	if err != nil {
		t.Fatal(err)
	}
	if hash == "test-password-123" {
		t.Fatal("password stored in plaintext")
	}
	if !CheckPassword(hash, "test-password-123") {
		t.Error("correct password should verify")
	}
	if CheckPassword(hash, "wrong") {
		t.Error("wrong password must not verify")
	}
	// Same plaintext hashed twice yields different hashes (salted).
	hash2, _ := HashPassword("test-password-123")
	if hash == hash2 {
		t.Error("hashes should be salted (differ per call)")
	}
}

func TestTokenIssueAndParse(t *testing.T) {
	iss := NewTokenIssuer("test-secret", time.Hour)
	tok, err := iss.Issue("user-1", "staff", "admin@chonk.local")
	if err != nil {
		t.Fatal(err)
	}
	claims, err := iss.Parse(tok)
	if err != nil {
		t.Fatal(err)
	}
	if claims.Subject != "user-1" || claims.Kind != "staff" || claims.Email != "admin@chonk.local" {
		t.Errorf("claims round-trip mismatch: %+v", claims)
	}
}

func TestTokenWrongSecretRejected(t *testing.T) {
	tok, _ := NewTokenIssuer("secret-a", time.Hour).Issue("u", "staff", "e")
	if _, err := NewTokenIssuer("secret-b", time.Hour).Parse(tok); err == nil {
		t.Error("token signed with a different secret must not validate")
	}
}

func TestTokenExpired(t *testing.T) {
	iss := NewTokenIssuer("s", -time.Minute) // already expired
	tok, _ := iss.Issue("u", "staff", "e")
	if _, err := iss.Parse(tok); err == nil {
		t.Error("expired token must not validate")
	}
}
