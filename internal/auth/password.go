// Package auth implements authentication (password, JWT, TOTP MFA, Google
// OAuth) and resolves the authorization Principal (roles, permissions, chapter
// scopes) from the database. It is provider-neutral: it depends on a
// *pgxpool.Pool and config, not on any cloud SDK.
package auth

import "golang.org/x/crypto/bcrypt"

// HashPassword returns a bcrypt hash of the plaintext password.
func HashPassword(plain string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(plain), bcrypt.DefaultCost)
	return string(b), err
}

// CheckPassword reports whether plain matches the stored bcrypt hash.
func CheckPassword(hash, plain string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(plain)) == nil
}
