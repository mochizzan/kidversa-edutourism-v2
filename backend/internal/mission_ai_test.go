package internal

// mission_ai_test.go — coverage for POST P/missions/suggest: the strict parser,
// the rendered prompt, the auto-save through the SHARED replace-set helper and
// every existing-code gate (no new codes are introduced by this endpoint).

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/require"
)

const missionSuggestPath = "/api/sessions/2/topics/5/children/30/missions/suggest"

// ---------------------------------------------------------------------------
// Strict parser (pure)
// ---------------------------------------------------------------------------

func masAllowed(ids ...int64) map[int64]bool {
	m := make(map[int64]bool, len(ids))
	for _, id := range ids {
		m[id] = true
	}
	return m
}

func TestMasParseMissionSuggestions(t *testing.T) {
	allowed := masAllowed(11, 12, 13, 14, 15, 16)

	t.Run("strict array deduped sorted and truncated", func(t *testing.T) {
		raw := `[{"id":12,"probability":85},{"id":11,"probability":60},` +
			`{"id":99,"probability":100},{"id":12,"probability":10},` +
			`{"id":13,"probability":60},{"id":14,"probability":10},` +
			`{"id":15,"probability":5},{"id":16,"probability":1}]`
		got, err := parseMissionSuggestions(raw, allowed)
		require.NoError(t, err)
		// 99 is unknown (dropped), the 2nd 12 is a duplicate (first wins),
		// 8 → 6 valid entries sorted probability DESC then id ASC, keep top 4.
		require.Equal(t, []missionSuggestion{
			{ID: 12, Probability: 85},
			{ID: 11, Probability: 60},
			{ID: 13, Probability: 60},
			{ID: 14, Probability: 10},
		}, got)
	})

	t.Run("optional single json fence stripped", func(t *testing.T) {
		got, err := parseMissionSuggestions("  ```json\n[{\"id\":12,\"probability\":50}]\n```  ", allowed)
		require.NoError(t, err)
		require.Equal(t, []missionSuggestion{{ID: 12, Probability: 50}}, got)
	})

	t.Run("zero and hundred are valid probabilities", func(t *testing.T) {
		got, err := parseMissionSuggestions(`[{"id":11,"probability":0},{"id":12,"probability":100}]`, allowed)
		require.NoError(t, err)
		require.Len(t, got, 2)
	})

	t.Run("invalid json", func(t *testing.T) {
		_, err := parseMissionSuggestions(`[{id:12}]`, allowed)
		require.Error(t, err)
	})

	t.Run("non-array json", func(t *testing.T) {
		for _, raw := range []string{`{"id":12,"probability":50}`, `"text"`, `null`, `42`} {
			_, err := parseMissionSuggestions(raw, allowed)
			require.Error(t, err, "non-array input %q must fail", raw)
		}
	})

	t.Run("probability out of range", func(t *testing.T) {
		for _, p := range []string{"-1", "101"} {
			_, err := parseMissionSuggestions(`[{"id":12,"probability":`+p+`}]`, allowed)
			require.Error(t, err, "probability %s must fail", p)
		}
	})

	t.Run("integers only", func(t *testing.T) {
		for _, raw := range []string{
			`[{"id":12.5,"probability":50}]`,
			`[{"id":12,"probability":50.5}]`,
			`[{"id":"12","probability":50}]`,
			`[{"id":12,"probability":"50"}]`,
		} {
			_, err := parseMissionSuggestions(raw, allowed)
			require.Error(t, err, "non-integer input %q must fail", raw)
		}
	})

	t.Run("extra keys and trailing prose are rejected", func(t *testing.T) {
		for _, raw := range []string{
			`[{"id":12,"probability":50,"reason":"cocok"}]`,
			`[{"id":12,"probability":50}] inilah jawabannya`,
			`[{"id":12,"probability":50}] {"id":11,"probability":20}`,
		} {
			_, err := parseMissionSuggestions(raw, allowed)
			require.Error(t, err, "non-strict output %q must fail", raw)
		}
	})

	t.Run("zero valid entries", func(t *testing.T) {
		for _, raw := range []string{`[]`, `[{"id":99,"probability":50}]`} {
			_, err := parseMissionSuggestions(raw, allowed)
			require.Error(t, err, "empty result %q must fail", raw)
		}
	})
}

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

