# AI-assisted mission selection — design

- **Date:** 2026-11-29
- **Status:** Design locked (decisions 76–86); implementation delegated
- **Topic:** Report page action → Gemini picks up to 4 missions from the current-program + topic-linked Mission Bank, auto-saved and shown in an editable modal

## 1. Context (intent and why)

Today the report page's mission picker (`PUT P/missions`) is entirely manual: a
facilitator, admin, or SA must open the bank and choose up to four missions for
one child in one session topic. The bank can be large and the right choices
depend on the child's existing activity results, so picking is slow and easy to
skip.

This change adds one explicit action — **"Pilih dengan AI" / "AI-assisted
selection"** (`reports.missionsAiButton`) — on that same per-child-per-topic
report view. It asks Gemini to choose at most four missions
from a **restricted candidate bank** (current session program **and** linked to
the session topic's master topic), using the program/topic/child context and the
already-recorded 1–4 star values. The result is **auto-saved through the same
replace-set transaction as `PUT P/missions`** and displayed in a modal with each
mission's name and probability percentage. The picks stay editable afterwards:
the modal is a presentation of the saved state, not a lock.

The feature deliberately introduces **no new error code and no new SSE event**.
It reuses the existing envelope taxonomy and the existing
`mission-pick.changed` / public `report.changed` publish pair.

## 2. Goals

1. One non-streaming POST from the report page selects up to four missions for
   one child in one session topic.
2. The candidate bank is restricted to missions of the session's CURRENT
   program that are linked to the session topic's master topic (school-scoped).
3. Gemini receives program name, topic name, child name + age, per-activity star
   context (BB/MB/BSH/BSB level labels), and every candidate's ID + name.
4. The AI's strict JSON array is parsed strictly, validated against the
   candidate set, deduped, sorted, capped at four, and resolved to live names.
5. Successful picks are saved automatically with the exact replace-set rules of
   `PUT P/missions`, then published with the existing two signals.
6. A modal shows name + probability per pick; the usual mission picker remains
   usable to change them.
7. Prompt files move into subfolders; no prompt text is inlined into Go code.

## 3. Non-goals / anti-goals

- No new error code. `VALIDATION`, `NOT_FOUND`, `NOT_OWNER`, `SESSION_LOCKED`,
  `CHILD_INACTIVE`, `AI_FAILED`, `MISSION_LIMIT`, `DB_UNAVAILABLE` are the only
  codes this route may answer with, and all already exist.
- No new SSE event name. `mission-pick.changed` (authenticated) and public
  `report.changed` are reused, post-commit, best-effort.
- No streaming: this is a normal 200 envelope, not `text/event-stream` and not
  a long-lived request.
- No auto-generation of narratives, no change to `POST P/narrative`, and no
  change to the manual `GET|PUT P/missions` wire shapes.
- No changes to the mission bank, `mission_topics`, session snapshots, report
  layout, WA delivery, or DB schema.
- No client-side "AI probability" stored in the DB: probability is a response
  field for the modal only; picks are stored as the existing mission ID set.
- No autonomous background job and no polling. The action is user-triggered.
- No HTML-escaping of prompt variables (consistent with the narrative prompt
  rule); variables are substituted with `{{Var}}`-style `strings.Replace`.

## 4. Constraints

- Transport rule: every `/api/*` response stays HTTP 200 with `{data}` or
  `{error:{code,message}}`; only unhandled faults → HTTP 500 `INTERNAL`.
- Headers: Bearer access token, `X-School-ID` (always), `X-Idempotency-Key`
  (mutating POST). No request body fields — the client sends `{}`.
- Middleware order: `keyauth` → `RequireRole` → school guard → membership /
  topic-linkage gate (`NOT_FOUND`, `NOT_OWNER`) → child-active gate → status
  gate → candidate query → Gemini → replace-set Tx → publish.
- Budgets: 5 s per DB statement (`c.Context()` + timeout) and 15 s for the
  Gemini call. Gemini runs **outside** the replace-set Tx: an AI timeout is
  `AI_FAILED`, never `DB_UNAVAILABLE`, and never a half-written pick set.
- Roles: the action is available wherever the report's mission picker is
  available (FAS own groups; ADMIN own school; SA active school). FAS touching
  a foreign child → 200 `NOT_OWNER`; non-member child → 200 `NOT_FOUND` (the
  existing per-child-per-topic `P` membership gate, checked first).
- Status rule (decision 75): writable in OPENED and FINISHED; DRAFT → 200
  `SESSION_LOCKED`, enforced by the same pre-read and in-Tx `FOR UPDATE`
  re-read as `PUT P/missions`.
- i18n: all new user-facing strings live under `reports.missionsAi*` in the
  `session` namespace (the namespace `MissionPanel` already uses), ID + EN;
  error messages reuse `errors.*` in the `common` namespace. Report CONTENT
  stays Indonesian-only.
- Test bar: ≥90% business logic / components, 100% critical paths; build,
  lint, `go vet`/`gofmt`, `tsc --noEmit`, and `oxlint` stay green.

## 5. Locked decisions (user, 2026-11-29 — decisions 76–86)

| # | Topic | Decision |
|---|-------|----------|
| 76 | Trigger & scope | On the report page for one child in one session topic, an explicit action asks Gemini to select up to 4 missions. The endpoint is non-streaming. |
| 77 | Endpoint & headers | `POST /api/sessions/:sid/topics/:stid/children/:cid/missions/suggest`; Bearer + `X-School-ID` + `X-Idempotency-Key`; no body fields (client sends `{}`). |
| 78 | Candidate restriction | Only missions of the session's CURRENT program AND linked to the session topic's master topic are eligible (intersection, school-scoped). |
| 79 | AI context | Supply program name, topic name, child name + age, per-activity context from the existing 1–4 star values using the BB/MB/BSH/BSB level labels, and all candidate mission IDs + names. |
| 80 | AI output | Strict JSON array `[{"id":12,"probability":85},...]`; `probability` is an independent integer 0–100; at most 4 entries. No prose, no markdown fence. |
| 81 | Server post-processing | Validate returned IDs against the candidate set, dedupe, sort by `probability` DESC then `mission_id` ASC, truncate to 4, and resolve names from the live bank. |
| 82 | Persistence | Auto-save with the same replace-set rules as `PUT P/missions` (one Tx, ≤4, OPENED/FINISHED, DRAFT → `SESSION_LOCKED`). An AI failure never writes. |
| 83 | Modal | Show each selected mission name and probability percentage; the picks remain editable through the existing picker. |
| 84 | Prompt layout | Move narrative prompts to `prompts/narrative/{system,user}.md`; add `prompts/mission-selection/{system,user}.md`. Both are rendered from files, never inlined. |
| 85 | Response | `{data:{missions:[{mission_id,name,probability}], model:string|null, generated_at:string}}`; `missions` ≤4, sorted probability DESC then mission_id ASC. |
| 86 | Errors & realtime | HTTP 200 envelopes with existing codes only: `VALIDATION`, `NOT_FOUND`, `NOT_OWNER`, `SESSION_LOCKED`, `CHILD_INACTIVE`, `AI_FAILED`, `MISSION_LIMIT`, `DB_UNAVAILABLE`. An empty candidate bank deliberately reuses `VALIDATION` (no new code). After commit publish `mission-pick.changed` (auth) and public `report.changed`; no new event name. AI failures keep existing picks. |

Decisions 76–86 are recorded in `docs/spec/SPEC-INDEX.md`; the normative
feature/flow/error/acceptance wording lives in `03 F-18`, `04 FL-18`, `06§5`,
and `08`.

## 6. API contract

| Item | Value |
|------|-------|
| Method / path | `POST /api/sessions/:sid/topics/:stid/children/:cid/missions/suggest` |
| Guard | authenticated; role as the report picker (FAS own groups, ADMIN own school, SA active school) |
| Headers | `Authorization: Bearer <access>`, `X-School-ID`, `X-Idempotency-Key` |
| Body | none; client sends `{}` |
| Transport | HTTP 200 envelope, non-streaming |
| Side effect | replace-set save of the child+topic mission picks (same Tx as `PUT P/missions`) |
| After commit | `mission-pick.changed` (auth scope) + public `report.changed`, same pair as a manual pick replace |

Success:

```json
{
  "data": {
    "missions": [
      { "mission_id": 12, "name": "Misi contoh", "probability": 85 },
      { "mission_id": 7, "name": "Misi lain", "probability": 85 }
    ],
    "model": "gemini-3.5-flash",
    "generated_at": "2026-11-29T10:00:00Z"
  }
}
```

Ordering is total: `probability` DESC, then `mission_id` ASC for ties (as in
the example). `model` is `null` when the Gemini response does not identify a
model. `generated_at` is an RFC3339 UTC timestamp of generation.

Business failure (all HTTP 200):

```json
{ "error": { "code": "AI_FAILED", "message": "..." } }
```

## 7. Data flow

1. **Request.** The report page's action POSTs `{}` with the three headers.
2. **Gates (in order).** keyauth → role → school guard → `session_members`
   membership (`NOT_FOUND`; FAS foreign → `NOT_OWNER`) → topic linkage →
   child-active (`CHILD_INACTIVE`) → status pre-read (`SESSION_LOCKED` on DRAFT).
3. **Candidate query.** Missions are selected where `school_id` = request
   school, the mission belongs to the session's CURRENT program, and a
   `mission_topics` row links the mission to the master topic of the session
   topic (`:stid`). Zero rows → 200 `VALIDATION` (**deliberate reuse of the
   existing code**); Gemini is not called and nothing is written.
4. **Context assembly.** Program name, topic name, child name + age, and each
   activity's existing 1–4 star value mapped to its BB/MB/BSH/BSB level label,
   plus every candidate's ID + name. Render
   `prompts/mission-selection/{system,user}.md` with `strings.Replace`
   (no HTML-escape).
5. **AI call.** `generateContent` (15 s, same Gemini boundary as narrative).
   Gemini failure/timeout → 200 `AI_FAILED`.
6. **Strict parse.** The response text must be exactly a JSON array of objects
   `{id, probability}` with integer IDs and integer probabilities 0–100.
   Prose, fences, wrong types, or out-of-range values → 200 `AI_FAILED`
   (no save, no publish, existing picks untouched).
7. **Server normalisation.** Drop IDs not in the candidate set, dedupe by
   mission ID, sort by probability DESC then mission_id ASC, truncate to 4,
   resolve each name from the live bank. If no valid candidate remains → 200
   `VALIDATION`. More than four AI results is **not** `MISSION_LIMIT`: the
   server truncates. (`MISSION_LIMIT` stays in the allowed code set because it
   is the code for the manual 5th pick on `PUT P/missions`.)
8. **Shared replace-set save.** One Tx, with the in-Tx `FOR UPDATE` status
   re-read: replace the child+topic pick rows exactly as `PUT P/missions`
   does. A status that left the writable set rolls the Tx back → 200
   `SESSION_LOCKED`; a DB failure → 200 `DB_UNAVAILABLE`.
9. **Dual publish.** After commit, publish `mission-pick.changed` on the
   authenticated stream and public `report.changed` for that child+session.
   Best-effort: a publish failure never fails the mutation. No new event name.
10. **Modal.** The API response is shown as a modal listing name + probability
    % per pick. The picks are already saved; closing the modal changes nothing
    and the normal mission picker remains usable.

```mermaid
sequenceDiagram
    actor U as User (FAS/ADMIN/SA)
    participant F as Report page (React)
    participant A as API (Fiber v3)
    participant DB as MariaDB
    participant G as Gemini
    participant S as SSE hub
    participant P as Parent report (public)

    U->>F: click "Suggest missions (AI)"
    F->>A: POST .../missions/suggest (Bearer + X-School-ID + X-Idempotency-Key, {})
    A->>A: keyauth → RequireRole → school guard
    A->>DB: membership + topic linkage + child-active + status gates
    DB-->>A: OK (else NOT_FOUND / NOT_OWNER / CHILD_INACTIVE / SESSION_LOCKED)
    A->>DB: candidates = program match ∩ mission_topics(topic master), school-scoped
    DB-->>A: candidate rows
    alt zero candidates
        A-->>F: 200 {error:{code:VALIDATION}}
    else candidates present
        A->>DB: program/topic/child names + per-activity stars (BB/MB/BSH/BSB)
        A->>A: render prompts/mission-selection/{system,user}.md
        A->>G: generateContent (15 s)
        alt transport error / timeout
            G-->>A: error
            A-->>F: 200 {error:{code:AI_FAILED}} (old picks kept, no publish)
        else text returned
            G-->>A: JSON array text
            A->>A: strict parse + validate IDs + dedupe + sort + truncate 4 + resolve names
            alt parse/out-of-range failure or no valid candidate
                A-->>F: 200 {error:{code:AI_FAILED or VALIDATION}}
            else valid set
                A->>DB: Tx replace-set (+ in-Tx FOR UPDATE status re-read)
                DB-->>A: committed (else SESSION_LOCKED / DB_UNAVAILABLE)
                A->>S: publish mission-pick.changed (auth)
                A->>S: publish report.changed (public)
                A-->>F: 200 {data:{missions, model, generated_at}}
                F->>U: modal: name + probability %, picks editable
                S-->>F: mission-pick.changed → refetch GET P/missions
                S-->>P: report.changed → refetch GET /public/report?token=
            end
        end
    end
```

## 8. Wire shapes (de-facto contract)

Pinned Go structs / TS types in the implementing slices are the contract for
this change; no separate contract document exists. The wire fields are:

```ts
type SuggestedMission = {
  mission_id: number;
  name: string;
  probability: number; // integer 0-100
};

type SuggestMissionsData = {
  missions: SuggestedMission[]; // max 4, probability DESC then mission_id ASC
  model: string | null;
  generated_at: string; // RFC3339 UTC
};
```

Gemini prompt output (model-facing, parsed strictly):

```json
[{"id":12,"probability":85},{"id":7,"probability":85}]
```

`id` is a candidate `missions.id`; `probability` is independent of the other
entries — the server does not normalise or renormalise the values.

## 9. Error handling

All codes below already exist in `06§1`; this feature adds rows to `06§5` only,
never a new taxonomy entry.

| Situation | Code | Effect on picks |
|---|---|---|
| Empty candidate bank (no matching program+topic missions) | `VALIDATION` | unchanged; no Gemini call; no publish |
| Gemini down / timeout / limit | `AI_FAILED` | unchanged; retry is a new request |
| Malformed model output (prose, fence, wrong types, out-of-range probability) | `AI_FAILED` | unchanged |
| All returned IDs unknown / none survive validation | `VALIDATION` | unchanged |
| Unknown IDs mixed with valid IDs | none — unknown IDs dropped | surviving valid subset saved |
| More than 4 returned entries | none — server truncates after sort | top 4 saved |
| DRAFT session (pre-read or in-Tx re-read) | `SESSION_LOCKED` | unchanged; Tx rolled back |
| Inactive child | `CHILD_INACTIVE` | unchanged |
| Non-member child / foreign FAS child / wrong topic link | `NOT_FOUND` / `NOT_OWNER` | unchanged |
| DB failure during candidate query or replace-set | `DB_UNAVAILABLE` | unchanged; Tx rolled back |

`MISSION_LIMIT` is allowed on this route by the frozen code set but is not
emitted by the suggest path (the ≤4 rule is applied by truncation, not by a
limit error). **An AI failure always keeps the existing picks** — the replace
set runs only after a strict parse succeeds. A failed route never publishes.

## 10. Prompt file organization

- Existing narrative prompts move: `backend/prompts/narrative/system.md` and
  `backend/prompts/narrative/user.md` (system file has no placeholders,
  decision 63; user file keeps `{{ChildName}}`, `{{ChildAge}}`,
  `{{SessionName}}`, `{{TopicName}}`, `{{SessionDate}}`, `{{Assessments}}`).
- New prompts: `backend/prompts/mission-selection/system.md` (system
  instruction: strict JSON array only, ≤4 IDs from the supplied candidate
  list, probability integer 0–100, independent scores) and
  `backend/prompts/mission-selection/user.md` (variables for program name,
  topic name, child name, child age, per-activity star/level context, and the
  candidate ID+name list).
- Render with `{{Var}}` `strings.Replace`, no HTML-escaping — the same mechanism
  as narrative. System instructions are pasted verbatim (no substitutions).
- No schema/migration changes. The layout change is a file move only, so every
  reference in Go, tests, and docs must move in lockstep (`03 F-11`, `04 FL-12`,
  `05§4`, `07 Change 6`).

## 11. Testing strategy

**Backend (co-located Go tests + `-tags=integration` sqlmock/Fiber `app.Test`):**

- Strict parse: valid array; prose/fence; wrong types; missing keys; negative /
  >100 / non-integer probability → `AI_FAILED`.
- Normalisation: unknown IDs dropped; duplicates deduped; probability DESC with
  mission_id ASC tie-break; more than 4 truncated to 4; names resolved from the
  live bank; all-unknown → `VALIDATION`.
- Candidate query: mission of another program excluded; mission not linked to
  the topic's master topic excluded; cross-school mission excluded; empty bank
  → `VALIDATION` with no Gemini call (assert call count).
- Gates: non-member → `NOT_FOUND`; FAS foreign → `NOT_OWNER`; inactive child →
  `CHILD_INACTIVE`; DRAFT → `SESSION_LOCKED` both on the pre-read and via the
  in-Tx re-read; OPENED and FINISHED succeed.
- AI failure / timeout → `AI_FAILED`, DB replace-set NOT executed, old picks and
  event ring unchanged (assert zero publish).
- DB failure on save → `DB_UNAVAILABLE`, Tx rolled back.
- Idempotency: same key replay returns the original envelope without a second
  Gemini call or a second replace-set.
- Dual publish asserted after commit: `mission-pick.changed` (auth) +
  public `report.changed`; no other/new event name.

**Frontend (Vitest + MSW):**

- Action present on the report page; POST sends `{}` and all three headers.
- Success opens a modal listing each name and probability %; ordering matches
  the response; `model:null` renders without a model label.
- After success the ordinary mission picker still edits the saved picks
  (`PUT P/missions`); closing the modal does not revert or re-save.
- `VALIDATION`, `AI_FAILED`, `SESSION_LOCKED`, `CHILD_INACTIVE`, `NOT_OWNER`,
  `NOT_FOUND`, `DB_UNAVAILABLE` envelopes surface via the standard endpoint
  feedback notification with no modal and no optimistic pick change.
- SSE signals trigger `GET P/missions` refetch; no polling; no new event name in
  the stream catalogue parity tests.
- i18n ID/EN key parity holds for the new copy.

## 12. File inventory

**Documentation (this slice):**

- New: `docs/superpowers/specs/2026-11-29-ai-mission-selection-design.md`.
- Updated minimally: `docs/spec/02-ARCHITECTURE.md` (route table §2b, §2c note),
  `03-FEATURES.md` (F-18), `04-FLOWS.md` (FL-18),
  `05-DATA.md` (prompt folder note), `06-ERRORS-AND-EDGE-CASES.md` (§5 edges),
  `07-BEFORE-AFTER.md` (Change 20), `08-ACCEPTANCE-CRITERIA.md` (criteria),
  `SPEC-INDEX.md` (index rows + decisions 76–86).

**Implementation slices (owned by backend/frontend agents, not this doc):**

- Backend: new suggest handler + candidate query in the missions slice, route
  mount in `cmd/api/main.go`, Gemini helper in `ai.go`, shared replace-set
  helper, prompt files under `backend/prompts/`.
- Frontend: report-page action + result modal, API client method, i18n copy,
  CSS, co-located tests.

## 13. Open questions

None. All product decisions are locked (76–86); implementation details are
covered by the frozen contract above.
