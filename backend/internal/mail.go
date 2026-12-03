package internal

import (
	"crypto/tls"
	"encoding/hex"
	"fmt"
	"html"
	"net"
	"net/smtp"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// resetMailSubject names the sender and the purpose up front so the message
// reads as a legitimate transactional notice rather than an unsolicited one.
const resetMailSubject = "Kode atur ulang kata sandi akun Kidversa"

// sendResetMail delivers the reset-code email over plain SMTP (01 §7,
// net/smtp with STARTTLS when the server offers it) as a
// multipart/alternative message: a quiet HTML layout plus an equivalent
// plain-text part. Any error is surfaced to handleForgot, which stamps
// mail_failed on the row — the forgot 200 with {sent:true} is never affected
// (06 §2 E22).
func (s *Server) sendResetMail(to, name, code string, at time.Time) error {
	if s.cfg.SMTPHost == "" {
		return fmt.Errorf("smtp not configured")
	}

	// A fresh random boundary guarantees it cannot occur inside a display name
	// or any other interpolated value.
	boundaryRaw, err := randBytes(12)
	if err != nil {
		return err
	}
	boundary := "kv-reset-" + hex.EncodeToString(boundaryRaw)

	msg := resetMailMessage(s.cfg.SMTPFrom, resetMail{
		To:          to,
		Name:        name,
		Code:        code,
		TTLMinutes:  int(s.cfg.ResetTTL.Minutes()),
		RequestedAt: at,
		Origin:      mailOrigin(s.cfg.PublicWebURL),
	}, boundary)

	addr := net.JoinHostPort(s.cfg.SMTPHost, s.cfg.SMTPPort)
	dialer := net.Dialer{Timeout: 10 * time.Second}
	conn, err := dialer.Dial("tcp", addr)
	if err != nil {
		return err
	}
	client, err := smtp.NewClient(conn, s.cfg.SMTPHost)
	if err != nil {
		conn.Close()
		return err
	}
	defer client.Close()

	if ok, _ := client.Extension("STARTTLS"); ok {
		if err := client.StartTLS(&tls.Config{ServerName: s.cfg.SMTPHost}); err != nil {
			return err
		}
	}
	if s.cfg.SMTPUser != "" {
		auth := smtp.PlainAuth("", s.cfg.SMTPUser, s.cfg.SMTPPass, s.cfg.SMTPHost)
		if err := client.Auth(auth); err != nil {
			return err
		}
	}
	if err := client.Mail(s.cfg.SMTPFrom); err != nil {
		return err
	}
	if err := client.Rcpt(to); err != nil {
		return err
	}
	w, err := client.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write([]byte(msg)); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return client.Quit()
}

// ---------------------------------------------------------------------------
// Redesigned reset mail (2026-12-02): multipart/alternative with a quiet,
// editorial HTML layout and an equivalent plain-text alternative.
// ---------------------------------------------------------------------------

// mailDefaultOrigin is the canonical origin shown when PUBLIC_WEB_BASE_URL is
// unavailable (e.g. the opt-in live SMTP test builds a minimal Config).
const mailDefaultOrigin = "kidversa.id"

// resetMail is the complete, immutable input for one password-reset email.
// Keeping the data in one value makes the two alternative bodies impossible to
// drift apart: both are rendered from the same fields.
type resetMail struct {
	To          string
	Name        string
	Code        string
	TTLMinutes  int
	RequestedAt time.Time
	Origin      string
}

// mailName collapses whitespace so a stored name can never inject a line into
// either body, and falls back to a neutral form for an empty name.
func mailName(name string) string {
	name = strings.Join(strings.Fields(name), " ")
	if name == "" {
		return "Pengguna"
	}
	return name
}

// mailWhen renders an unambiguous timestamp. UTC is explicit so the recipient
// can compare it with the reset token without guessing a timezone.
func mailWhen(t time.Time) string {
	return t.UTC().Format("2006-01-02 15:04") + " UTC"
}

// mailOrigin reduces PUBLIC_WEB_BASE_URL to its host — the anti-phishing cue
// should name the site, not carry a scheme, path or query string.
func mailOrigin(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return mailDefaultOrigin
	}
	return u.Host
}

// resetMailBodyText is the plain-text alternative. It carries exactly the same
// information as the HTML part, including the code, for clients that strip
// HTML and for screen readers.
func resetMailBodyText(m resetMail) string {
	return fmt.Sprintf(
		"Yth. %s,\n\n"+
			"Kami menerima permintaan untuk mengatur ulang kata sandi akun Kidversa\n"+
			"yang terhubung dengan alamat email ini.\n\n"+
			"Permintaan dibuat pada %s melalui %s.\n\n"+
			"Kode verifikasi Anda:\n\n"+
			"%s\n\n"+
			"Masukkan kode ini pada halaman atur ulang kata sandi. Kode berlaku\n"+
			"selama %d menit dan hanya dapat digunakan satu kali.\n\n"+
			"Keamanan: jangan bagikan kode ini kepada siapa pun. Tim Kidversa tidak\n"+
			"akan pernah memintanya, termasuk melalui telepon atau pesan. Jika Anda\n"+
			"tidak mengajukan permintaan ini, abaikan email ini; kata sandi Anda\n"+
			"tidak akan berubah.\n\n"+
			"Email ini dikirim secara otomatis. Mohon tidak membalas. Butuh bantuan?\n"+
			"Kunjungi %s dan hubungi administrator sekolah Anda.\n\n"+
			"Salam,\n"+
			"Tim Kidversa\n",
		mailName(m.Name), mailWhen(m.RequestedAt), m.Origin,
		strings.TrimSpace(m.Code), m.TTLMinutes, m.Origin)
}