func TestMasMissionSelectionPromptVars(t *testing.T) {
	s := &Server{
		missionSysPrompt:  "Kamu memilih misi dengan teliti dan tidak menambah kata.",
		missionUserPrompt: "Anak {{ChildName}} {{ChildAge}}; program {{ProgramName}}; topik {{TopicName}}\n{{Assessments}}\n{{MissionBank}}",
	}
	nctx := &missionSelectionContext{
		ChildName: "Ayu", ChildAge: 8, ProgramName: "Program A", TopicName: "Topik A",
		Assessments: "- Kegiatan: Menggambar Peta | Bintang: 3/4 | Tingkat: BSH | Catatan fasilitator: -",
	}
	bank := "- ID: 11 | Nama: Misi Satu\n- ID: 12 | Nama: Misi Dua"
	prompt := s.missionSelectionPrompt(nctx, bank)
	for _, want := range []string{
		"Anak Ayu 8", "program Program A", "topik Topik A",
		"Kegiatan: Menggambar Peta", "Bintang: 3/4", "Tingkat: BSH", "Catatan fasilitator: -",
		"- ID: 11 | Nama: Misi Satu", "- ID: 12 | Nama: Misi Dua",
	} {
		require.Contains(t, prompt, want, "prompt is missing %q", want)
	}
	require.NotContains(t, prompt, "{{", "every placeholder must be rendered")
	require.Contains(t, prompt, "Kamu memilih misi dengan teliti", "persona comes from the system prompt")
}

// ---------------------------------------------------------------------------
// Endpoint helpers
// ---------------------------------------------------------------------------

// masGeminiStub repoints GeminiBaseURL at a local test double with exactly one
// advertised model (no rotation ambiguity) and records the rendered prompt.
func masGeminiStub(t *testing.T, s *Server, body string, status int, capture *string) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodGet {
			_, _ = io.WriteString(w, `{"models":[{"name":"models/gemini-3.5-flash",`+
				`"supportedGenerationMethods":["generateContent"]}]}`)
			return
		}
		if capture != nil {
			b, _ := io.ReadAll(r.Body)
			*capture = string(b)
		}
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(srv.Close)
	orig := GeminiBaseURL
	GeminiBaseURL = srv.URL + "/models"
	t.Cleanup(func() { GeminiBaseURL = orig })
	s.cfg.GeminiAPIKey = "mas-key"
	s.cfg.GeminiModel = "gemini-3.5-flash"
}

func masSuggestHeaders(t *testing.T, s *Server, key string) map[string]string {
	t.Helper()
	h := hAdmin(t, s)
	h["X-Idempotency-Key"] = key
	return h
}

// masExpectGates wires the full gate chain up to the candidate bank. A status
// outside the writable set stops at the status probe (no context SQL).
func masExpectGates(mock sqlmock.Sqlmock, key, status string, candidates bool) {
	rpxExpectAuthAdmin(mock)
	rpxExpectIdemClaim(mock)
	mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM session_members WHERE session_id = ? AND child_id = ?)")).
		WithArgs(int64(2), int64(30)).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(1))
	mock.ExpectQuery(q("SELECT topic_id FROM session_topics WHERE id = ? AND session_id = ?")).
		WithArgs(int64(5), int64(2), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"topic_id"}).AddRow(int64(9)))
	mock.ExpectQuery(q("SELECT name, age, is_active FROM children WHERE id = ? AND school_id = ?")).
		WithArgs(int64(30), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"name", "age", "is_active"}).AddRow("Ayu", 8, true))
	mock.ExpectQuery(q("FROM sessions WHERE id = ? AND school_id = ?")).
		WithArgs(int64(2), int64(1)).WillReturnRows(statusRows(status))
	if status != "OPENED" && status != "FINISHED" {
		return
	}
	mock.ExpectQuery(q("SELECT s.name, s.date, st.topic_name_snap, s.program_name_snap, s.program_id")).
		WithArgs(int64(5), int64(2), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"name", "date", "topic_name_snap", "program_name_snap", "program_id"}).
			AddRow("Sesi A", fixedTS, "Topik A", "Program A", int64(4)))
	mock.ExpectQuery(q("FROM assessments a")).
		WithArgs(int64(2), int64(30), int64(5), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"activity_name_snap", "stars", "note"}).
			AddRow("Menggambar Peta", 3, "Catatan bagus"))
	bank := sqlmock.NewRows([]string{"id", "name"})
	if candidates {
		bank.AddRow(int64(11), "Misi Satu").
			AddRow(int64(12), "Misi Dua").
			AddRow(int64(13), "Misi Tiga")
	}
	mock.ExpectQuery(q("SELECT m.id, m.name FROM missions m")).
		WithArgs(int64(1), int64(4), int64(9)).WillReturnRows(bank)
}

