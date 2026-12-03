// mission_ai.go — AI-assisted mission selection for one child's report topic.
//
// POST P/missions/suggest gathers the SAME gate chain and prompt context style
// as narrative generation, asks Gemini for a strict JSON array of
// {id, probability} pairs, validates/dedupes/sorts/truncates the answer and
// AUTO-SAVES the picks through saveMissionPicks — the exact helper PUT
// P/missions uses (reports.go). No new error codes: every business failure
// maps onto the existing envelope taxonomy.
package internal

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
)

// missionSelectionContext holds the {{Vars}} filled into the mission prompt.
// SessionName/SessionDate are gathered for parity with the narrative context
// (and future prompt use); the locked prompt contract currently consumes only
// ChildName, ChildAge, ProgramName, TopicName, Assessments and MissionBank.
type missionSelectionContext struct {
	ChildName   string
	ChildAge    int
	SessionName string
	SessionDate string
	ProgramName string
	TopicName   string
	Assessments string
	ProgramID   int64
	TopicID     int64
}

// missionSuggestion is the strict Gemini output shape: integers only.
type missionSuggestion struct {
	ID          int64 `json:"id"`
	Probability int   `json:"probability"`
}

// missionSuggestionJSON is the server-resolved response shape. Name always
// comes from missions.name (never from the model).
type missionSuggestionJSON struct {
	MissionID   int64  `json:"mission_id"`
	Name        string `json:"name"`
	Probability int    `json:"probability"`
}

// missionSuggestionResult pins the {data} key set of the frozen contract.
type missionSuggestionResult struct {
	Missions    []missionSuggestionJSON `json:"missions"`
	Model       string                  `json:"model"`
	GeneratedAt string                  `json:"generated_at"`
}

// gatherMissionSelectionContext runs the mission-put gate chain (membership →
// master topic id → active child → status) while collecting the prompt vars.
// code != "" = business failure (message via missionCodeMessage); err != nil =
// DB fault (caller maps via failDB). Empty assessments are NOT an error here —
// a child with no observations can still be offered missions.
func (s *Server) gatherMissionSelectionContext(ctx context.Context, school, sid, stid, cid, userID int64, role string) (*missionSelectionContext, string, error) {
	code, err := s.requirePChild(ctx, sid, cid, userID, role)
	if err != nil {
		return nil, "", err
	}
	if code != "" {
		return nil, code, nil
	}

	tcond, targs := schoolCond(school, "school_id")
	var topicID int64
	if err := s.db.QueryRowContext(ctx,
		`SELECT topic_id FROM session_topics WHERE id = ? AND session_id = ?`+tcond,
		append([]any{stid, sid}, targs...)...).Scan(&topicID); err != nil {
		if err == sql.ErrNoRows {
			return nil, CodeNotFound, nil
		}
		return nil, "", err
	}

	var childName string
	var childAge int
	var active bool
	if err := s.db.QueryRowContext(ctx,
		`SELECT name, age, is_active FROM children WHERE id = ? AND school_id = ?`,
		cid, school).Scan(&childName, &childAge, &active); err != nil {
		if err == sql.ErrNoRows {
			return nil, CodeNotFound, nil
		}
		return nil, "", err
	}
	if !active {
		return nil, CodeChildInactive, nil
	}

	// Pre-read orders the gates only; the authoritative check re-runs
	// FOR UPDATE inside saveMissionPicks' write Tx (B1a — no TOCTOU window).
	status, err := s.scopedStatus(ctx, sid, school)
	if err == sql.ErrNoRows {
		return nil, CodeNotFound, nil
	}
	if err != nil {
		return nil, "", err
	}
	if !sessionReportEditable(status) { // OPENED or FINISHED (decision 75)
		return nil, CodeSessionLocked, nil
	}

	var sessionName, topicName, programName string
	var sDate time.Time
	var programID int64
	sTCond, sTArgs := schoolCond(school, "s.school_id")
	if err := s.db.QueryRowContext(ctx,
		`SELECT s.name, s.date, st.topic_name_snap, s.program_name_snap, s.program_id
		 FROM sessions s JOIN session_topics st ON st.id = ? AND st.session_id = s.id
		 WHERE s.id = ?`+sTCond,
		append([]any{stid, sid}, sTArgs...)...).
		Scan(&sessionName, &sDate, &topicName, &programName, &programID); err != nil {
		if err == sql.ErrNoRows {
			return nil, CodeNotFound, nil
		}
		return nil, "", err
	}

	// Assessment block: EXACT narrative line format. A dash means "no note".
	aTCond, aTArgs := schoolCond(school, "a.school_id")
	aRows, err := s.db.QueryContext(ctx,
		`SELECT sa.activity_name_snap, a.stars, a.note
		 FROM assessments a
		 JOIN session_activities sa ON sa.id = a.session_activity_id
		 WHERE a.session_id = ? AND a.child_id = ? AND sa.session_topic_id = ?`+
			aTCond+` ORDER BY sa.sort_order, sa.id`,
		append([]any{sid, cid, stid}, aTArgs...)...)
	if err != nil {
		return nil, "", err
	}
	var lines []string
	for aRows.Next() {
		var name string
		var stars int
		var note sql.NullString
		if err := aRows.Scan(&name, &stars, &note); err != nil {
			aRows.Close()
			return nil, "", err
		}
		n := "-"
		if note.Valid && strings.TrimSpace(note.String) != "" {
			n = strings.ReplaceAll(strings.TrimSpace(note.String), "\n", " ")
		}
		lines = append(lines, "- Kegiatan: "+name+" | Bintang: "+strconv.Itoa(stars)+
			"/4 | Tingkat: "+starLabel(stars)+" | Catatan fasilitator: "+n)
	}
	if err := aRows.Err(); err != nil {
		aRows.Close()
		return nil, "", err
	}
	aRows.Close()

	return &missionSelectionContext{
		ChildName:   childName,
		ChildAge:    childAge,
		SessionName: sessionName,
		SessionDate: fmtDate(sDate),
		ProgramName: programName,
		TopicName:   topicName,
		Assessments: strings.Join(lines, "\n"),
		ProgramID:   programID,
		TopicID:     topicID,
	}, "", nil
}

