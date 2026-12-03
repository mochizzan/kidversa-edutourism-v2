package internal

// batch_ai_test.go — coverage for the two batch AI endpoints. Every Gemini
// call goes through the existing GeminiBaseURL httptest seam; all DB work is
// sqlmock, so no test reaches the network or a real MariaDB.

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/require"
)

const (
	baNarrativePath  = "/api/sessions/2/batch-narrative"
	baMissionsPath   = "/api/sessions/2/batch-missions/suggest"
	baNarrativeText  = "Narasi Ayu"
	baGeminiModel    = "gemini-3.5-flash"
	baMissionPayload = `[{"id":12,"probability":85},{"id":11,"probability":60}]`
)

// ---------------------------------------------------------------------------
// Stub + expectation helpers
// ---------------------------------------------------------------------------

// baGeminiStub is the project's existing Gemini seam: one advertised model
// (no rotation ambiguity) and a fixed response for every generateContent call.
// calls (when non-nil) counts provider calls, proving the budget gates EACH
// Gemini call rather than only the HTTP request.
func baGeminiStub(t *testing.T, s *Server, body string, status int, calls *int) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodGet {
			_, _ = io.WriteString(w, `{"models":[{"name":"models/gemini-3.5-flash",`+
				`"supportedGenerationMethods":["generateContent"]}]}`)
			return
		}
		if calls != nil {
			*calls = *calls + 1
		}
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(srv.Close)
	orig := GeminiBaseURL
	GeminiBaseURL = srv.URL + "/models"
	t.Cleanup(func() { GeminiBaseURL = orig })
	s.cfg.GeminiAPIKey = "ba-key"
	s.cfg.GeminiModel = baGeminiModel
}

func baNarrativeBody() string {
	return `{"candidates":[{"content":{"parts":[{"text":"` + baNarrativeText + `"}]}}]}`
}

func baMissionBody(t *testing.T) string {
	t.Helper()
	return `{"candidates":[{"content":{"parts":[{"text":` +
		mustJSONString(t, baMissionPayload) + `}]}}]}`
}

func baHeaders(t *testing.T, s *Server, key string) map[string]string {
	t.Helper()
	h := hAdmin(t, s)
	h["X-Idempotency-Key"] = key
	return h
}

func baExpectAuthAndClaim(mock sqlmock.Sqlmock) {
	rpxExpectAuthAdmin(mock)
	rpxExpectIdemClaim(mock)
}

func baAssessmentRows() *sqlmock.Rows {
	return sqlmock.NewRows([]string{"activity_name_snap", "stars", "note"}).
		AddRow("Menggambar Peta", 3, "Catatan bagus")
}

// baExpectNarrativeGates wires gatherNarrativeContext for one item. Passing
// empty assessment rows stops at NOTHING_TO_NARRATE (a per-item gate failure).
func baExpectNarrativeGates(mock sqlmock.Sqlmock, cid, stid int64, assessments bool) {
	mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM session_members WHERE session_id = ? AND child_id = ?)")).
		WithArgs(int64(2), cid).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(1))
	mock.ExpectQuery(q("SELECT 1 FROM session_topics WHERE id = ? AND session_id = ?")).
		WithArgs(stid, int64(2), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"probe"}).AddRow(1))
	mock.ExpectQuery(q("SELECT name, age, is_active FROM children WHERE id = ? AND school_id = ?")).
		WithArgs(cid, int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"name", "age", "is_active"}).AddRow("Ayu", 8, true))
	mock.ExpectQuery(q("FROM sessions s JOIN session_topics st ON st.id = ? AND st.session_id = s.id")).
		WithArgs(stid, int64(2), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"name", "date", "topic_name_snap"}).
			AddRow("Sesi A", fixedTS, "Topik A"))
	mock.ExpectQuery(q("FROM sessions WHERE id = ? AND school_id = ?")).
		WithArgs(int64(2), int64(1)).WillReturnRows(statusRows("OPENED"))
	rows := sqlmock.NewRows([]string{"activity_name_snap", "stars", "note"})
	if assessments {
		rows.AddRow("Menggambar Peta", 3, "Catatan bagus")
	}
	mock.ExpectQuery(q("FROM assessments a")).
		WithArgs(int64(2), cid, stid, int64(1)).WillReturnRows(rows)
}

