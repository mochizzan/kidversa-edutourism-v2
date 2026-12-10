# 05 — Data

## [PEMBARUAN 2026-12-10] Assessment level scale 0-3 (menggantikan bintang 1-4)

> **Current-state override.** `assessments.stars` has been RENAMED to
> `assessments.level` (`TINYINT UNSIGNED NOT NULL`, `CHECK (level BETWEEN 0 AND 3)`)
> by migration `0007_assessment_level.sql`; historic rows were remapped
> `1->0, 2->1, 3->2, 4->3`. Levels: `0 = Belum` (Not yet started), `1 = Mulai`
> (Beginning), `2 = Bisa` (Competent), `3 = Mandiri` (Independent). Level 0 is an
> explicit stored value. Wire shapes use `level` (request `{level, note}`,
> `assessmentJSON`, `reportOutcome`, progress-matrix `assessed`, analytics
> `level_distribution: [{level,count}]` and `avg_level`) in place of every
> `stars` / `starred` / `avg_stars` key. Completion stays presence-based: any
> saved level, including 0, counts as assessed. The UI uses a highlighter-coded
> 0-3 radio group (`LevelInput`) and report chips (red / yellow / green / blue);
> BB/MB/BSH/BSB are retired. Star-based statements in the historical sections
> below describe the pre-2026-12-10 system and are kept only for traceability.


Status: DRAFT (2026-10-12; audit spek 5 dimensi selesai; pembaruan konsistensi + notifikasi antd terpasang)

## [PEMBARUAN 2026-11-29] AI-assisted mission selection

> Penanda pembaruan: **tanpa perubahan skema** — hanya restrukturisasi folder
> prompt dan pemakaian ulang Tx replace-set misi yang sudah ada (F-18,
> keputusan 76–86). Rincian:
> `docs/superpowers/specs/2026-11-29-ai-mission-selection-design.md`.

## [PEMBARUAN 2026-10-12] Audit spek 5 dimensi — konsistensi + notifikasi antd

> Penanda pembaruan: hasil audit 5 dimensi paralel (scope & acceptance,
> tech stack & arsitektur, fitur & flows, data & error, indeks & pola)
> per 2026-10-12. Perbaikan kontradiksi/keambiguan diterapkan langsung di
> teks terkait; ketentuan BARU = notifikasi antd `notification` untuk
> hasil aksi user (keputusan 46 — normatif di `02§3`, `03 F-17`, `08`)
> + keputusan 47–50 (route readiness kanonik, persetujuan `oxlint`,
> buku audit §4 non-binding, `DESIGN.md` non-binding). Rincian:
> `07` Change 18 + section indeks pembaruan di `SPEC-INDEX.md`.

## [PEMBARUAN 2026-10-12] Penutupan butir audit §4 — keputusan 51–72

> Penanda pembaruan: 22 butir
> `docs/audit/2026-10-11-spec-codebase-sync-audit.md` §4 dijawab user
> (2026-10-12) dan dikunci sebagai keputusan 51–72 (lihat `SPEC-INDEX`).
> Relevan berkas ini: purge reset-code saat reveal pertama (51); CHECK
> jam sesi both-or-neither (61); snaps misi = riwayat (56); catatan
> backup manual MVP (71). Rincian: `07` Change 19 + section indeks
> pembaruan di `SPEC-INDEX.md`.

## [PEMBARUAN 2026-10-11] Ketentuan Upload Baru

> Penanda pembaruan: seluruh perubahan ketentuan upload per 2026-10-11
> ditandai heading `[PEMBARUAN 2026-10-11]` agar mudah ditemukan.
> Ketentuan upload lama di berkas ini (≤2 MB untuk badge/frame, ≤10 MB
> untuk foto, validasi mime/ukuran server-side) DICABUT dan DIGANTIKAN
> ketentuan di bawah ini.

- **Ukuran maksimum: 50 MB** per berkas yang di-upload (foto, badge
  program/topik, frame).
- **Validasi: client side validation only** — pemeriksaan format dan
  ukuran dilakukan client sebelum file dikirim; server TIDAK melakukan
  validasi ukuran/format (tanpa hard cap server-side, tanpa server mime
  sniff untuk validasi).
- **Format yang diizinkan: jpg, jpeg, png, webp** (case-insensitive);
  format lain (termasuk ico) ditolak client sebelum pengiriman.

## 1. Principles (binding)