// missionCandidateBank returns the missions that belong to the session's
// program AND link the topic's master id, school-scoped, ordered by id. The
// second return value is the rendered {{MissionBank}} prompt block.
func (s *Server) missionCandidateBank(ctx context.Context, school, programID, topicID int64) ([]missionPick, string, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT m.id, m.name FROM missions m
		 WHERE m.school_id = ? AND m.program_id = ?
		   AND EXISTS (SELECT 1 FROM mission_topics mt
		               WHERE mt.mission_id = m.id AND mt.topic_id = ?)
		 ORDER BY m.id`, school, programID, topicID)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()
	out := []missionPick{}
	lines := []string{}
	for rows.Next() {
		var p missionPick
		if err := rows.Scan(&p.id, &p.name); err != nil {
			return nil, "", err
		}
		out = append(out, p)
		lines = append(lines, "- ID: "+strconv.FormatInt(p.id, 10)+" | Nama: "+p.name)
	}
	if err := rows.Err(); err != nil {
		return nil, "", err
	}
	return out, strings.Join(lines, "\n"), nil
}

// missionSelectionPrompt builds the SAME prompt for the non-streaming call:
// persona from prompts/mission-selection/system.md (no vars) + user.md vars.
func (s *Server) missionSelectionPrompt(nctx *missionSelectionContext, missionBank string) string {
	user := renderVars(s.missionUserPrompt, map[string]string{
		"ChildName":   nctx.ChildName,
		"ChildAge":    strconv.Itoa(nctx.ChildAge),
		"ProgramName": nctx.ProgramName,
		"TopicName":   nctx.TopicName,
		"Assessments": nctx.Assessments,
		"MissionBank": missionBank,
	})
	return strings.TrimSpace(s.missionSysPrompt + "\n\n" + user)
}

// generateMissionSelection asks Gemini through the shared generateText seam
// (model rotation, 12-attempt cap, 15 s per attempt) and returns the winning
// model name for the response envelope.
func (s *Server) generateMissionSelection(nctx *missionSelectionContext, missionBank string) (string, string, error) {
	return s.generateText(s.missionSelectionPrompt(nctx, missionBank))
}

// stripMissionFence removes ONE optional leading ```json and ONE trailing ```
// fence. It is a defensive net — the prompt forbids fences entirely.
func stripMissionFence(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) >= len("```json") && strings.EqualFold(s[:len("```json")], "```json") {
		s = strings.TrimSpace(s[len("```json"):])
	}
	if strings.HasSuffix(s, "```") {
		s = strings.TrimSpace(strings.TrimSuffix(s, "```"))
	}
	return s
}