func masExpectPickValidation(mock sqlmock.Sqlmock, id int64, name string) {
	mock.ExpectQuery(q("SELECT name FROM missions WHERE id = ? AND school_id = ?")).
		WithArgs(id, int64(1)).WillReturnRows(sqlmock.NewRows([]string{"name"}).AddRow(name))
	mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM mission_topics WHERE mission_id = ? AND topic_id = ?)")).
		WithArgs(id, int64(9)).WillReturnRows(sqlmock.NewRows([]string{"linked"}).AddRow(1))
}

// ---------------------------------------------------------------------------
// Endpoint behavior
// ---------------------------------------------------------------------------

func TestMasSuggestSuccessAutoSavesAndReturnsExactShape(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	h := masSuggestHeaders(t, s, "mas-ok")
	s.now = func() time.Time { return fixedTS }
	sub := covSubscribe(t, s, ScopeSnapshot{Role: "ADMIN", SchoolID: 1})

	// Unknown id 99 is dropped, duplicate 12 is deduped (first wins).
	raw := `[{"id":12,"probability":85},{"id":11,"probability":60},` +
		`{"id":99,"probability":100},{"id":12,"probability":10}]`
	var promptCapture string
	masGeminiStub(t, s, `{"candidates":[{"content":{"parts":[{"text":`+
		mustJSONString(t, raw)+`}]}}]}`, http.StatusOK, &promptCapture)

	masExpectGates(mock, "mas-ok", "OPENED", true)
	// The shared replace-set validation + Tx, with the SAME SQL as PUT.
	masExpectPickValidation(mock, 12, "Misi Dua")
	masExpectPickValidation(mock, 11, "Misi Satu")
	mock.ExpectBegin()
	caxExpectStatusLockTx(mock, "OPENED")
	mock.ExpectExec(q("DELETE FROM report_missions")).
		WithArgs(int64(2), int64(5), int64(30)).WillReturnResult(sqlmock.NewResult(0, 2))
	mock.ExpectExec(q("INSERT INTO report_missions")).
		WithArgs(int64(2), int64(5), int64(30), int64(12), "Misi Dua", int64(1)).
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec(q("INSERT INTO report_missions")).
		WithArgs(int64(2), int64(5), int64(30), int64(11), "Misi Satu", int64(1)).
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectCommit()
	rpxExpectIdemRecord(mock, "POST "+missionSuggestPath, "mas-ok")

	res := doReq(t, app, http.MethodPost, missionSuggestPath, "{}", h)
	envelope := envelopeMap(t, res.body)
	require.Len(t, envelope, 1, "success envelope has exactly one top-level key")
	data, ok := envelope["data"].(map[string]any)
	require.True(t, ok, "data must be an object: %s", res.body)
	require.Len(t, data, 3, "exact {missions, model, generated_at} key set: %s", res.body)
	require.Equal(t, "gemini-3.5-flash", data["model"])
	require.Equal(t, fmtTS(fixedTS), data["generated_at"])
	missions, ok := data["missions"].([]any)
	require.True(t, ok)
	require.Len(t, missions, 2)
	require.Equal(t, map[string]any{
		"mission_id": float64(12), "name": "Misi Dua", "probability": float64(85),
	}, missions[0])
	require.Equal(t, map[string]any{
		"mission_id": float64(11), "name": "Misi Satu", "probability": float64(60),
	}, missions[1])

	// The rendered prompt carried every var and the candidate ids/names.
	for _, want := range []string{
		"Ayu", "8", "Program A", "Topik A", "Menggambar Peta", "3/4", "BSH",
		"Catatan bagus", "- ID: 11 | Nama: Misi Satu", "- ID: 12 | Nama: Misi Dua",
		"- ID: 13 | Nama: Misi Tiga",
	} {
		require.Contains(t, promptCapture, want, "rendered prompt is missing %q", want)
	}

	first := covNextFrame(t, sub, "mission-pick.changed")
	require.Equal(t, "mission-pick.changed", first.Entity)
	require.Equal(t, int64(2), *first.SessionID)
	require.Equal(t, int64(30), first.ChildID)
	require.Equal(t, int64(5), first.Stid)
	second := covNextFrame(t, sub, "public report.changed")
	require.Equal(t, "report.changed", second.Entity)
	require.Equal(t, int64(2), *second.SessionID)
	require.Equal(t, int64(30), second.ChildID)
	require.Equal(t, int64(5), second.Stid)
	covNoFrame(t, sub, "exactly one publish pair")
}