- Zero FK constraints: every reference is a loose `BIGINT UNSIGNED`,
  enforced in app code. Domain CHECKs (badge both-or-neither, age range,
  level 0–3, end>start) live in DDL as documented in §2 AND are
  re-validated in `validate.go` (defence in depth; API returns 200
  `VALIDATION` before the DB ever rejects). Snapshots/duplication over
  normalisation.
- Every domain, link, and snapshot row carries `school_id NOT NULL`
  and every school-scoped list-driving query filters by it (exception:
  the school-0 unscoped SA READs explicitly allowed by the `02§2`
  clarifier — every WRITE stays school-guarded) (+ a school-leading INDEX on
  each table — see `INDEX` lines in §2, which are normative: where a
  table's §2 line omits the school INDEX, the migration MUST still add
  `INDEX(school_id, …)`); exceptions: `schools`, `migrations`
  (no school column). Nullable-school tables (SA rows): `users`,
  `refresh_tokens`, `reset_tokens` (`users.school_id` NULL for SA).
- `id BIGINT UNSIGNED AUTO_INCREMENT` PK on all entity tables
  (incl. `session_topics`, `session_activities`, `session_groups`,
  `photos`, which keep a surrogate id despite being snapshot-value rows).
  True composite PKs (no surrogate id): `mission_topics`
  PK(mission_id,topic_id), `frame_programs` PK(frame_id,program_id),
  `report_missions` PK(session_id,session_topic_id,child_id,mission_id).
  Uniqueness-without-PK (surrogate-less UNIQUE, enforced in DDL + Tx):
  `session_members` UNIQUE(child_id,session_id),
  `assessments` UNIQUE(session_activity_id,child_id),
  `narratives` UNIQUE(session_id,session_topic_id,child_id),
  `idempotency_keys` UNIQUE(school_id,route,idem_key) (school-scoped —
  same key+route in another school is a distinct row, never a replay),
  active `public_links` uniqueness enforced by app Tx (revoke-old +
  insert-new in one Tx; NO filtered-UNIQUE DDL — MariaDB 12.3 has no
  `UNIQUE … WHERE` syntax), single-candidate via `candidate_slot`
  generated UNIQUE (see `photos`). `utf8mb4` (`utf8mb4_unicode_ci`); UTC datetimes; `created_at` default
  `CURRENT_TIMESTAMP`, `updated_at` on-update where mutated.
- PII (names/WA/email) unencrypted at rest for MVP (documented).
  Reset `code_plain` is the only sensitive plaintext: revealed once
  (audited) or revoked, purged on use/expiry.

## 2. Entities & fields

`schools`: id, school_name* `VARCHAR(200) NOT NULL` (NOT unique —
duplicate school names are allowed; indexed `idx_schools_school_name`,
no global UNIQUE), country* `VARCHAR(100) NOT NULL DEFAULT 'Indonesia'`
after school_name, city `VARCHAR(100) NULL` after country,
`is_active BOOL DEFAULT TRUE`, created_at. The old `type` column is
removed. Seed (idempotent SQL seed): (`Kidversa`, `Indonesia`, `NULL`,
active).

`users`: id, school_id NULLABLE+INDEX (SA NULL), name* `VARCHAR(160)`,
email* `VARCHAR(320)` UNIQUE GLOBAL, wa_number `VARCHAR(20)` NULL,
password_hash* `VARCHAR(255)`, role* ENUM(SA,ADMIN,FASILITATOR),
decision* ENUM(PENDING,APPROVED,REJECTED) DEFAULT PENDING,
`is_active BOOL DEFAULT FALSE`, created_at.
`INDEX(school_id,role,decision,is_active)`.
Semantics: register sets (PENDING,false). Approve sets (APPROVED,true).
Reject sets (REJECTED,false) — row retained, never shown as pending.
Deactivate sets is_active=false (decision untouched); reactivate sets true.
Pending list = `decision=PENDING`. Login requires
decision=APPROVED AND is_active=true (else 200 `ACCOUNT_INACTIVE`).

`refresh_tokens`: id, school_id NULLABLE+INDEX (NULL for SA sessions —
SA `users.school_id` is NULL), user_id* (loose)+INDEX,
jti* `VARCHAR(64)` UNIQUE, expires_at* (7 d), revoked_at NULL,
created_at. Rotation = insert new + revoke old in one Tx.