func baExpectNarrativeSave(mock sqlmock.Sqlmock, stid, cid int64) {
	mock.ExpectBegin()
	caxExpectStatusLockTx(mock, "OPENED")
	mock.ExpectExec(q("INSERT INTO narratives")).
		WithArgs(int64(2), stid, cid, int64(1), baNarrativeText, baGeminiModel, int64(2)).
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectCommit()
	mock.ExpectQuery(q("SELECT text, model, generated_at FROM narratives")).
		WithArgs(int64(2), stid, cid).
		WillReturnRows(sqlmock.NewRows([]string{"text", "model", "generated_at"}).
			AddRow(baNarrativeText, baGeminiModel, nil))
}

// baExpectMissionGates wires gatherMissionSelectionContext + the candidate
// bank. candidates=false stops at the per-item VALIDATION (no provider call).
func baExpectMissionGates(mock sqlmock.Sqlmock, cid, stid int64, candidates bool) {
	mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM session_members WHERE session_id = ? AND child_id = ?)")).
		WithArgs(int64(2), cid).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(1))
	mock.ExpectQuery(q("SELECT topic_id FROM session_topics WHERE id = ? AND session_id = ?")).
		WithArgs(stid, int64(2), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"topic_id"}).AddRow(int64(9)))
	mock.ExpectQuery(q("SELECT name, age, is_active FROM children WHERE id = ? AND school_id = ?")).
		WithArgs(cid, int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"name", "age", "is_active"}).AddRow("Ayu", 8, true))
	mock.ExpectQuery(q("FROM sessions WHERE id = ? AND school_id = ?")).
		WithArgs(int64(2), int64(1)).WillReturnRows(statusRows("OPENED"))
	mock.ExpectQuery(q("SELECT s.name, s.date, st.topic_name_snap, s.program_name_snap, s.program_id")).
		WithArgs(stid, int64(2), int64(1)).
		WillReturnRows(sqlmock.NewRows([]string{"name", "date", "topic_name_snap", "program_name_snap", "program_id"}).
			AddRow("Sesi A", fixedTS, "Topik A", "Program A", int64(4)))
	mock.ExpectQuery(q("FROM assessments a")).
		WithArgs(int64(2), cid, stid, int64(1)).WillReturnRows(baAssessmentRows())
	bank := sqlmock.NewRows([]string{"id", "name"})
	if candidates {
		bank.AddRow(int64(11), "Misi Satu").
			AddRow(int64(12), "Misi Dua").
			AddRow(int64(13), "Misi Tiga")
	}
	mock.ExpectQuery(q("SELECT m.id, m.name FROM missions m")).
		WithArgs(int64(1), int64(4), int64(9)).WillReturnRows(bank)
}

func baExpectMissionSave(mock sqlmock.Sqlmock, stid, cid int64) {
	for _, id := range []int64{12, 11} {
		name := "Misi Dua"
		if id == 11 {
			name = "Misi Satu"
		}
		mock.ExpectQuery(q("SELECT name FROM missions WHERE id = ? AND school_id = ?")).
			WithArgs(id, int64(1)).
			WillReturnRows(sqlmock.NewRows([]string{"name"}).AddRow(name))
		mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM mission_topics WHERE mission_id = ? AND topic_id = ?)")).
			WithArgs(id, int64(9)).
			WillReturnRows(sqlmock.NewRows([]string{"linked"}).AddRow(1))
	}
	mock.ExpectBegin()
	caxExpectStatusLockTx(mock, "OPENED")
	mock.ExpectExec(q("DELETE FROM report_missions")).
		WithArgs(int64(2), stid, cid).WillReturnResult(sqlmock.NewResult(0, 2))
	for _, pair := range []struct {
		id   int64
		name string
	}{{12, "Misi Dua"}, {11, "Misi Satu"}} {
		mock.ExpectExec(q("INSERT INTO report_missions")).
			WithArgs(int64(2), stid, cid, pair.id, pair.name, int64(1)).
			WillReturnResult(sqlmock.NewResult(1, 1))
	}
	mock.ExpectCommit()
}

