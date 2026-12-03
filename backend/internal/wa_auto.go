package internal

import (
	"context"
	"log/slog"
	"time"
)

const (
	// waAutoTick is how often the backend checks whether a linked session
	// needs to be resumed. It is deliberately slower than the 5 s badge
	// watcher (wa.go) — reconnection is a rare, startup-shaped event.
	waAutoTick = 15 * time.Second
	// waAutoRetryBase/Max bound the delay after a rejected /start so a
	// persistently failing session is retried without hammering OpenWA.
	waAutoRetryBase = 15 * time.Second
	waAutoRetryMax  = 5 * time.Minute
	waAutoMaxFails  = 5
)

// waAutoDue reports whether enough time has elapsed since the last failed
// auto-start. A success or an ineligible observation clears the backoff, so a
// session that becomes linkable later is attempted promptly.
func (s *Server) waAutoDue() bool {
	s.waAutoMu.Lock()
	defer s.waAutoMu.Unlock()
	if s.waAutoLastAt.IsZero() {
		return true
	}
	// A non-zero lastAt always implies at least one failure, so the first
	// retry waits one base interval, then doubles: 15s, 30s, 60s, ...
	delay := waAutoRetryBase << min(max(s.waAutoFails-1, 0), waAutoMaxFails)
	if delay > waAutoRetryMax {
		delay = waAutoRetryMax
	}
	return s.now().Sub(s.waAutoLastAt) >= delay
}

func (s *Server) waAutoFailed() {
	s.waAutoMu.Lock()
	defer s.waAutoMu.Unlock()
	s.waAutoLastAt = s.now()
	if s.waAutoFails < waAutoMaxFails {
		s.waAutoFails++
	}
}

func (s *Server) waAutoClear() {
	s.waAutoMu.Lock()
	defer s.waAutoMu.Unlock()
	s.waAutoLastAt = time.Time{}
	s.waAutoFails = 0
}

// waBooting reports that a session has left the stopped state after a start:
// the engine is running (or already linked) even if the client call failed.
func waBooting(status string) bool {
	switch status {
	case "initializing", "qr_ready", "authenticating", "ready":
		return true
	}
	return false
}

// waAutoConnect resumes an OpenWA session that lost its engine when the wa
// container was restarted, deleted or redeployed, without requiring anyone to
// open the dashboard's connect modal.
//
// A start is attempted ONLY when OpenWA still holds a linked WhatsApp number.
// OpenWA persists `phone` alongside the saved credentials and clears it on
// logout, so a non-empty phone means /start will resume the SAME number; a
// fresh, never-paired session (created, empty phone) is left alone because
// starting it would only generate an unsolicited QR. Pairing in progress and
// action_required are left to the operator, matching waStartable's rules.
//
// Failures are slog-only and bounded: boot never depends on OpenWA (02 §2c),
// and a rejected start backs off instead of retrying every tick. Raw Go
// transport errors are never copied into an API payload or logged here (they
// can name the internal OpenWA URL).
func (s *Server) waAutoConnect() {
	if !s.waAutoDue() {
		return
	}
	// Budget covers session resolution/state plus the slower engine-boot
	// /start call; a short outer deadline would turn a successful start into
	// a false "could not resume" warning.
	ctx, cancel := context.WithTimeout(context.Background(), waStartTimeout+3*waCallTimeout)
	defer cancel()
	id, sess, err := s.waLoadSession(ctx)
	if err != nil {
		// Unreachable gateway or missing session: there is no valid session to
		// resume. Do not consume the retry budget; the next tick retries as
		// soon as OpenWA is reachable again.
		return
	}
	if sess.Phone == "" || !waStartable(sess.Status, false) {
		s.waAutoClear()
		return
	}
	if err := s.waStart(ctx, id); err != nil {
		// OpenWA may boot the engine but answer after our client budget (or
		// reject a duplicate start while already booting). The session state
		// is the source of truth — just as in handleWaSessionLogout — so a
		// resumed session is a success, not a backoff-worthy failure.
		if next, rerr := s.waSessionState(ctx, id); rerr == nil && waBooting(next.Status) {
			s.waAutoClear()
			slog.Info("wa auto-connect: resumed linked session",
				"session", next.Name, "status", next.Status)
			return
		}
		s.waAutoFailed()
		slog.Warn("wa auto-connect: could not resume linked session",
			"session", sess.Name, "status", sess.Status)
		return
	}
	s.waAutoClear()
	slog.Info("wa auto-connect: resumed linked session",
		"session", sess.Name, "status", sess.Status)
}

// startWaAutoConnect tries once at boot and then every waAutoTick. The
// immediate attempt covers an api restart with an already-running wa; later
// ticks cover a wa container that comes up (or comes back) after the api.
func (s *Server) startWaAutoConnect() {
	go func() {
		s.waAutoConnect()
		t := time.NewTicker(waAutoTick)
		defer t.Stop()
		for {
			select {
			case <-t.C:
				s.waAutoConnect()
			case <-s.stop:
				return
			}
		}
	}()
}
