package internal

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/go-sql-driver/mysql"
	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"
)

// narrative_stream_test.go — end-to-end coverage of POST P/narrative/stream
// over the FULL route table: real Fiber SSE transport, sqlmock DB and a stub
// Gemini SSE server. It proves delta/done/event codes, the automatic save and
// the enriched prompt context without any network egress.

const narrativeStreamPath = "/api/sessions/2/topics/5/children/30/narrative/stream"

type narrativeSSEEvent struct {
	Name string
	Data string
}

// narrativeParseSSE splits on the mandatory blank line after every event.
// A malformed frame (missing blank line) collapses into the next event and
// fails the strict name assertions below.
func narrativeParseSSE(t *testing.T, body string) []narrativeSSEEvent {
	t.Helper()
	var out []narrativeSSEEvent
	for _, block := range strings.Split(body, "\n\n") {
		block = strings.TrimSpace(block)
		if block == "" {
			continue
		}
		var ev narrativeSSEEvent
		for _, line := range strings.Split(block, "\n") {
			switch {
			case strings.HasPrefix(line, "event: "):
				ev.Name = strings.TrimPrefix(line, "event: ")
			case strings.HasPrefix(line, "data: "):
				ev.Data = strings.TrimPrefix(line, "data: ")
			}
		}
		require.NotEmpty(t, ev.Name, "every SSE frame needs an event name: %q", block)
		require.True(t, ev.Data != "", "every SSE frame needs data: %q", block)
		out = append(out, ev)
	}
	require.NotEmpty(t, out, "stream must contain at least one event")
	return out
}

// narrativeStreamRequest runs a POST through the production route table and
// returns the fully streamed body (app.Test waits for the stream writer).
func narrativeStreamRequest(t *testing.T, app *fiber.App, h map[string]string) string {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, narrativeStreamPath, strings.NewReader("{}"))
	for k, v := range h {
		req.Header.Set(k, v)
	}
	res, err := app.Test(req, fiber.TestConfig{Timeout: 30 * time.Second, FailOnTimeout: true})
	require.NoError(t, err)
	defer res.Body.Close()
	require.Equal(t, http.StatusOK, res.StatusCode)
	require.Equal(t, fiber.MIMETextEventStream, res.Header.Get(fiber.HeaderContentType))
	require.Equal(t, "no", res.Header.Get("X-Accel-Buffering"), "nginx must not buffer the deltas")
	body, err := io.ReadAll(res.Body)
	require.NoError(t, err)
	return string(body)
}

// narrativeGeminiStub answers every outbound call with the supplied SSE body
// and records the outgoing request (URL, headers, rendered prompt).
type narrativeGeminiCapture struct {
	URL     string
	APIKey  []string
	Payload string
}

func narrativeGeminiStub(s *Server, sseBody string, status int, cap *narrativeGeminiCapture) {
	s.http = &http.Client{Transport: blockedTransport(func(r *http.Request) (*http.Response, error) {
		// Only record the generation POST: model discovery is a GET with a
		// nil body, and must stay invisible to the capture assertions.
		if cap != nil && r.Method == http.MethodPost && r.Body != nil {
			cap.URL = r.URL.String()
			cap.APIKey = r.Header.Values("x-goog-api-key")
			b, _ := io.ReadAll(r.Body)
			cap.Payload = string(b)
		}
		return &http.Response{StatusCode: status, Header: make(http.Header),
			Body: io.NopCloser(strings.NewReader(sseBody))}, nil
	})}
}

// narrativeExpectGates wires auth + idempotency claim + the shared gate chain
// up to (but excluding) the AI call.
func narrativeExpectGates(mock sqlmock.Sqlmock, key string) {
	rpxExpectAuthAdmin(mock)
	rpxExpectIdemClaim(mock)
	mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM session_members WHERE session_id = ? AND child_id = ?)")).
		WithArgs(int64(2), int64(30)).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(1))
	mock.ExpectQuery(q("SELECT 1 FROM session_topics WHERE id = ? AND session_id = ?")).
		WithArgs(int64(5), int64(2), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"probe"}).AddRow(1))
	mock.ExpectQuery(q("SELECT name, age, is_active FROM children WHERE id = ? AND school_id = ?")).
		WithArgs(int64(30), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"name", "age", "is_active"}).AddRow("Ayu", 8, true))
	mock.ExpectQuery(q("FROM sessions s JOIN session_topics st ON st.id = ? AND st.session_id = s.id")).
		WithArgs(int64(5), int64(2), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"name", "date", "topic_name_snap"}).
			AddRow("Sesi A", fixedTS, "Topik A"))
	mock.ExpectQuery(q("FROM sessions WHERE id = ? AND school_id = ?")).
		WithArgs(int64(2), int64(1)).WillReturnRows(statusRows("OPENED"))
	mock.ExpectQuery(q("FROM assessments a")).
		WithArgs(int64(2), int64(30), int64(5), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"activity_name_snap", "stars", "note"}).
			AddRow("Menggambar Peta", 3, "Catatan bagus"))
}