`reset_tokens`: id, school_id NULLABLE+INDEX (NULL for SA rows — SA has no
school; ADMIN scope = own-school rows, SA sees all), user_id* (loose)+INDEX,
`code_hash CHAR(64)*`, `code_plain VARCHAR(16)` NULL (cleared on
use/revoke/expiry/FIRST-REVEAL — the audited reveal returns it once
then purges immediately, single-shot self-destruct, decision 51),
expires_at* (15 min), used_at NULL, revoked_at NULL,
revealed_at NULL, revealed_by NULL (loose user id), `mail_failed` BOOL
DEFAULT FALSE (TRUE = SMTP send failed during forgot — surfaces in the
reset dashboard as `mail_failed:true`, the 200-`MAIL_FAILED` signal the
admin acts on), created_at.
Dashboard shows `code_masked = "***"+RIGHT(code_plain,2)` (never the full
code except the single audited reveal; after the first-reveal purge
`code_plain` is NULL and the item shows plain `"***"` — decision 51). Paged list item (`GET /api/reset-tokens`):
`{id, code_masked, expires_at, seconds_left, revoked, mail_failed,
user:{id,name,email}}` — unified with 02§2b/03 F-01/04 FL-03 (2026-10-11);
`mail_failed` is the SMTP-failure signal field, `revoked` derives from
`revoked_at`. `INDEX(expires_at)`, `INDEX(user_id,expires_at)`.
Purge by hourly janitor + sweep on access.

`programs`: id, school_id*+INDEX, name* `VARCHAR(200)`, description TEXT
NULL, badge_name `VARCHAR(200)` NULL, badge_image_path `VARCHAR(512)`
NULL (`CHECK`: both NULL or both NOT NULL), `is_active DEFAULT TRUE`,
created_at. `INDEX(school_id,is_active)`.

`topics`: id, school_id*, program_id* (loose)+INDEX, program_name_snap*
`VARCHAR(200)`, name*, description NULL, sort_order INT DEFAULT 0,
badge pair (same CHECK), is_active, created_at.
`INDEX(school_id,program_id,sort_order)`.

`activities`: id, school_id*, program_id* + topic_id* (loose)+INDEX,
program/topic_name_snap*, name*, indicator TEXT NULL, sort_order,
created_at. `INDEX(school_id,topic_id,sort_order)`.

`missions`: id, school_id*, program_id* (loose), program_name_snap*,
name*, created_at. A mission is its name only — the former `body`
column was dropped by migration `0005` (2026-11-24).
`mission_topics(mission_id*, topic_id*, topic_name_snap*, school_id*)`
PK(mission_id,topic_id), `INDEX(topic_id)`.

`frames`: id, school_id*, image_path* `VARCHAR(512)`, name*
`VARCHAR(200)`, created_at. `frame_programs(frame_id*, program_id*,
program_name_snap*, school_id*)` PK(frame_id,program_id).

