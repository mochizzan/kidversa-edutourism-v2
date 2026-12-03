// batch_ai.go — the two batch AI actions behind the participants "Actions"
// menu. Each item reuses the EXACT single-child seams (gather context →
// Gemini → guarded save → publish pair); nothing is reimplemented here.
//
// The per-call LLM budget is the authoritative cap: the route-level limiter
// (newLimiter) is deliberately NOT mounted, because a single HTTP request can
// contain up to 10 provider calls. Budget exhaustion marks the current AND all
// remaining items FAILED/RATE_LIMITED and stops the loop without sleeping.
package internal

import (
	"log/slog"
	"sync"
	"time"

	"github.com/gofiber/fiber/v3"
)

const (
	// llmBatchMaxItems bounds the request payload only. The authoritative cap
	// is llmBudgetMaxCalls, which gates every provider call inside the loop.
	llmBatchMaxItems     = 100
	llmBudgetMaxCalls    = 10
	llmBudgetWindowSize  = time.Minute
	llmBatchDefaultPause = 2 * time.Second

	batchStatusGenerated = "GENERATED"
	batchStatusSuggested = "SUGGESTED"
	batchStatusFailed    = "FAILED"
)

// llmBudgetWindow is one school's fixed window. The clock comes from s.now()
// at check time, so tests can advance the window deterministically.
type llmBudgetWindow struct {
	start time.Time
	used  int
}

// batchAIState is the per-Server runtime state for batch AI calls. It lives in
// this file (a package-level registry keyed by *Server) instead of a Server
// field because this slice owns no shared-struct file; the effect is the same:
// each server gets a default 2 s pause and its own budget, and tests inject a
// faster/zero pause with setBatchAIPause.
type batchAIState struct {
	mu      sync.Mutex
	pause   time.Duration
	pauses  int
	windows map[int64]llmBudgetWindow
}

var (
	batchAIStatesMu sync.Mutex
	batchAIStates   = map[*Server]*batchAIState{}
)

// batchAIFor returns the batch state for this server, creating it on first use.
func batchAIFor(s *Server) *batchAIState {
	batchAIStatesMu.Lock()
	defer batchAIStatesMu.Unlock()
	st := batchAIStates[s]
	if st == nil {
		st = &batchAIState{
			pause:   llmBatchDefaultPause,
			windows: make(map[int64]llmBudgetWindow),
		}
		batchAIStates[s] = st
	}
	return st
}

// setBatchAIPause injects the inter-call pause (tests pass 0 to stay fast).
func (s *Server) setBatchAIPause(d time.Duration) {
	st := batchAIFor(s)
	st.mu.Lock()
	defer st.mu.Unlock()
	st.pause = d
}

// pauseCalls reports how many inter-call pauses were taken (test seam).
func (st *batchAIState) pauseCalls() int {
	st.mu.Lock()
	defer st.mu.Unlock()
	return st.pauses
}

// allowLLM consumes one provider-call slot for this school. A fixed window
// resets on the first call at/after window start (a rewound clock resets too).
func (st *batchAIState) allowLLM(school int64, now time.Time) bool {
	st.mu.Lock()
	defer st.mu.Unlock()
	w := st.windows[school]
	if w.start.IsZero() || now.Before(w.start) || now.Sub(w.start) >= llmBudgetWindowSize {
		w = llmBudgetWindow{start: now}
	}
	if w.used >= llmBudgetMaxCalls {
		return false
	}
	w.used++
	st.windows[school] = w
	return true
}

// pauseBeforeCall throttles only subsequent items (index 0 never sleeps).
func (st *batchAIState) pauseBeforeCall(index int) {
	if index == 0 {
		return
	}
	st.mu.Lock()
	st.pauses++
	d := st.pause
	st.mu.Unlock()
	time.Sleep(d)
}

// -- wire shapes (frozen contract; optional fields are omitted when absent) --

type batchAIItemRequest struct {
	SessionTopicID int64 `json:"session_topic_id"`
	ChildID        int64 `json:"child_id"`
}

type batchAIRequest struct {
	Items []batchAIItemRequest `json:"items"`
}

type batchAIItemResult struct {
	SessionTopicID int64                   `json:"session_topic_id"`
	ChildID        int64                   `json:"child_id"`
	Status         string                  `json:"status"`
	Text           *string                 `json:"text,omitempty"`
	Missions       []missionSuggestionJSON `json:"missions,omitempty"`
	Model          *string                 `json:"model,omitempty"`
	GeneratedAt    *string                 `json:"generated_at,omitempty"`
	Code           string                  `json:"code,omitempty"`
}

