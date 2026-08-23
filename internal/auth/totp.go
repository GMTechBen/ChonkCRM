package auth

import (
	"github.com/pquerna/otp/totp"
)

// GenerateTOTP creates a new TOTP secret + provisioning URL for enrollment.
func GenerateTOTP(issuer, account string) (secret, url string, err error) {
	key, err := totp.Generate(totp.GenerateOpts{Issuer: issuer, AccountName: account})
	if err != nil {
		return "", "", err
	}
	return key.Secret(), key.URL(), nil
}

// ValidateTOTP checks a 6-digit code against the secret.
func ValidateTOTP(secret, code string) bool {
	return totp.Validate(code, secret)
}