// mustJSONString quotes a string for embedding in a JSON payload.
func mustJSONString(t *testing.T, s string) string {
	t.Helper()
	b, err := json.Marshal(s)
	require.NoError(t, err)
	return string(b)
}

func TestMasSuggestAIFailedKeepsOldPicks(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	const key = "mas-ai-fail"
	h := masSuggestHeaders(t, s, key)
	sub := covSubscribe(t, s, ScopeSnapshot{Role: "ADMIN", SchoolID: 1})
	masGeminiStub(t, s, `{"error":"overloaded"}`, http.StatusServiceUnavailable, nil)

	masExpectGates(mock, key, "OPENED", true)
	// No validation queries, no Begin/DELETE/INSERT: old picks stay untouched.
	rpxExpectIdemRecord(mock, "POST "+missionSuggestPath, key)

	res := doReq(t, app, http.MethodPost, missionSuggestPath, "{}", h)
	requireErrEnvelope(t, res, CodeAIFailed)
	covNoFrame(t, sub, "a failed selection must publish nothing")
}

func TestMasSuggestInvalidAIOutputKeepsOldPicks(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	const key = "mas-bad-json"
	h := masSuggestHeaders(t, s, key)
	masGeminiStub(t, s, `{"candidates":[{"content":{"parts":[{"text":`+
		mustJSONString(t, `[{"id":99,"probability":50}]`)+`}]}}]}`,
		http.StatusOK, nil)

	masExpectGates(mock, key, "OPENED", true)
	rpxExpectIdemRecord(mock, "POST "+missionSuggestPath, key)

	res := doReq(t, app, http.MethodPost, missionSuggestPath, "{}", h)
	requireErrEnvelope(t, res, CodeAIFailed)
}

func TestMasSuggestZeroCandidatesIsValidation(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	const key = "mas-no-bank"
	h := masSuggestHeaders(t, s, key)
	sub := covSubscribe(t, s, ScopeSnapshot{Role: "ADMIN", SchoolID: 1})

	masExpectGates(mock, key, "OPENED", false)
	rpxExpectIdemRecord(mock, "POST "+missionSuggestPath, key)

	res := doReq(t, app, http.MethodPost, missionSuggestPath, "{}", h)
	requireErrEnvelope(t, res, CodeValidation)
	covNoFrame(t, sub, "validation must publish nothing")
}

func TestMasSuggestDraftIsSessionLocked(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	const key = "mas-draft"
	h := masSuggestHeaders(t, s, key)

	masExpectGates(mock, key, "DRAFT", false)
	rpxExpectIdemRecord(mock, "POST "+missionSuggestPath, key)

	res := doReq(t, app, http.MethodPost, missionSuggestPath, "{}", h)
	requireErrEnvelope(t, res, CodeSessionLocked)
}

func TestMasSuggestForeignFASIsNotOwner(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	const key = "mas-not-owner"
	h := hFAS(t, s)
	h["X-Idempotency-Key"] = key

	rpxExpectAuthFAS(mock)
	rpxExpectIdemClaim(mock)
	mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM session_members WHERE session_id = ? AND child_id = ?)")).
		WithArgs(int64(2), int64(30)).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(1))
	mock.ExpectQuery(q("SELECT g.facilitator_id FROM session_members sm")).
		WithArgs(int64(2), int64(30)).
		WillReturnRows(sqlmock.NewRows([]string{"facilitator_id"}).AddRow(int64(99)))
	rpxExpectIdemRecord(mock, "POST "+missionSuggestPath, key)

	res := doReq(t, app, http.MethodPost, missionSuggestPath, "{}", h)
	requireErrEnvelope(t, res, CodeNotOwner)
}

// TestMasSuggestRouteIsRegistered pins the frozen URL in the production route
// table (a duplicate/missing route fails earlier in newTestApp).
func TestMasSuggestRouteIsRegistered(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	rpxExpectAuthAdmin(mock)
	res := doReq(t, app, http.MethodPost, missionSuggestPath, "{}", hAdmin(t, s))
	// No idempotency key → the wrapper rejects before any SQL.
	requireErrEnvelope(t, res, CodeValidation)
}