type batchAIResult struct {
	Items []batchAIItemResult `json:"items"`
}

// batchParse validates the shared {items:[…]} envelope. Body/arity faults are
// whole-request VALIDATION envelopes (never per-item results).
func batchParse(c fiber.Ctx) ([]batchAIItemRequest, bool) {
	var req batchAIRequest
	if !bindBody(c, &req) {
		return nil, false
	}
	if len(req.Items) == 0 || len(req.Items) > llmBatchMaxItems {
		_ = fail(c, CodeValidation, MsgValidation)
		return nil, false
	}
	return req.Items, true
}

func batchValidItem(item batchAIItemRequest) bool {
	return item.SessionTopicID > 0 && item.ChildID > 0
}

func batchFailed(item batchAIItemRequest, code string) batchAIItemResult {
	return batchAIItemResult{
		SessionTopicID: item.SessionTopicID,
		ChildID:        item.ChildID,
		Status:         batchStatusFailed,
		Code:           code,
	}
}

// batchRateLimited fills the exhausted item AND every remaining one, then the
// caller returns immediately: no more DB reads, no more provider calls, no
// sleeps.
func batchRateLimited(out *[]batchAIItemResult, items []batchAIItemRequest, from int) {
	for j := from; j < len(items); j++ {
		code := CodeRateLimited
		if !batchValidItem(items[j]) {
			code = CodeValidation // keep per-item validation honest at the cut-off
		}
		*out = append(*out, batchFailed(items[j], code))
	}
}

// handleBatchNarrative — POST /api/sessions/:sid/batch-narrative. The whole
// request is idempotent; individual items fail independently.
func (s *Server) handleBatchNarrative(c fiber.Ctx) error {
	sid, okS := idParam(c, "sid")
	if !okS {
		return nil
	}
	school, okTen := requireSchool(c)
	if !okTen {
		return nil
	}
	items, okB := batchParse(c)
	if !okB {
		return nil
	}
	u, _ := c.Locals(kvUser).(*userRow)

	return s.idempotent(c, "POST "+c.Path(), func() error {
		st := batchAIFor(s)
		out := make([]batchAIItemResult, 0, len(items))
		providerCalls := 0 // count real provider calls, not attempted items
		for i, item := range items {
			if !batchValidItem(item) {
				out = append(out, batchFailed(item, CodeValidation))
				continue
			}
			ctx, cancel := dbCtx(c)
			nctx, code, _, err := s.gatherNarrativeContext(ctx, school, sid,
				item.SessionTopicID, item.ChildID, u.ID, u.Role)
			cancel()
			if err != nil {
				slog.Error("batch narrative context", "err", err,
					"session_id", sid, "child_id", item.ChildID)
				out = append(out, batchFailed(item, CodeDBUnavailable))
				continue
			}
			if code != "" {
				out = append(out, batchFailed(item, code))
				continue
			}
			if !st.allowLLM(school, s.now()) {
				batchRateLimited(&out, items, i)
				return ok(c, batchAIResult{Items: out})
			}
			st.pauseBeforeCall(providerCalls)
			providerCalls++

			text, model, aiErr := s.generateNarrativeWithModel(nctx.ChildName,
				nctx.ChildAge, nctx.SessionName, nctx.TopicName,
				nctx.SessionDate, nctx.Assessments)
			if aiErr != nil {
				slog.Error("gemini batch narrative", "err", aiErr,
					"session_id", sid, "child_id", item.ChildID)
				out = append(out, batchFailed(item, CodeAIFailed)) // old text kept
				continue
			}

			saveCtx, saveCancel := dbCtx(c)
			_, code, err = s.saveNarrative(saveCtx, school, sid,
				item.SessionTopicID, item.ChildID, u.ID, text, model)
			saveCancel()
			if err != nil {
				slog.Error("batch narrative save", "err", err,
					"session_id", sid, "child_id", item.ChildID)
				out = append(out, batchFailed(item, CodeDBUnavailable))
				continue
			}
			if code != "" {
				out = append(out, batchFailed(item, code))
				continue
			}
			s.publishNarrativeSaved(school, sid, item.SessionTopicID, item.ChildID)
			ts := fmtTS(s.now())
			out = append(out, batchAIItemResult{
				SessionTopicID: item.SessionTopicID,
				ChildID:        item.ChildID,
				Status:         batchStatusGenerated,
				Text:           &text,
				Model:          &model,
				GeneratedAt:    &ts,
			})
		}
		return ok(c, batchAIResult{Items: out})
	})
}