// baItems unwraps {data:{items:[…]}} and pins the top-level key set.
func baItems(t *testing.T, res httpRes) []any {
	t.Helper()
	data := requireDataEnvelope(t, res)
	m, ok := data.(map[string]any)
	require.Truef(t, ok, "data must be an object: %s", res.body)
	require.Len(t, m, 1, "batch data has exactly one key: %s", res.body)
	items, ok := m["items"].([]any)
	require.Truef(t, ok, "items must be an array: %s", res.body)
	return items
}

func baItemMap(t *testing.T, raw any) map[string]any {
	t.Helper()
	m, ok := raw.(map[string]any)
	require.Truef(t, ok, "item must be an object: %#v", raw)
	return m
}

func baTargets(pairs ...[2]int64) map[string]any {
	items := make([]map[string]any, 0, len(pairs))
	for _, p := range pairs {
		items = append(items, map[string]any{"session_topic_id": p[0], "child_id": p[1]})
	}
	return map[string]any{"items": items}
}

// ---------------------------------------------------------------------------
// Routes, validation and idempotency
// ---------------------------------------------------------------------------

func TestBaRoutesRegisteredAndIdempotencyKeyRequired(t *testing.T) {
	for _, path := range []string{baNarrativePath, baMissionsPath} {
		t.Run(path, func(t *testing.T) {
			s, mock := newTestServer(t)
			app := newTestApp(t, s)
			rpxExpectAuthAdmin(mock)
			res := jsonReq(t, app, http.MethodPost, path,
				baTargets([2]int64{5, 30}), hAdmin(t, s))
			requireErrEnvelope(t, res, CodeValidation)
		})
	}
}

func TestBaItemCountValidation(t *testing.T) {
	for _, tc := range []struct {
		name  string
		pairs [][2]int64
	}{
		{"empty", nil},
		{"above hard cap", func() [][2]int64 {
			out := make([][2]int64, llmBatchMaxItems+1)
			for i := range out {
				out[i] = [2]int64{int64(5 + i), int64(30 + i)}
			}
			return out
		}()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, mock := newTestServer(t)
			app := newTestApp(t, s)
			rpxExpectAuthAdmin(mock) // auth only: no idem claim, no Gemini
			res := jsonReq(t, app, http.MethodPost, baNarrativePath,
				baTargets(tc.pairs...), baHeaders(t, s, "ba-count-"+tc.name))
			requireErrEnvelope(t, res, CodeValidation)
		})
	}
}

// More than ten selected students is valid: the provider budget (not the
// request size) caps the work. Invalid ids keep a per-item VALIDATION result,
// so this needs no Gemini call or extra DB expectations.
func TestBaElevenItemsAreAccepted(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	baExpectAuthAndClaim(mock)
	const key = "ba-eleven-invalid"
	rpxExpectIdemRecord(mock, "POST "+baNarrativePath, key)
	res := jsonReq(t, app, http.MethodPost, baNarrativePath,
		baTargets(make([][2]int64, 11)...), baHeaders(t, s, key))
	items := baItems(t, res)
	require.Len(t, items, 11)
	for i, item := range items {
		require.Equal(t, CodeValidation, baItemMap(t, item)["code"], "item %d", i)
	}
}

// ---------------------------------------------------------------------------
// Happy paths — exact per-item shapes and preserved input order
// ---------------------------------------------------------------------------