// parseMissionSuggestions enforces the strict output contract: a JSON array
// of integer {id, probability} pairs. Unknown/duplicate ids are dropped
// (first wins), entries are sorted probability DESC then id ASC and truncated
// to 4. An unparsable/non-array body, an out-of-range probability or an empty
// result is an error — the caller maps every one of them to AI_FAILED.
func parseMissionSuggestions(raw string, allowed map[int64]bool) ([]missionSuggestion, error) {
	dec := json.NewDecoder(strings.NewReader(stripMissionFence(raw)))
	dec.DisallowUnknownFields() // exactly {id, probability} — no extra keys
	var entries []missionSuggestion
	if err := dec.Decode(&entries); err != nil {
		return nil, err
	}
	// Nothing after the array: no second value, no prose, no trailing comment.
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		if err == nil {
			return nil, fmt.Errorf("trailing JSON after mission array")
		}
		return nil, err
	}
	seen := make(map[int64]bool, len(entries))
	out := make([]missionSuggestion, 0, len(entries))
	for _, e := range entries {
		if e.Probability < 0 || e.Probability > 100 {
			return nil, fmt.Errorf("mission probability out of range: %d", e.Probability)
		}
		if e.ID <= 0 || !allowed[e.ID] || seen[e.ID] {
			continue
		}
		seen[e.ID] = true
		out = append(out, e)
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("no valid mission suggestions")
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Probability != out[j].Probability {
			return out[i].Probability > out[j].Probability
		}
		return out[i].ID < out[j].ID
	})
	if len(out) > 4 {
		out = out[:4]
	}
	return out, nil
}

// handleMissionSuggest — POST P/missions/suggest (idempotent, body ignored):
// gates + prompt context outside any Tx, ONE Gemini call outside any Tx
// (15 s), strict parse, then the SHARED saveMissionPicks replace-set and the
// same publish pair as PUT P/missions. AI/parse failures keep the old picks.
func (s *Server) handleMissionSuggest(c fiber.Ctx) error {
	sid, okS := idParam(c, "sid")
	if !okS {
		return nil
	}
	stid, okT := idParam(c, "stid")
	if !okT {
		return nil
	}
	cid, okC := idParam(c, "cid")
	if !okC {
		return nil
	}
	school, okTen := requireSchool(c)
	if !okTen {
		return nil
	}
	u, _ := c.Locals(kvUser).(*userRow)

	return s.idempotent(c, "POST "+c.Path(), func() error {
		ctx, cancel := dbCtx(c)
		defer cancel()

		nctx, code, err := s.gatherMissionSelectionContext(ctx, school, sid, stid, cid, u.ID, u.Role)
		if err != nil {
			return failDB(c, err)
		}
		if code != "" {
			return fail(c, code, missionCodeMessage(code))
		}

		candidates, bank, err := s.missionCandidateBank(ctx, school, nctx.ProgramID, nctx.TopicID)
		if err != nil {
			return failDB(c, err)
		}
		if len(candidates) == 0 {
			return fail(c, CodeValidation, MsgValidation)
		}
		allowed := make(map[int64]bool, len(candidates))
		for _, p := range candidates {
			allowed[p.id] = true
		}

		// Gemini call OUTSIDE any Tx, like narrative generation.
		raw, model, aiErr := s.generateMissionSelection(nctx, bank)
		if aiErr != nil {
			slog.Error("gemini mission selection", "err", aiErr, "session_id", sid, "child_id", cid)
			return fail(c, CodeAIFailed, MsgAIFailed) // old picks kept
		}
		suggestions, parseErr := parseMissionSuggestions(raw, allowed)
		if parseErr != nil {
			slog.Error("gemini mission selection parse", "err", parseErr, "session_id", sid, "child_id", cid)
			return fail(c, CodeAIFailed, MsgAIFailed) // old picks kept
		}

		ids := make([]int64, 0, len(suggestions))
		for _, m := range suggestions {
			ids = append(ids, m.ID)
		}
		// The authoritative FOR UPDATE re-check happens inside this Tx, so a
		// status change during the AI call rolls the auto-save back.
		picks, code, err := s.saveMissionPicks(ctx, c, school, sid, stid, cid, nctx.TopicID, ids)
		if err != nil {
			return failDB(c, err)
		}
		if code != "" {
			return fail(c, code, missionCodeMessage(code))
		}
		s.publishMissionPicksSaved(school, sid, stid, cid)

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
		return ok(c, missionSuggestionResult{
			Missions:    missions,
			Model:       model,
			GeneratedAt: fmtTS(s.now()),
		})
	})
}