`children`: id, school_id*+INDEX, name*, age* `TINYINT UNSIGNED`
(`CHECK 1-15`), age_confirmed* `BOOL DEFAULT FALSE`
(`CHECK(age<=10 OR age_confirmed=TRUE)`), school `VARCHAR(200)` — a
separate free-text child-school field (wire key `school`, NOT the school
entity's `school_name`); optional on create, defaulted to the latest
active school's `school_name` (VALIDATION if none active),
mother_name*, mother_wa* `VARCHAR(20)` (`+62…`), father_name,
father_wa `VARCHAR(20)` NULL, guardian_name NULL, `is_active DEFAULT
TRUE`, created_at. `INDEX(school_id,is_active)`.

`sessions`: id, school_id*+INDEX, program_id* (loose),
program_name_snap*, name*, description NULL, date* DATE,
start_time/end_time TIME NULL (CHECK both-or-neither — decision 61:
`(start_time IS NULL AND end_time IS NULL) OR (start_time IS NOT NULL
AND end_time IS NOT NULL AND end_time>start_time)`; one without the
other also rejected at API level, 200 `VALIDATION`; DDL enforcement
rides the migration update), location*,
status* ENUM(DRAFT,OPENED,FINISHED) DEFAULT DRAFT,
created_by (loose, NULL=deleted), created_at.
`INDEX(school_id,status,date)`. No CANCELED value exists.

`session_topics`: id, school_id*, session_id*+INDEX, topic_id* (loose),
topic_name_snap*, sort_order, badge_name_snap NULL, badge_image_snap
NULL. `INDEX(session_id,sort_order)`.

`session_activities`: id, school_id*, session_id*+INDEX,
session_topic_id*+INDEX, activity_id* (loose), activity_name_snap*,
indicator_snap NULL, sort_order. `INDEX(session_topic_id,sort_order)`.

`session_groups`: id, school_id*, session_id*+INDEX, name*,
facilitator_id NULL (loose; NULL = missing → assessment blocked),
facilitator_name_snap*.

`session_members`: session_id*, group_id*+INDEX, child_id*,
child_name_snap*, school_id*, `UNIQUE(child_id,session_id)`,
`INDEX(session_id,group_id)`.

`assessments`: session_id*, session_activity_id* (loose),
child_id*, school_id*, level* `TINYINT CHECK 0–3`, note TEXT NULL,
activity_name_snap*, child_name_snap*, assessor_id (loose, NULL kept),
updated_at. `UNIQUE(session_activity_id,child_id)`,
`INDEX(session_id,child_id)`. Upsert atomic; LWW accepted.

`photos`: id, school_id*, session_id*+INDEX, session_topic_id*+INDEX,
child_id*+INDEX, child_name_snap*, path* `VARCHAR(512)` (relative),
frame_id NULL (loose), is_candidate* `BOOL DEFAULT FALSE`, file_size INT,
mime `VARCHAR(64)`, created_by (loose), created_at, file_ready*
`BOOL DEFAULT TRUE` (single upload inserts TRUE — file already durable;
copy-data inserts FALSE, flips TRUE per file via single-row UPDATE after
each `io.Copy` lands (non-transactional, idempotent);
`GET P/photos` and public gallery serve ONLY `file_ready=TRUE` rows, so
a crash between copy-commit and copy leaves rows that are INVISIBLE,
never fake gallery bytes; FALSE rows NEVER surface as `PHOTO_MISSING`
(`PHOTO_MISSING` = ONLY `file_ready=TRUE` rows whose file is gone —
see 06 E29); FALSE rows stuck >24 h are deleted row+files by the janitor
— see §5). Count-10 counts ALL rows regardless of `file_ready`
(conservative — invisible pending rows still hold quota, prevents
overcommit under concurrent copy); scoped predicate below; >10 → 200
`PHOTO_LIMIT`). Copy-data NEVER copies `is_candidate` (always inserts
FALSE — candidate must be chosen explicitly in the target, so a pending
row can never block the target's candidate slot). Single-candidate
enforced by Tx
(`SELECT COUNT(*) FROM photos WHERE session_id=? AND session_topic_id=?
AND child_id=? FOR UPDATE` — scoped count, never global). Single-candidate enforced by Tx
clear+set AND DDL generated column (MariaDB partial-unique trick):
`candidate_slot VARCHAR(128) GENERATED ALWAYS AS
(IF(is_candidate=1, CONCAT(session_id,':',session_topic_id,':',child_id), NULL))
VIRTUAL NULL, UNIQUE(candidate_slot)` (multiple NULLs allowed, one non-NULL
per child+topic+session).

`narratives`: session_id*, session_topic_id*, child_id*, school_id*,
text* TEXT (≤50 words by template, not DB), model `VARCHAR(64)` NULL,
generated_at NULL, generated_by (loose). `UNIQUE(session_id,
session_topic_id,child_id)`. Upsert on success only.

`report_missions`: session_id*, session_topic_id*, child_id*,
mission_id* (loose), mission_name_snap*, school_id*.
PK(session_id,session_topic_id,child_id,mission_id).
Replace-set in one Tx; app + `CHECK`-via-count (≤4 → else
`MISSION_LIMIT`). The snap is HISTORY-ONLY as of decision 56 — the
report render resolves the mission name LIVE from the bank. The former
`mission_body_snap` was dropped by migration `0005` (2026-11-24).

`consent_links`: id, school_id*, session_id* (its index IS the leading
column of the `UNIQUE(session_id,child_id)` below — no separate KEY
needed), child_id*+INDEX,
token* `CHAR(64)` UNIQUE, status* ENUM(PENDING,SETUJU,DITOLAK) DEFAULT
PENDING, respondent_name `VARCHAR(160)` NULL, responded_at NULL,
created_at. `UNIQUE(session_id,child_id)` (one link per child+session).

`public_links`: id, school_id*, session_id*+INDEX, session_topic_id*,
child_id*+INDEX, kind* ENUM(REPORT,GALLERY), token* `CHAR(64)` UNIQUE,
revoked_at NULL, created_at. Active-link uniqueness enforced by app Tx
(regenerate = revoke old + insert new in one Tx; NO filtered-UNIQUE DDL —
MariaDB 12.3 has no `UNIQUE … WHERE` syntax).

`wa_outbox`: id, school_id*+INDEX, kind* ENUM(REPORT,CONSENT),
target_wa* `VARCHAR(20)`, payload_ref* `VARCHAR(512)` (report URL or
consent URL — never file bytes), status* ENUM(SENT,FAILED)
(no QUEUED value), message_id `VARCHAR(128)` NULL, error TEXT NULL,
idem_key `VARCHAR(64)` NULL+INDEX, created_at.
`INDEX(status,created_at)`, `INDEX(school_id,created_at)`. Retention 90 d.

`idempotency_keys`: route* `VARCHAR(200)`, idem_key* `VARCHAR(64)`,
school_id*, response JSON MEDIUMTEXT, created_at,
`UNIQUE(school_id,route,idem_key)`, purge >24 h.

## 3. Request/response shapes (canonical; all HTTP 200)

- Envelopes: success `{data:…}` (+ paged lists `{data:[…],
  meta:{page,per_page,total}}` — decision 25, binding server-side pure:
  scope/filter/sort/search/pagination ALL server-side; defaults `page=1,
  per_page=20`; allowed `per_page` 20/50/100/1000, max 1000; client page-size
  selector offers 20/50/100/1000. Canonical list keys: `page`, `per_page`,
  `q` (case-insensitive substring; applied on ALL paged list GETs — 02§2b governs, decision 43), `sort`, `dir`
  (`asc|desc`) + the route's stated equality filters; `GET /api/schools`
  additionally accepts `?is_active=true|false` (invalid → 200
  `VALIDATION`; decision 31); any other query key
  is ignored; invalid `page`/`per_page`/`sort`/`dir`/filter values → 200
  `VALIDATION`. Default sort `id ASC` (`id ASC` always appended as final
  tiebreak) except: topics/activities (+ session copies) default
  `sort_order ASC`; photos default `created_at ASC`; sessions default
  `date DESC`; copy-candidates fixed FINISHED-first then date DESC
  (full-array, not pageable). Sort allowlist per list: schools/users/
  programs/missions/frames/children `id|name|created_at` (+ users `email`);
  topics/activities `sort_order|name|id`; sessions
  `id|name|date|status|created_at`; consents `id|child_name|status|
  responded_at`; reset-tokens `id|expires_at|created_at`. The `consents`
  allowlist covers BOTH consent lists identically
  (`GET /api/sessions/:sid/consents?status=` and
  `GET /api/consents?session_id=&child_id=` — same keys, same defaults).
  Paged lists (meta
  REQUIRED): schools, users, programs, topics, activities, missions,
  frames, children, sessions, session-consents, consents, reset-tokens.
  Full/singleton (no meta, bounded scope): session detail (topics+groups ONE
  response), `P/assessments`, `P/photos` (≤10), narrative, mission picks,
  report, readiness, progress + reports matrices, public-links,
  copy-candidates, `pending-count`, `wa/status`, dashboard aggregates,
  public JSON, `GET /api/auth/schools` picker. `wa_outbox` has no list
  route (retention only);
  business failure
  `{error:{code,message}}`; unhandled → HTTP 500
  `{error:{code:"INTERNAL",message:"…"}}`.
- Auth: login req `{email,password}` → `{data:{access, user:{…},
  school:{…}}}` + cookie (`access` = access JWT string, stored
  memory-only by the client). Register/forgot/reset as in FL-01..03.
- Session create req `{program_id,name,description,date,start_time?,
  end_time?,location,groups:[{name,facilitator_id,child_ids[]}]}` →
  `{data:{session_id}}`.
- Assessment req `{level:0-3, note?}` (PUT, per activity).
- Copy candidates → `{data:[{session_id, session_name, session_date,
  status, counts:{assessments, narratives, missions, photos}}]}` (ordered
  FINISHED-first then latest date). Copy execute req
  `{source_session_id}` → `{data:{copied:{assessments, narratives,
  missions, photos}, skipped:{assessments, narratives, missions,
  photos}}}` (counts per category).
- WA status → `{data:{connected, session, checked_at}}` (200 always;
  unreachable → `{connected:false}`; `connected` = the session is `ready`).
- WA session [SA-only] → `{data:{connected, status, session, phone,
  qr_code, last_error, checked_at}}`; `status` is OpenWA's raw status or
  the synthetic `"unreachable"` / `"missing"`; `last_error` is OpenWA's
  own field only (never a Go transport error). `POST
  /api/wa/session/start` returns the same payload after a permitted start;
  `POST /api/wa/session/logout` returns it after unlinking the phone (OpenWA
  `400`/`409` are treated as an idempotent success).
- WA single send (`POST P/send-report`) → 200 `{data:{status:"SENT"|
  FAILED", message_id?, code?}}`. SINGLE-SEND IS NEVER a top-level
  `{error}`: the per-item status is returned INSIDE `data`, so an
  OpenWA failure is `{data:{status:"FAILED",code:"WA_FAILED",…}}`
  (identical per-item shape to a batch item — batch items return the
  same per-item status objects inside `data`).
- SSE signal frame (round 7, binding — `text/event-stream`, NOT an
  envelope): `id: <rev>\nevent: <name>\ndata: {"entity":"…",
  "entity_id":N, "rev":N, "school_id":N, "session_id":N|null,
  "action":"created|updated|deleted|…", "ts":"RFC3339"}\n\n`.
  `id` = `rev` string (monoton per school; drives `Last-Event-ID`).
  `data` NEVER carries names, notes, photos, tokens, codes, or bytes —
  only routing keys. Four full-value exceptions ONLY (small derived
  non-PII merged into `data`): `readiness.changed {complete}`,
  `pending.changed {pending}`, `wa.changed {connected}` (true = phone
  linked / session `ready`), public
  `consent.ack {decision}` (own decision only). Plus the non-PII
  `copy_available` hint on `member.changed` / `session.changed{created}`
  and routing keys `child_id`/`stid` (`stid` currently ratified on the
  `readiness.changed` exception per `02§2c`; still no names/notes/
  photos/tokens/codes/bytes).
  `auth.expiring` is a DIRECTED control frame with `{exp: RFC3339}`
  only (no `id`, no `rev`; 02§2c).
  Heartbeat = `: ping` comment (15 s). Terminal public frame:
  `link.revoked` (then close).
- Readiness `{data:{complete, missing:[{said,name}], badges:{topic,
  program}}}`. Report JSON = full ReportView content (profile, outcomes,
  narrative, missions, badges, candidate photo URL via `/uploads/…`,
  attestation = CURRENT group owner name at open time, fallback
  `facilitator_name_snap` if owner deleted — LIVE, user decision
  2026-10-08).

## 4. Transformations

- WA: strip non-digits → if starts `0`, replace leading `0` with `62`;
  else if starts `8`, prefix `62`; else if starts `62`, keep; else if starts
  `+`, strip `+` and apply above to remainder; else reject (`VALIDATION`).
  Stored `+62…` (8–15 digits after country code); `chatId = 62…@c.us`
  (strip `+`). Default country 62 applied server-side; the UI uses a
  plain WA number input with a `+62…` preview (no dial-code picker).
- Stars 1↔BB, 2↔MB, 3↔BSH, 4↔BSB (i18n labels; report stays ID).
- Prompts: `{{Var}}` via `strings.Replace` (no HTML-escaping);
  vars ChildName/ChildAge/SessionName/TopicName/SessionDate/Assessments.
- Prompt folder restructure (2026-11-29, F-18 — NO schema change): narrative
  files moved to `prompts/narrative/{system,user}.md`; new
  `prompts/mission-selection/{system,user}.md` supplies the system instruction
  and rendered variables (program/topic/child/levels/candidate ID+name list)
  for `POST P/missions/suggest`. No new table/column and no migration.
- WA text: `wa_report.md` / `wa_consent.md` + `PUBLIC_WEB_BASE_URL` +
  `/view/…?token=`.
- Photos: capture canvas 9:16 JPEG (frame fused); upload kept as-is
  (JPG/PNG/WebP).

## 5. Persistence & files

- MariaDB 12.3, pool `SetMaxOpenConns(10)` / `SetMaxIdleConns(10)` /
  `SetConnMaxLifetime(3*time.Minute)`, `c.Context()` + 5 s statement
  budget per op (15 s Gemini call, 10 s OpenWA call; narrative Tx runs
  Gemini OUTSIDE the DB Tx — DB write after AI returns, so a Gemini
  timeout yields `AI_FAILED`, never `DB_UNAVAILABLE`; only a DB-side
  stall yields `DB_UNAVAILABLE`).
- Migrations `NNNN_*.sql` in order at boot: acquire MySQL advisory
  `GET_LOCK('kidversa_migrate',30)`, apply missing versions into
  `migrations(version INT PRIMARY KEY, applied_at)`, `RELEASE_LOCK`;
  lock timeout/failure = refuse listen. `0001`–`0003` are immutable;
  `0004_school_rename.sql` renames `tenants` → `schools`, `name` →
  `school_name`, adds `country`/`city`, drops `type` and the old unique
  name index, and renames every `tenant_id` column/index to `school_id`.
  After migrations, single-statement idempotent SQL files in
  `backend/seeds/` (`0001_school.sql`, `0002_sa.sql`) are executed in
  filename order by `internal/seed.go`: the Kidversa school is inserted
  only when `schools` is empty, and the SA row is upserted by globally
  unique email with `IF(role = 'SA', …)` guards. Reruns never duplicate.
- In-process hourly janitor (single `time.Ticker` goroutine in `api`,
  NOT a separate service): purge expired/used `reset_tokens`, expired
  `refresh_tokens`, `idempotency_keys` older than 24 h, `wa_outbox` older
  than 90 d, `photos` rows stuck `file_ready=FALSE` older than 24 h
  (copy-crash residue — row + partial files deleted together),
  and orphan upload files (on disk but no DB row — orphan grace 1 h:
  files younger than 1 h are kept, honoring file-before-row upload
  ordering). Sweep
  failures only logged (`slog`), never crash boot.
- Uploads `<school_id>/<session_id>/<stid>/<child_id>/<rand32hex>.<ext>`
  (all numeric IDs, never names — stable on rename, no traversal;
  `<ext>` from the client-declared type: jpg/jpeg/png/webp, never original filename); badges
  badges `badges/<school_id>/<rand32hex>.<ext>`; frames `frames/<school_id>/<rand32hex>.<ext>`
  (school-di-LUAR, decision 33 — normative; NEW writes go to this layout
  while EXISTING school-di-dalam files stay put and keep serving — reads
  are path-agnostic, decision 45 / D-4; stance in §8);
  DB relative path only; static
  `Browse:false, Download:false, CacheDuration:10*time.Second`; nginx proxy.
  Upload caps (binding, Pembaruan 2026-10-11): ALL uploads (photos,
  program/topic badges, frames) JPG/JPEG/PNG/WebP ≤50 MB — CLIENT SIDE
  VALIDATION ONLY: the server does NOT validate size/format (no hard cap,
  no server-side mime sniff for validation); other formats (incl. ICO)
  are rejected client-side before send.
- Durable-file rule (round 7, binding): photo/frame/badge writes use
  temp-file + `fsync` + atomic rename; the row commit and the durable
  file form ONE visible step — never file-without-row ANNOUNCED, never a
  status/SSE signal before durability (`photo.changed` fires only after
  durability). Two orderings, both honest: (a) single upload — file
  durable FIRST, then one Tx inserts the row, then 200 + signal (no
  row-without-file window exists for the client); (b) copy-data — rows
  committed FIRST (Tx), `io.Copy` files AFTER commit, POST 200 withheld
  until files durable (same honesty bar as (a): the client never sees
  200 + signal with missing files; a crash between commit and copy
  leaves INVISIBLE `file_ready=FALSE` rows — never announced on SSE,
  never `PHOTO_MISSING` (that flag is ONLY for `file_ready=TRUE` rows
  whose file is gone — see 06 E29); stuck FALSE rows >24 h are deleted
  row+files by the janitor — see §5).
  Orphan temp/disk-without-row files (crash mid-write) are swept by the
  janitor and were NEVER announced on SSE (no fake status).
- Report bytes never persisted. Backups = MANUAL host copy of
  `data/mariadb + data/uploads + data/openwa` for MVP (non-atomic live
  copy; PITR out of scope; NO schedule/tool/restore-test in repo by
  design — automation + restore verification = post-MVP,
  decision 71).

## 6. Caching & sync

- No server cache. Client refetch rule (round 7, binding): refetch on
  SSE signal only — all pages; no blind poll, no data-age guard (the
  memo age rule is gone). Refresh-token whitelist and consent state are
  DB-backed (survive restart); limiter is in-process (restart reset
  accepted). Stream hub (`internal/stream.go`): in-memory fan-out per
  `(school, scope)` + ring 100 events / 5 min per school for
  `Last-Event-ID` replay — auth connections replay the UNION of their
  own school ring + the school-0 broadcast ring (stats/wa/reset
  broadcasts; LIVE fan-out delivers those broadcast frames to every
  authenticated connection — `02§2c` filter predicate); single `api`
  replica for MVP (no Redis).

## 7. Transactions & idempotency (binding SQL intent)

- Session create: `BEGIN;` eligibility + member Tx checks
  (`SELECT … FOR UPDATE` on child rows); copy snapshots; insert groups/
  members (`groups[]` OPTIONAL round 5 — zero groups allowed, Tx still
  commits snapshot only); `COMMIT` (rollback on violation). Idem-key replay short-circuits.
- Refresh rotation / reset-use (revoke ALL refresh + clear plain + stamp)
  / deactivate (inactive + revoke) / approve / candidate clear+set /
  consent first-wins (`UPDATE … WHERE status='PENDING'`) / mission
  replace-set / public regenerate (revoke old + insert new) / status
  transitions (`UPDATE … WHERE status=<expected>`): each one Tx.
  `POST P/missions/suggest` (F-18) reuses the SAME mission replace-set Tx;
  the Gemini call happens OUTSIDE it, so `AI_FAILED` writes nothing and
  leaves the existing picks intact.
- Assessment upsert / narrative upsert (success only): single-row atomic.
- Copy-data (round 6): ONE Tx per execution — matched assessment upserts
  (fill-empty) + narrative inserts (only-if-empty) + mission replace
  (only-if-zero-and-linked) + photo row inserts (only-if-target-zero,
  cap 10 counted in Tx); `io.Copy` disk files AFTER commit (orphan-swept
  on crash); POST 200 WITHHELD until copied files are durable (same
  honesty bar as photo upload — client never sees 200 + signal with
  missing files). Consent DITOLAK later → delete ALL photo rows + files
  for that child+session (original + copied; separate Tx + disk delete).
- Batch WA: NOT transactional — sequential sends, per-item Tx
  (outbox row + status), idem-key per request, resume = new request with
  new key for failed items only.
- Photo single upload: file durable FIRST (temp+fsync+rename), then ONE Tx
  inserts the row, then 200 + signal (no row-without-file window).
  Copy-data: rows committed FIRST (Tx), `io.Copy` files AFTER commit,
  POST 200 withheld until files durable (same honesty bar). Crash between
  copy-commit and copy leaves INVISIBLE `file_ready=FALSE` rows (never
  announced, never `PHOTO_MISSING` — see 06 E29); stuck >24 h deleted by
  the janitor; orphan
  disk-without-row files swept hourly.
- SSE publish (round 7, binding): every Tx above is followed (on COMMIT
  only, never on rollback) by `stream.Publish(school_id, frame)` in the
  same handler AFTER commit (+ after file durability for photo/copy
  paths). Publish is best-effort (`slog` on hub-full drop) and NEVER
  fails/retries the mutation. Guarded-transition losers (`STATE_CONFLICT`)
  publish nothing. Batch WA publishes ONE `report-link.changed` per
  session after the batch loop (not per item). `rev` is assigned by the
  hub (monoton per school; in-memory counter per school — restart resets
  the counter; the replay-gap detection makes clients full-refetch
  once).

## 8. File-storage layout & runtime data dirs (binding, decision 33)

Canonical relative upload paths under `UPLOAD_DIR` (default `/data/uploads`,
bindmounted from host `./data/uploads`), all filenames `<rand32hex>.<ext>`
(server-generated, never the original filename):

- Photos: `<school_id>/<session_id>/<stid>/<child_id>/<rand32hex>.<ext>`
- Program/topic badges: `badges/<school_id>/<rand32hex>.<ext>`
- Frames: `frames/<school_id>/<rand32hex>.<ext>`

Badges and frames are **school-di-luar** (decision 33, 2026-10-11): the
`badges/`/`frames/` segment precedes the school id. This supersedes all
earlier path wording, including the school-di-dalam wording in
`04-FL-04`/`04-FL-05` and the then-current implementation, which wrote
`<school_id>/badges|frames/<rand32hex>.<ext>` — reconciled via Change 16.

Migration stance (decision 45 / D-4, user-confirmed 2026-10-11): NEW
writes go to the school-di-luar layout (`badges/<school_id>/…`,
`frames/<school_id>/…`); EXISTING school-di-dalam data stays untouched —
reads are path-agnostic (both layouts keep serving; no file is moved or
rewritten); the school hard-delete wipe covers ALL THREE dirs:
`<uploads>/<school_id>/`, `<uploads>/badges/<school_id>/`, and
`<uploads>/frames/<school_id>/` (03 F-02 / 02§4).

Runtime data dirs (host, relative bindmounts — no named volumes): `data/mariadb`
(MariaDB datadir), `data/openwa` (OpenWA `/app/data`), `data/uploads`
(api `UPLOAD_DIR`). There is NO `backend/uploads/` dir — earlier AGENTS.md
wording to that effect is corrected to `data/uploads` (decision 34).