func TestBaNarrativeHappyTwoItems(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	s.setBatchAIPause(20 * time.Millisecond) // real pause, never the 2 s default
	const key = "ba-narr-ok"
	h := baHeaders(t, s, key) // mint before the clock override: JWT exp uses wall time
	s.now = func() time.Time { return fixedTS }
	var calls int
	baGeminiStub(t, s, baNarrativeBody(), http.StatusOK, &calls)

	baExpectAuthAndClaim(mock)
	baExpectNarrativeGates(mock, 30, 5, true)
	baExpectNarrativeSave(mock, 5, 30)
	baExpectNarrativeGates(mock, 31, 6, true)
	baExpectNarrativeSave(mock, 6, 31)
	rpxExpectIdemRecord(mock, "POST "+baNarrativePath, key)

	start := time.Now()
	res := jsonReq(t, app, http.MethodPost, baNarrativePath,
		baTargets([2]int64{5, 30}, [2]int64{6, 31}), h)
	require.GreaterOrEqual(t, time.Since(start), 20*time.Millisecond,
		"the second item must wait for the injected pause")
	items := baItems(t, res)
	require.Len(t, items, 2)
	want := map[string]any{
		"session_topic_id": float64(5), "child_id": float64(30),
		"status": batchStatusGenerated, "text": baNarrativeText,
		"model": baGeminiModel, "generated_at": fmtTS(fixedTS),
	}
	require.Equal(t, want, baItemMap(t, items[0]))
	want["session_topic_id"] = float64(6)
	want["child_id"] = float64(31)
	require.Equal(t, want, baItemMap(t, items[1]))
	require.Equal(t, 2, calls, "one provider call per item")
	require.Equal(t, 1, batchAIFor(s).pauseCalls(), "pause skipped for first item only")
}

func TestBaMissionsHappyTwoItems(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	s.setBatchAIPause(0)
	const key = "ba-mis-ok"
	h := baHeaders(t, s, key) // mint before the clock override: JWT exp uses wall time
	s.now = func() time.Time { return fixedTS }
	var calls int
	baGeminiStub(t, s, baMissionBody(t), http.StatusOK, &calls)

	baExpectAuthAndClaim(mock)
	baExpectMissionGates(mock, 30, 5, true)
	baExpectMissionSave(mock, 5, 30)
	baExpectMissionGates(mock, 31, 6, true)
	baExpectMissionSave(mock, 6, 31)
	rpxExpectIdemRecord(mock, "POST "+baMissionsPath, key)

	res := jsonReq(t, app, http.MethodPost, baMissionsPath,
		baTargets([2]int64{5, 30}, [2]int64{6, 31}), h)
	items := baItems(t, res)
	require.Len(t, items, 2)
	missions := []any{
		map[string]any{"mission_id": float64(12), "name": "Misi Dua", "probability": float64(85)},
		map[string]any{"mission_id": float64(11), "name": "Misi Satu", "probability": float64(60)},
	}
	want := map[string]any{
		"session_topic_id": float64(5), "child_id": float64(30),
		"status": batchStatusSuggested, "missions": missions,
		"model": baGeminiModel, "generated_at": fmtTS(fixedTS),
	}
	require.Equal(t, want, baItemMap(t, items[0]))
	want["session_topic_id"] = float64(6)
	want["child_id"] = float64(31)
	require.Equal(t, want, baItemMap(t, items[1]))
	require.Equal(t, 2, calls)
	require.Equal(t, 1, batchAIFor(s).pauseCalls())
}

// ---------------------------------------------------------------------------
// Per-item failures never abort the other items
// ---------------------------------------------------------------------------