// resetMailHTMLTemplate follows the product's binding design language (white
// canvas, hairline borders, no gradients or heavy shadows, sentence case) and
// email-client constraints: tables for layout, inline styles only, no images,
// no external fonts, no JavaScript. {{Var}} placeholders match the project's
// template convention used for AI prompts.
const resetMailHTMLTemplate = `<!doctype html>
<html lang="id">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Kode atur ulang kata sandi akun Kidversa</title></head>
<body style="margin:0;padding:0;background:#f5f5f2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f5f5f2;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e8e8e4;">
<tr><td style="height:3px;line-height:3px;font-size:0;background:#e22f80;">&nbsp;</td></tr>
<tr><td style="padding:26px 32px 0;">
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:17px;font-weight:700;letter-spacing:.3px;color:#20201e;">kidversa</div>
<h1 style="margin:20px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.3;font-weight:400;color:#20201e;">Atur ulang kata sandi</h1>
</td></tr>
<tr><td style="padding:16px 32px 0;">
<p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#20201e;">Yth. {{Name}},</p>
<p style="margin:14px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#20201e;">Kami menerima permintaan untuk mengatur ulang kata sandi akun Kidversa yang terhubung dengan alamat email ini.</p>
<p style="margin:10px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#73746f;">Permintaan dibuat pada {{When}} melalui {{Origin}}.</p>
</td></tr>
<tr><td style="padding:22px 32px 0;">
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;color:#20201e;">Kode verifikasi Anda</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;border:1px solid #dcdcd6;background:#f7f7f4;">
<tr><td style="padding:16px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:24px;line-height:1.2;letter-spacing:4px;color:#20201e;">{{Code}}</td></tr>
</table>
<p style="margin:12px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#73746f;">Masukkan kode ini pada halaman atur ulang kata sandi. Berlaku selama {{TTL}} menit dan hanya dapat digunakan satu kali.</p>
</td></tr>
<tr><td style="padding:22px 32px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-left:2px solid #dcdcd6;background:#f7f7f4;">
<tr><td style="padding:12px 16px;">
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;color:#20201e;">Keamanan</div>
<p style="margin:6px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#73746f;">Jangan bagikan kode ini kepada siapa pun. Tim Kidversa tidak akan pernah memintanya, termasuk melalui telepon atau pesan.</p>
<p style="margin:8px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#73746f;">Jika Anda tidak mengajukan permintaan ini, abaikan email ini; kata sandi Anda tidak akan berubah.</p>
</td></tr></table>
</td></tr>
<tr><td style="padding:26px 32px 32px;">
<div style="border-top:1px solid #e8e8e4;padding-top:18px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<p style="margin:0;font-size:13px;line-height:1.6;color:#73746f;">Email ini dikirim secara otomatis. Mohon tidak membalas.</p>
<p style="margin:8px 0 0;font-size:13px;line-height:1.6;color:#73746f;">Butuh bantuan? Kunjungi {{Origin}} dan hubungi administrator sekolah Anda.</p>
<p style="margin:16px 0 0;font-size:14px;line-height:1.6;color:#20201e;">Salam,<br>Tim Kidversa</p>
</div>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`

// resetMailBodyHTML renders the HTML alternative. Every interpolated value is
// escaped, so a stored display name can never inject markup into the message.
func resetMailBodyHTML(m resetMail) string {
	body := resetMailHTMLTemplate
	vars := map[string]string{
		"{{Name}}":   html.EscapeString(mailName(m.Name)),
		"{{When}}":   html.EscapeString(mailWhen(m.RequestedAt)),
		"{{Origin}}": html.EscapeString(m.Origin),
		"{{Code}}":   html.EscapeString(strings.TrimSpace(m.Code)),
		"{{TTL}}":    strconv.Itoa(m.TTLMinutes),
	}
	for placeholder, value := range vars {
		body = strings.ReplaceAll(body, placeholder, value)
	}
	return body
}

// resetMailMessage assembles the RFC-2046 multipart/alternative message. The
// caller supplies the boundary so the pure function stays deterministic and
// directly testable. Lines use LF; net/smtp's dot writer relays them as CRLF.
func resetMailMessage(from string, m resetMail, boundary string) string {
	return fmt.Sprintf(
		"From: %s\nTo: %s\nSubject: %s\n"+
			"MIME-Version: 1.0\n"+
			"Content-Type: multipart/alternative; boundary=\"%s\"\n"+
			"\n"+
			"--%s\n"+
			"Content-Type: text/plain; charset=UTF-8\n"+
			"Content-Transfer-Encoding: 8bit\n"+
			"\n%s\n"+
			"--%s\n"+
			"Content-Type: text/html; charset=UTF-8\n"+
			"Content-Transfer-Encoding: 8bit\n"+
			"\n%s\n"+
			"--%s--\n",
		from, m.To, resetMailSubject, boundary,
		boundary, resetMailBodyText(m),
		boundary, resetMailBodyHTML(m),
		boundary)
}