// handleBatchMissionsSuggest — POST /api/sessions/:sid/batch-missions/suggest.
// Same gates, bank and replace-set save as the single mission suggest route.
func (s *Server) handleBatchMissionsSuggest(c fiber.Ctx) error {
	sid, okS := idParam(c, "sid")
	if !okS {
		return nil
	}
	school, okTen := requireSchool(c)
	if !okTen {
		return nil
	}
	items, okB := batchParse(c)
	if !okB {
		return nil
	}
	u, _ := c.Locals(kvUser).(*userRow)

	return s.idempotent(c, "POST "+c.Path(), func() error {
		st := batchAIFor(s)
		out := make([]batchAIItemResult, 0, len(items))
		providerCalls := 0 // count real provider calls, not attempted items
		for i, item := range items {
			if !batchValidItem(item) {
				out = append(out, batchFailed(item, CodeValidation))
				continue
			}
			ctx, cancel := dbCtx(c)
			nctx, code, err := s.gatherMissionSelectionContext(ctx, school, sid,
				item.SessionTopicID, item.ChildID, u.ID, u.Role)
			if err != nil {
				cancel()
				slog.Error("batch mission context", "err", err,
					"session_id", sid, "child_id", item.ChildID)
				out = append(out, batchFailed(item, CodeDBUnavailable))
				continue
			}
			if code != "" {
				cancel()
				out = append(out, batchFailed(item, code))
				continue
			}
			candidates, bank, err := s.missionCandidateBank(ctx, school,
				nctx.ProgramID, nctx.TopicID)
			cancel()
			if err != nil {
				slog.Error("batch mission bank", "err", err,
					"session_id", sid, "child_id", item.ChildID)
				out = append(out, batchFailed(item, CodeDBUnavailable))
				continue
			}
			if len(candidates) == 0 {
				out = append(out, batchFailed(item, CodeValidation))
				continue
			}
			allowed := make(map[int64]bool, len(candidates))
			for _, p := range candidates {
				allowed[p.id] = true
			}
			if !st.allowLLM(school, s.now()) {
				batchRateLimited(&out, items, i)
				return ok(c, batchAIResult{Items: out})
			}
			st.pauseBeforeCall(providerCalls)
			providerCalls++

			raw, model, aiErr := s.generateMissionSelection(nctx, bank)
			if aiErr != nil {
				slog.Error("gemini batch mission selection", "err", aiErr,
					"session_id", sid, "child_id", item.ChildID)
				out = append(out, batchFailed(item, CodeAIFailed)) // old picks kept
				continue
			}
			suggestions, parseErr := parseMissionSuggestions(raw, allowed)
			if parseErr != nil {
				slog.Error("gemini batch mission parse", "err", parseErr,
					"session_id", sid, "child_id", item.ChildID)
				out = append(out, batchFailed(item, CodeAIFailed)) // old picks kept
				continue
			}
			ids := make([]int64, 0, len(suggestions))
			for _, m := range suggestions {
				ids = append(ids, m.ID)
			}
			saveCtx, saveCancel := dbCtx(c)
			picks, code, err := s.saveMissionPicks(saveCtx, c, school, sid,
				item.SessionTopicID, item.ChildID, nctx.TopicID, ids)
			saveCancel()
			if err != nil {
				slog.Error("batch mission save", "err", err,
					"session_id", sid, "child_id", item.ChildID)
				out = append(out, batchFailed(item, CodeDBUnavailable))
				continue
			}
			if code != "" {
				out = append(out, batchFailed(item, code))
				continue
			}
			s.publishMissionPicksSaved(school, sid, item.SessionTopicID, item.ChildID)
			names := make(map[int64]string, len(picks))
			for _, p := range picks {
				names[p.id] = p.name
			}
			missions := make([]missionSuggestionJSON, 0, len(suggestions))
			for _, m := range suggestions {
				missions = append(missions, missionSuggestionJSON{
					MissionID: m.ID, Name: names[m.ID], Probability: m.Probability,
				})
			}
			ts := fmtTS(s.now())
			out = append(out, batchAIItemResult{
				SessionTopicID: item.SessionTopicID,
				ChildID:        item.ChildID,
				Status:         batchStatusSuggested,
				Missions:       missions,
				Model:          &model,
				GeneratedAt:    &ts,
			})
		}
		return ok(c, batchAIResult{Items: out})
	})
}
