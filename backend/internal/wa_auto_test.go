package internal

import (
	"context"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// waAutoStub wires an OpenWA stand-in whose session state is fixed and whose
// /start calls are counted. startCode lets a test simulate a rejected start.
func waAutoStub(t *testing.T, s *Server, status, phone string, startCode int) *atomic.Int32 {
	t.Helper()
	starts := new(atomic.Int32)
	waOpenWAStub(t, s, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-API-Key") != "k" {
			t.Errorf("X-API-Key = %q, want k", r.Header.Get("X-API-Key"))
		}
		switch r.URL.Path {
		case "/api/sessions":
			io.WriteString(w, `[{"id":"uuid-1","name":"kidversa-test"}]`)
		case "/api/sessions/uuid-1":
			io.WriteString(w, `{"id":"uuid-1","name":"kidversa-test","status":"`+status+`","phone":"`+phone+`"}`)
		case "/api/sessions/uuid-1/start":
			starts.Add(1)
			w.WriteHeader(startCode)
		default:
			t.Errorf("unexpected path %q", r.URL.Path)
			http.NotFound(w, r)
		}
	})
	return starts
}

// /start boots the OpenWA engine and really takes >5 s (measured 5.4 s on a
// live gateway). The dedicated budget must let a slow-but-successful start
// report success instead of a client-side timeout.
func TestWaStartSlowEngineBoot(t *testing.T) {
	s, _ := newTestServer(t)
	waOpenWAStub(t, s, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/sessions/uuid-1/start" {
			http.NotFound(w, r)
			return
		}
		time.Sleep(waCallTimeout + 500*time.Millisecond)
		w.WriteHeader(http.StatusCreated)
	})

	require.NoError(t, s.waStart(context.Background(), "uuid-1"))
}

// A gateway restart leaves the linked phone in OpenWA's persisted record but
// stops the engine (status=disconnected, phone retained). That is exactly the
// case the backend must resume on its own.
func TestWaAutoConnectResumesLinkedDisconnectedSession(t *testing.T) {
	s, _ := newTestServer(t)
	starts := waAutoStub(t, s, "disconnected", "62881010004328", http.StatusOK)

	s.waAutoConnect()

	require.Equal(t, int32(1), starts.Load(), "a linked, stopped session must be started automatically")
}

// A fresh session that was never paired has no phone. Starting it would only
// boot an engine and generate a QR nobody asked for — the auto path must not.
func TestWaAutoConnectSkipsUnpairedSession(t *testing.T) {
	s, _ := newTestServer(t)
	starts := waAutoStub(t, s, "created", "", http.StatusOK)

	s.waAutoConnect()

	require.Equal(t, int32(0), starts.Load(), "a session with no linked phone must never be auto-started")
}

func TestWaAutoConnectSkipsReadySession(t *testing.T) {
	s, _ := newTestServer(t)
	starts := waAutoStub(t, s, "ready", "62881010004328", http.StatusOK)

	s.waAutoConnect()

	require.Equal(t, int32(0), starts.Load(), "a ready session must not be started again")
}

func TestWaAutoConnectSkipsInProgressAndActionRequired(t *testing.T) {
	for _, status := range []string{"initializing", "qr_ready", "authenticating", "action_required"} {
		t.Run(status, func(t *testing.T) {
			s, _ := newTestServer(t)
			starts := waAutoStub(t, s, status, "62881010004328", http.StatusOK)

			s.waAutoConnect()

			require.Equal(t, int32(0), starts.Load(), "status %q must be left to the operator", status)
		})
	}
}

func TestWaAutoConnectSkipsUnreachableAndMissingSession(t *testing.T) {
	t.Run("unreachable", func(t *testing.T) {
		s, _ := newTestServer(t)
		waAutoStub(t, s, "disconnected", "62881010004328", http.StatusOK)
		s.cfg.OpenwaBaseURL = "http://127.0.0.1:1"

		s.waAutoConnect()
		// No way to count a /start on a dead URL; reaching here without a hang
		// is the assertion. The next tick retries because no backoff is set.
		require.True(t, s.waAutoDue(), "an unreachable gateway must not consume the retry budget")
	})

	t.Run("missing", func(t *testing.T) {
		s, _ := newTestServer(t)
		var starts atomic.Int32
		waOpenWAStub(t, s, func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/api/sessions":
				io.WriteString(w, `[]`)
			case "/api/sessions/kidversa-test":
				w.WriteHeader(http.StatusNotFound)
			case "/api/sessions/kidversa-test/start":
				starts.Add(1)
				w.WriteHeader(http.StatusOK)
			default:
				http.NotFound(w, r)
			}
		})

		s.waAutoConnect()

		require.Equal(t, int32(0), starts.Load(), "a missing session is not a valid session to resume")
	})
}