func TestBaNarrativeGateFailureDoesNotAbortOthers(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	s.setBatchAIPause(0)
	const key = "ba-narr-gate"
	h := baHeaders(t, s, key) // mint before the clock override: JWT exp uses wall time
	s.now = func() time.Time { return fixedTS }
	var calls int
	baGeminiStub(t, s, baNarrativeBody(), http.StatusOK, &calls)

	baExpectAuthAndClaim(mock)
	baExpectNarrativeGates(mock, 30, 5, false) // NOTHING_TO_NARRATE
	baExpectNarrativeGates(mock, 31, 6, true)  // succeeds
	baExpectNarrativeSave(mock, 6, 31)
	rpxExpectIdemRecord(mock, "POST "+baNarrativePath, key)

	res := jsonReq(t, app, http.MethodPost, baNarrativePath,
		baTargets([2]int64{5, 30}, [2]int64{6, 31}), h)
	items := baItems(t, res)
	require.Len(t, items, 2)
	require.Equal(t, map[string]any{
		"session_topic_id": float64(5), "child_id": float64(30),
		"status": batchStatusFailed, "code": CodeNothingToNarrate,
	}, baItemMap(t, items[0]))
	require.Equal(t, batchStatusGenerated, baItemMap(t, items[1])["status"])
	require.Equal(t, 1, calls, "gated-out items never reach Gemini")
	require.Equal(t, 0, batchAIFor(s).pauseCalls(), "no provider call before the first real one ⇒ no pause")
}

func TestBaMissionsGateFailureDoesNotAbortOthers(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	s.setBatchAIPause(0)
	const key = "ba-mis-gate"
	h := baHeaders(t, s, key) // mint before the clock override: JWT exp uses wall time
	s.now = func() time.Time { return fixedTS }
	var calls int
	baGeminiStub(t, s, baMissionBody(t), http.StatusOK, &calls)

	baExpectAuthAndClaim(mock)
	baExpectMissionGates(mock, 30, 5, false) // no candidates → VALIDATION
	baExpectMissionGates(mock, 31, 6, true)
	baExpectMissionSave(mock, 6, 31)
	rpxExpectIdemRecord(mock, "POST "+baMissionsPath, key)

	res := jsonReq(t, app, http.MethodPost, baMissionsPath,
		baTargets([2]int64{5, 30}, [2]int64{6, 31}), h)
	items := baItems(t, res)
	require.Len(t, items, 2)
	require.Equal(t, map[string]any{
		"session_topic_id": float64(5), "child_id": float64(30),
		"status": batchStatusFailed, "code": CodeValidation,
	}, baItemMap(t, items[0]))
	require.Equal(t, batchStatusSuggested, baItemMap(t, items[1])["status"])
	require.Equal(t, 1, calls)
}

func TestBaAIFailureIsPerItem(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	s.setBatchAIPause(0)
	const key = "ba-ai-fail"
	baGeminiStub(t, s, `{"error":"overloaded"}`, http.StatusServiceUnavailable, nil)

	baExpectAuthAndClaim(mock)
	baExpectNarrativeGates(mock, 30, 5, true) // AI_FAILED, old text kept
	baExpectNarrativeGates(mock, 31, 6, true) // also AI_FAILED (stub always fails)
	rpxExpectIdemRecord(mock, "POST "+baNarrativePath, key)

	res := jsonReq(t, app, http.MethodPost, baNarrativePath,
		baTargets([2]int64{5, 30}, [2]int64{6, 31}), baHeaders(t, s, key))
	items := baItems(t, res)
	require.Len(t, items, 2)
	require.Equal(t, CodeAIFailed, baItemMap(t, items[0])["code"])
	require.Equal(t, CodeAIFailed, baItemMap(t, items[1])["code"])
}

// ---------------------------------------------------------------------------
// Per-school budget + window reset + pause injection
// ---------------------------------------------------------------------------

