//go:build smtp_live

package internal

import (
	"bufio"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// TestLiveGmailSMTPResetMail drives the real sendResetMail against Google's
// SMTP server using the same .env file compose.yml feeds the api service.
// Opt-in only (-tags=smtp_live): it opens a network connection and sends a
// real message to the configured account itself.
//
// Break caught: a regression in STARTTLS negotiation, app-password AUTH, or
// envelope/From handling that the scripted in-process SMTP fake cannot see.
func TestLiveGmailSMTPResetMail(t *testing.T) {
	vals := liveSMTPEnv(t)
	const code = "L1V3C0DE" // hand-picked marker; not produced by code under test

	s := &Server{cfg: Config{
		SMTPHost: vals["SMTP_HOST"],
		SMTPPort: vals["SMTP_PORT"],
		SMTPUser: vals["SMTP_USER"],
		SMTPPass: vals["SMTP_PASS"],
		SMTPFrom: vals["SMTP_FROM"],
		ResetTTL: 15 * time.Minute,
	}}

	// Gmail relays only from the authenticated account or a verified alias.
	require.Equal(t, "smtp.gmail.com", s.cfg.SMTPHost, "live test is scoped to Google SMTP")
	require.Equal(t, s.cfg.SMTPUser, s.cfg.SMTPFrom, "From must match the authenticated Gmail account")

	err := s.sendResetMail(s.cfg.SMTPUser, "Kidversa", code, time.Now())
	require.NoError(t, err, "Google SMTP must STARTTLS, accept the app password and queue the reset mail")
}

// liveSMTPEnv reads the repo-root .env (test-only; never shipped to prod).
func liveSMTPEnv(t *testing.T) map[string]string {
	t.Helper()
	_, thisFile, _, ok := runtime.Caller(0)
	require.True(t, ok, "cannot locate this test file")
	envPath := filepath.Join(filepath.Dir(thisFile), "..", "..", ".env")
	f, err := os.Open(envPath)
	require.NoError(t, err, "live SMTP test needs the repo-root .env at %s", envPath)
	defer f.Close()

	out := map[string]string{}
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if ok {
			out[strings.TrimSpace(k)] = strings.TrimSpace(v)
		}
	}
	require.NoError(t, sc.Err())
	return out
}