// A rejected start must not be retried on every tick; the backoff keeps a
// failing /start from hammering OpenWA, and a later tick tries again.
func TestWaAutoConnectBacksOffAfterFailedStart(t *testing.T) {
	s, _ := newTestServer(t)
	starts := waAutoStub(t, s, "disconnected", "62881010004328", http.StatusInternalServerError)
	clock := time.Date(2026, 11, 26, 10, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return clock }

	s.waAutoConnect()
	require.Equal(t, int32(1), starts.Load())

	s.waAutoConnect()
	require.Equal(t, int32(1), starts.Load(), "an immediate retry must be throttled")

	clock = clock.Add(waAutoRetryBase)
	s.waAutoConnect()
	require.Equal(t, int32(2), starts.Load(), "a retry after the backoff window must run")
}

// Boot does not depend on OpenWA, but the auto-connect loop must try once
// immediately (no 15 s wait) and must be reaped by Stop.
func TestStartWaAutoConnectAttemptsImmediatelyAndStops(t *testing.T) {
	s, _ := newTestServer(t)
	starts := waAutoStub(t, s, "disconnected", "62881010004328", http.StatusOK)
	t.Cleanup(s.Stop)

	s.startWaAutoConnect()

	require.Eventually(t, func() bool { return starts.Load() == 1 }, 2*time.Second, 10*time.Millisecond,
		"the first auto-connect attempt must run at boot")

	s.Stop()
	require.Eventually(t, func() bool {
		return !strings.Contains(inxAllStacks(), "startWaAutoConnect")
	}, 5*time.Second, 25*time.Millisecond, "the auto-connect goroutine must exit after Stop")
}

// End-to-end of the reported failure: a gateway restart leaves the linked
// session stopped, the backend resumes it on its own, and the existing badge
// watcher publishes connected=true — no connect modal, no operator action.
func TestWaAutoConnectThenWatcherPublishesReady(t *testing.T) {
	s, _ := newTestServer(t)
	var status atomic.Value
	status.Store("disconnected")
	var starts atomic.Int32
	waOpenWAStub(t, s, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/sessions":
			io.WriteString(w, `[{"id":"uuid-1","name":"kidversa-test"}]`)
		case "/api/sessions/uuid-1":
			io.WriteString(w, `{"id":"uuid-1","status":"`+status.Load().(string)+`","phone":"62881010004328"}`)
		case "/api/sessions/uuid-1/start":
			starts.Add(1)
			status.Store("initializing") // OpenWA boots the engine, then goes ready
			w.WriteHeader(http.StatusOK)
		default:
			http.NotFound(w, r)
		}
	})
	spy := frameSpy(s, 1)
	defer s.unsubscribe(spy)
	t.Cleanup(s.Stop)

	// Boot: the backend resumes the linked session by itself. OpenWA boots the
	// engine (initializing) before the linked number is actually ready.
	s.waAutoConnect()
	require.Equal(t, int32(1), starts.Load())

	// The badge watcher records the still-down baseline on its first tick.
	s.startWaWatcher()
	// Simulate the engine coming up a few seconds later (real WA takes ~40 s),
	// so the watcher's next tick sees a genuine down→up transition.
	ready := time.AfterFunc(6*time.Second, func() { status.Store("ready") })
	t.Cleanup(func() { ready.Stop() })

	f := inxWaitFrame(t, spy, 15*time.Second)
	require.Equal(t, "wa.changed", f.Entity)
	require.NotNil(t, f.Connected)
	require.True(t, *f.Connected, "the badge must go connected without any modal interaction")
}

// If OpenWA boots the engine but its /start answer arrives too late (or is
// rejected while already starting), the session state is the source of truth:
// an initializing session means the resume worked and must not be backed off.
func TestWaAutoConnectTrustsSessionStateAfterStartError(t *testing.T) {
	s, _ := newTestServer(t)
	var status atomic.Value
	status.Store("disconnected")
	starts := new(atomic.Int32)
	waOpenWAStub(t, s, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/sessions":
			io.WriteString(w, `[{"id":"uuid-1","name":"kidversa-test"}]`)
		case "/api/sessions/uuid-1":
			io.WriteString(w, `{"id":"uuid-1","status":"`+status.Load().(string)+`","phone":"62881010004328"}`)
		case "/api/sessions/uuid-1/start":
			starts.Add(1)
			status.Store("initializing") // OpenWA starts the engine anyway
			w.WriteHeader(http.StatusInternalServerError)
		default:
			http.NotFound(w, r)
		}
	})

	s.waAutoConnect()

	require.Equal(t, int32(1), starts.Load())
	require.True(t, s.waAutoDue(), "a resumed session must not consume the retry budget")
}

// The session-resolution cache is shared with the watcher and send paths;
// auto-connect must not disturb it.
func TestWaAutoConnectUsesResolvedSessionID(t *testing.T) {
	s, _ := newTestServer(t)
	starts := waAutoStub(t, s, "disconnected", "62881010004328", http.StatusOK)

	s.waAutoConnect()

	id, err := s.waResolveSession(context.Background())
	require.NoError(t, err)
	require.Equal(t, "uuid-1", id)
	require.Equal(t, int32(1), starts.Load())
}
