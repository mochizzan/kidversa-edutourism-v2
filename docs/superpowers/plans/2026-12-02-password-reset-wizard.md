# Password-reset wizard (email → code → new password) — 2026-12-02

## Investigation findings (root cause)

- **SMTP delivery is NOT broken.** `go test -tags=smtp_live -run TestLiveGmailSMTPResetMail`
  passes against the real Gmail account; a live `POST /api/auth/forgot` returned
  `{sent:true}` in ~3.3 s and the created `reset_tokens` row has `mail_failed = 0`.
- The perceived failure is the **UX/contract gap**: `ForgotPage` ends with the
  confusing neutral copy plus a link to a separate `/reset` page, `ResetPage`
  asks for the email again, and there is **no server endpoint that validates
  email + code before the password step**. A user cannot complete the flow in
  one place, and the only "verify" happens together with the password change.
- (Diagnostic artifact, resolved: PowerShell stripped `"` from `curl --data`,
  producing a 38-byte malformed body and `VALIDATION`. Not an application bug.)

## Design

1. Keep `/api/auth/forgot {email}` → `{sent:true}` (no enumeration, no change).
2. Add `POST /api/auth/reset/verify {email, code}` → `{verified:true}`.
   It uses the exact same candidate lookup, constant-time hash compare and
   expired/used/revoked checks as the final reset, but does not consume the code.
3. Keep `POST /api/auth/reset {email, code, new_password}` unchanged (backward
   compatible); refactor both handlers onto one shared candidate helper.
4. Replace the two-page flow with one wizard rendered at `/forgot` and `/reset`:
   - Step 1 email → send code → step 2 opens immediately on the same page;
   - Step 2 code → verify (server) → step 3;
   - Step 3 new password + confirm → reset → done.
   Email is carried in component state, never re-entered. Back/resend/reset
   links let a user recover without the confusing "ask the administrator" copy.

## Atomic tasks

- [x] T1 — Backend: extract shared `findResetCandidate` helper from `handleReset`.
- [x] T2 — Backend: add `handleResetVerify`, mount `/api/auth/reset/verify` with
  the IP+email limiter; return `{verified:true}`; no code consumption.
- [x] T3 — Backend tests: verify success, wrong/expired/used/revoked codes,
  validation, limiter presence; run `go test ./internal/...`.
- [x] T4 — i18n: add `auth:wizard.*` copy (id + en); retire the confusing
  `forgot.success` / `forgot.goToReset` copy and the "re-enter email" label.
- [x] T5 — Frontend: add `PasswordResetWizard` component with 3 steps, inline
  errors, back/resend, loading and done states, keyboard-accessible forms.
- [x] T6 — Routes: render the wizard at `/forgot` and `/reset` (alias for old
  links); remove the old `ForgotPage`/`ResetPage` implementations.
- [x] T7 — Frontend tests: full wizard happy path + validation/error/expired/
  used/resend/back branches; update or replace old page tests.
- [x] T8 — Verification: `go test ./internal/...`, `npx vitest run`,
  `npm run build`, `npm run lint`; live smoke test of `/api/auth/reset/verify`.
- [x] T9 — Docs: note the new verify endpoint in `docs/spec/03-FEATURES.md`
  and `04-FLOWS.md` (FL-03) without changing existing wire shapes.