func TestBaBudgetTenCallsThenRateLimitedAndWindowReset(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	s.setBatchAIPause(0)
	const firstKey = "ba-budget-1"
	const secondKey = "ba-budget-2"
	const thirdKey = "ba-budget-3"
	h1 := baHeaders(t, s, firstKey) // mint before the clock override: JWT exp uses wall time
	h2 := baHeaders(t, s, secondKey)
	h3 := baHeaders(t, s, thirdKey)
	now := fixedTS
	s.now = func() time.Time { return now }
	var calls int
	baGeminiStub(t, s, baNarrativeBody(), http.StatusOK, &calls)

	// First batch uses all 10 slots of this school's minute.
	baExpectAuthAndClaim(mock)
	for i := 0; i < llmBudgetMaxCalls; i++ {
		cid, stid := int64(30+i), int64(5+i)
		baExpectNarrativeGates(mock, cid, stid, true)
		baExpectNarrativeSave(mock, stid, cid)
	}
	rpxExpectIdemRecord(mock, "POST "+baNarrativePath, firstKey)

	first := make([][2]int64, llmBudgetMaxCalls)
	for i := range first {
		first[i] = [2]int64{int64(5 + i), int64(30 + i)}
	}
	res := jsonReq(t, app, http.MethodPost, baNarrativePath, baTargets(first...), h1)
	items := baItems(t, res)
	require.Len(t, items, llmBudgetMaxCalls)
	for i := range items {
		require.Equal(t, batchStatusGenerated, baItemMap(t, items[i])["status"], "item %d", i)
	}
	require.Equal(t, 10, calls, "budget allows exactly 10 provider calls per minute")
	require.Equal(t, 9, batchAIFor(s).pauseCalls())

	// A second batch in the SAME window: the first item passes its gates, then
	// the budget check stops the loop — every item is FAILED/RATE_LIMITED and
	// no later gate SQL or Gemini call happens.
	baExpectAuthAndClaim(mock)
	baExpectNarrativeGates(mock, 50, 25, true)
	rpxExpectIdemRecord(mock, "POST "+baNarrativePath, secondKey)
	second := make([][2]int64, llmBudgetMaxCalls)
	for i := range second {
		second[i] = [2]int64{int64(25 + i), int64(50 + i)}
	}
	res = jsonReq(t, app, http.MethodPost, baNarrativePath, baTargets(second...), h2)
	items = baItems(t, res)
	require.Len(t, items, llmBudgetMaxCalls)
	for i := range items {
		require.Equal(t, map[string]any{
			"session_topic_id": float64(25 + i), "child_id": float64(50 + i),
			"status": batchStatusFailed, "code": CodeRateLimited,
		}, baItemMap(t, items[i]), "item %d", i)
	}
	require.Equal(t, 10, calls, "no provider call after exhaustion")
	require.Equal(t, 9, batchAIFor(s).pauseCalls(), "no sleep after exhaustion")

	// Advancing the injectable clock opens a new fixed window.
	now = now.Add(2 * llmBudgetWindowSize)
	baExpectAuthAndClaim(mock)
	baExpectNarrativeGates(mock, 60, 35, true)
	baExpectNarrativeSave(mock, 35, 60)
	rpxExpectIdemRecord(mock, "POST "+baNarrativePath, thirdKey)

	res = jsonReq(t, app, http.MethodPost, baNarrativePath,
		baTargets([2]int64{35, 60}), h3)
	items = baItems(t, res)
	require.Len(t, items, 1)
	require.Equal(t, map[string]any{
		"session_topic_id": float64(35), "child_id": float64(60),
		"status": batchStatusGenerated, "text": baNarrativeText,
		"model": baGeminiModel, "generated_at": fmtTS(now),
	}, baItemMap(t, items[0]))
	require.Equal(t, 11, calls)
}

func TestBaBudgetIsPerSchool(t *testing.T) {
	s, _ := newTestServer(t)
	st := batchAIFor(s)
	require.Equal(t, llmBatchDefaultPause, st.pause, "default inter-call pause is 2 s")
	for i := 0; i < llmBudgetMaxCalls; i++ {
		require.True(t, st.allowLLM(1, fixedTS), "call %d", i)
	}
	require.False(t, st.allowLLM(1, fixedTS.Add(time.Second)))
	require.True(t, st.allowLLM(2, fixedTS), "each school has its own window")
	require.True(t, st.allowLLM(1, fixedTS.Add(llmBudgetWindowSize)))
	require.Equal(t, 0, st.pauseCalls(), "pure budget checks never sleep")
}