// TestNarrativeStreamDeltaDoneAndSaved: two Gemini text chunks (with a
// thoughtSignature-only part and a final line WITHOUT trailing newline) stream
// as delta events, the row is committed and read back before done, and the
// rendered prompt contains the labeled assessment fields.
func TestNarrativeStreamDeltaDoneAndSaved(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	h := hAdmin(t, s)
	const key = "narr-stream-ok"
	h["X-Idempotency-Key"] = key
	sub := covSubscribe(t, s, ScopeSnapshot{Role: "ADMIN", SchoolID: 1})

	// The last data line deliberately has no trailing newline.
	sseBody := ": keepalive\n\n" +
		"event: message\ndata: {\"candidates\":[{\"content\":{\"parts\":[{\"thoughtSignature\":\"sig\"}]}}]}\n\n" +
		"data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Ayu \"}]}}]}\n\n" +
		"data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"senang belajar.\"}]}}],\"finishReason\":\"STOP\"}"
	var cap narrativeGeminiCapture
	narrativeGeminiStub(s, sseBody, http.StatusOK, &cap)

	narrativeExpectGates(mock, key)
	mock.ExpectBegin()
	caxExpectStatusLockTx(mock, "OPENED")
	mock.ExpectExec(q("INSERT INTO narratives")).
		WithArgs(int64(2), int64(5), int64(30), int64(1), "Ayu senang belajar.", "", int64(2)).
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectCommit()
	mock.ExpectQuery(q("SELECT text, model, generated_at FROM narratives")).
		WithArgs(int64(2), int64(5), int64(30)).
		WillReturnRows(sqlmock.NewRows([]string{"text", "model", "generated_at"}).
			AddRow("Ayu senang belajar.", "gemini-stub", fixedTS))
	rpxExpectIdemRecord(mock, "POST "+narrativeStreamPath, key)

	events := narrativeParseSSE(t, narrativeStreamRequest(t, app, h))
	require.Len(t, events, 3, "exactly two deltas and one terminal done")
	require.Equal(t, "delta", events[0].Name)
	require.JSONEq(t, `{"text":"Ayu "}`, events[0].Data)
	require.Equal(t, "delta", events[1].Name)
	require.JSONEq(t, `{"text":"senang belajar."}`, events[1].Data)
	require.Equal(t, "done", events[2].Name, "done must be terminal")

	var done struct {
		Narrative narrativeJSON `json:"narrative"`
	}
	require.NoError(t, json.Unmarshal([]byte(events[2].Data), &done))
	require.Equal(t, "Ayu senang belajar.", done.Narrative.Text)
	require.NotNil(t, done.Narrative.Model)
	require.Equal(t, "gemini-stub", *done.Narrative.Model)
	require.NotNil(t, done.Narrative.GeneratedAt)
	require.Equal(t, fmtTS(fixedTS), *done.Narrative.GeneratedAt)

	// Both signal frames were published only after the committed write.
	require.Equal(t, "narrative.changed", covNextFrame(t, sub, "auth refetch").Entity)
	require.Equal(t, "report.changed", covNextFrame(t, sub, "public refetch").Entity)
	covNoFrame(t, sub, "exactly one pair per stream")

	// The SSE URL, key header and rendered prompt match the non-stream path.
	require.Contains(t, cap.URL, ":streamGenerateContent?alt=sse")
	require.Len(t, cap.APIKey, 1)
	for _, want := range []string{"Menggambar Peta", "3/4", "BSH", "Catatan fasilitator", "Catatan bagus",
		"Kegiatan:", "Bintang:", "Tingkat:", "Ayu", "Topik A", "8 years"} {
		require.Contains(t, cap.Payload, want, "prompt context is missing %q", want)
	}
}

// TestNarrativeStreamGeminiFailure: a non-200 Gemini answer yields a terminal
// error event with AI_FAILED, the claim is released and NO narrative row is
// written (the previous row remains untouched).
func TestNarrativeStreamGeminiFailure(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	h := hAdmin(t, s)
	const key = "narr-stream-fail"
	h["X-Idempotency-Key"] = key
	sub := covSubscribe(t, s, ScopeSnapshot{Role: "ADMIN", SchoolID: 1})
	narrativeGeminiStub(s, "gemini unavailable", http.StatusInternalServerError, nil)

	narrativeExpectGates(mock, key)
	// No Begin / INSERT / read-back expectation: failure must not write.
	rpxExpectIdemRelease(mock, "POST "+narrativeStreamPath, key)

	events := narrativeParseSSE(t, narrativeStreamRequest(t, app, h))
	require.Len(t, events, 1, "a failed stream has exactly one terminal error")
	require.Equal(t, "error", events[0].Name)
	var failure struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	require.NoError(t, json.Unmarshal([]byte(events[0].Data), &failure))
	require.Equal(t, CodeAIFailed, failure.Code)
	require.Equal(t, MsgAIFailed, failure.Message)
	covNoFrame(t, sub, "a failed generation must publish nothing")
}

// TestNarrativeStreamDuplicateClaim: a live idempotency claim answers an
// error event with IN_PROGRESS and never starts Gemini or writes a row.
func TestNarrativeStreamDuplicateClaim(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	h := hAdmin(t, s)
	const key = "narr-stream-dup"
	h["X-Idempotency-Key"] = key

	rpxExpectAuthAdmin(mock)
	rpxExpectIdemClaimButDuplicate(mock)

	events := narrativeParseSSE(t, narrativeStreamRequest(t, app, h))
	require.Len(t, events, 1)
	require.Equal(t, "error", events[0].Name)
	require.Contains(t, events[0].Data, `"code":"IN_PROGRESS"`)
	require.NotContains(t, events[0].Data, `"code":"AI_FAILED"`)
}

// rpxExpectIdemClaimButDuplicate keeps the DELETE but makes the INSERT fail
// with MySQL 1062 (the duplicate-claim race of idempotent()).
func rpxExpectIdemClaimButDuplicate(mock sqlmock.Sqlmock) {
	mock.ExpectExec(q("DELETE FROM idempotency_keys")).
		WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectExec(q("INSERT INTO idempotency_keys")).
		WillReturnError(&mysql.MySQLError{Number: 1062})
}
