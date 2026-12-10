# 01 — Tech Stack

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

## [PEMBARUAN 2026-10-12] Audit spek 5 dimensi — konsistensi + notifikasi antd

> Penanda pembaruan: hasil audit 5 dimensi paralel (scope & acceptance,
> tech stack & arsitektur, fitur & flows, data & error, indeks & pola)
> per 2026-10-12. Perbaikan kontradiksi/keambiguan diterapkan langsung di
> teks terkait; ketentuan BARU = notifikasi antd RnotificationR untuk
> hasil aksi user (keputusan 46 — normatif di R02§3R, R03 F-17R, R08R)
> + keputusan 47–50 (route readiness kanonik, persetujuan RoxlintR,
> buku audit §4 non-binding, RDESIGN.mdR non-binding). Rincian:
> R07R Change 18 + section indeks pembaruan di RSPEC-INDEX.mdR.

## [PEMBARUAN 2026-10-12] Penutupan butir audit §4 — keputusan 51–72

> Penanda pembaruan: 22 butir
> Rdocs/audit/2026-10-11-spec-codebase-sync-audit.mdR §4 dijawab user
> (2026-10-12) dan dikunci sebagai keputusan 51–72 (lihat RSPEC-INDEXR).
> Relevan berkas ini: gerbang RoxlintR zero-warning (70). Rincian:
> R07R Change 19 + section indeks pembaruan di RSPEC-INDEX.mdR.

## [PEMBARUAN 2026-10-11] Ketentuan Upload Baru

> Penanda pembaruan: seluruh perubahan ketentuan upload per 2026-10-11
> ditandai heading R[PEMBARUAN 2026-10-11]R agar mudah ditemukan.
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

Legend: REQUIRED = locked decision. Latest-verified API names are used
verbatim so implementers do not guess. Sources checked 2026-10-08:
go.dev, docs.gofiber.io (+RnextR v3 branch), vite.dev, react.dev,
reactrouter.com, ant.design, i18next/react-i18next docs, html-to-image,
jsPDF, open-wa.org.

## 1. Runtime (REQUIRED)

- Go 1.26.6 (Rgo 1.26R directive minimum; Fiber v3 requires Go 1.26+;
  the go.mod directive Rgo 1.26.6R pins the exact patch as the minimum
  toolchain, while the Rgolang:1.26R base image tag floats the patch
  within that minor).
- Stdlib only beyond §3 — pure stdlib, NO additional dependencies; the
  package list below is literal and exhaustive (every stdlib package the
  code imports): Rdatabase/sqlR, RcontextR, Rnet/httpR (OpenWA +
  Gemini clients), RnetR, Rnet/smtpR (reset mail), Rcrypto/randR
  (32-byte hex tokens), Rcrypto/sha256R + Rcrypto/subtleR (reset-code
  hash + compare), Rcrypto/tlsR, RosR (Ros.GetenvR/Ros.LookupEnvR only),
  Ros/signalR, RsyscallR, Rlog/slogR, Rencoding/jsonR, Rencoding/hexR,
  Rmime/multipartR, Rpath/filepathR, RstringsR, RstrconvR, RtimeR,
  RmathR, Rmath/rand/v2R (WA batch jitter 3–10 s), RfmtR, RerrorsR,
  RsortR, RslicesR, RsyncR, RregexpR, RbufioR, RbytesR, RioR, Rio/fsR.
  Test-only stdlib (used by R*_test.goR, NOT part of the runtime package
  list above): RtestingR, Rnet/http/httptestR, Rnet/textprotoR,
  Rdatabase/sql/driverR, Rencoding/base64R, Rencoding/binaryR,
  Rsync/atomicR, RruntimeR.

## 2. Backend framework (REQUIRED): Fiber v3

- Install/import: Rgo get github.com/gofiber/fiber/v3R;
  Rgithub.com/gofiber/fiber/v3R (+ R/middleware/*R, R/extractorsR).
- Bootstrap: Rapp := fiber.New()R → groups/routes → Rapp.Listen(":3000")R.
- RCtxR is an interface. Input parsing MUST use Rc.Bind()R only:
  Rc.Bind().BodyR (JSON/form), R.QueryR (query string), R.URIR (route
  params), R.HeaderR, R.CookieR, R.AllR (precedence URI→Body→Query→
  Headers→Cookies) — verified v3 Bind API; standalone Rc.Params()R/
  Rc.Query()R convenience methods are NOT relied upon (v3 moved request
  accessors and their surface is uncertain). Other used members:
  RFormFileR, RFormValueR, RIPR, RPathR, ROriginalURLR, RHostnameR,
  RMethodR, RGetR, RCookiesR, Rc.Status().JSONR, RSendStringR, RSendFileR,
  RSendStatusR, RSetR, RClearCookieR, RRedirectR, RNextR, RRouteR,
  REndpointR, RMatchedR, RLocalsR, RValueR, RAppR, RContextR,
  RSetContextR, RElapsedR, RRequestIDR, Rfiber.NewErrorR, Rfiber.MapR.
- Transport rule (binding user decision): every R/api/*R and R/public/*R
  handler returns HTTP 200 with R{data}R or R{error:{code,message}}R.
  HTTP 500 is reserved for unhandled panics/boot failures caught by
  RrecoverR/custom RErrorHandlerR (envelope R{error:{code:"INTERNAL"}}R).
  Rate limiting also returns 200 + RRetry-AfterR header (never 429).
  EXCEPTION (round 7, binding): RGET /api/streamR and
  RGET /public/stream?token=R are NOT envelopes — they are
  Rtext/event-streamR (HTTP 200, held open). Handshake failures
  (bad token, wrong role, school mismatch, revoked public token, dead
  refresh session, DB down) return
  a NORMAL 200 envelope (RINVALID_TOKENR / RFORBIDDEN_ROLER /
  RSCHOOL_MISMATCHR / RSCHOOL_INACTIVER / RTOKEN_INVALIDR /
  RACCOUNT_INACTIVER / RDB_UNAVAILABLER — the last two from the
  RsessionAliveR live-refresh-session probe and the DB hit it performs;
  full list in R02§2bR + R06§2R) and the stream
  is never opened. Once opened, frames are signals only
  (R{entity, entity_id, rev}R — no PII, no bytes, no tokens, no codes;
  the FOUR full-value exception frames R{readiness,pending,wa,
  consent-ack}R carry small derived non-PII per R02§2cR / decision 24);
  all DATA still flows through 200-envelope REST refetch.
- Custom headers (binding): RX-School-IDR (active school, REQUIRED on
  every authenticated call) and
  RX-Idempotency-KeyR (mutating POSTs: register,
  user create (RPOST /api/usersR), session create, WA single/batch,
  consent send, public-link create/regenerate, photo upload, narrative
  generate, public consent respond, copy-data execute).
- Middleware (all Rfiber/v3/middleware/*R, order binding):
  RrecoverR → RrequestidR → RloggerR
  (format R${ip} ${port} ${status} ${method} ${path} ${error} ${latency} ${pid} ${requestid}R
  with RCustomTags: map[string]logger.LogFunc{"requestid": func(o logger.Buffer, c fiber.Ctx, d *logger.Data, e string) (int, error) { return o.WriteString(c.RequestID()) }}R
  — REQUIRED in v3 because requestid lives in context (unexported key), NOT in Rc.LocalsR;
  RrequestidR MUST be mounted before logger) → RcorsR (explicit RAllowOriginsR from
  RCORS_ALLOWED_ORIGINSR; RAllowCredentials:trueR never with R"*"R) →
  per-route RlimiterR (RMaxR, RExpirationR, RKeyGeneratorR = the NAT-safe
  composite function from §limiter-policy — e.g. RIP+lowercased-emailR
  for auth, RIP+tokenR for public — NOT bare Rc.IP()R (bare IP collapses
  school-NAT buckets; the snippet RKeyGenerator=c.IP()R seen in older
  drafts is base-only and MUST be replaced by the composite),
  RFixedWindowR, in-process;
  default limiter rejection = HTTP 429, so EVERY instance MUST set
  RLimitReachedR handler returning Rc.Status(200).Set(Retry-After).JSON(
  {error:{code:RATE_LIMITED}})R — otherwise the HTTP-200 transport rule
  breaks; RTrustProxyR MUST be
  Rfiber.Config{TrustProxy:true, ProxyHeader:fiber.HeaderXForwardedFor, TrustProxyConfig:{Proxies:["127.0.0.1","10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"]}}R
  (nginx is the only proxy; without this Rc.IP()R sees the proxy IP and limiter buckets collapse)) →
  RkeyauthR (Rextractors.FromAuthHeader("Bearer")R for access,
  Rextractors.FromCookie("refresh_token")R for refresh only — both from
  Rgithub.com/gofiber/fiber/v3/extractorsR; field is Rkeyauth.Config{
  Extractor: …}R (v3 replaced string RKeyLookupR); default
  keyauth failure = HTTP 401 + RWWW-AuthenticateR, so BOTH instances MUST
  set a custom RErrorHandlerR returning Rc.Status(200).JSON({error:{code:
  INVALID_TOKEN}})R for access / R{code:INVALID_TOKEN}R (cookie missing or
  jti revoked/expired) for refresh — otherwise the HTTP-200 transport rule
  breaks) →
  RRequireRoleR → school guard (RX-School-IDR vs JWT claim;
  mismatch → 200 + RSCHOOL_MISMATCHR) → handler.
- CORS (binding): RAllowOriginsR = EXACT list from
  RCORS_ALLOWED_ORIGINSR (comma-separated, 1–2 origins — count enforced
  1–2 at boot; MVP: the single
  RPUBLIC_WEB_BASE_URLR origin — e.g. Rhttps://rapor.kidversa.idR prod /
  Rhttp://localhost:8002R local; never R"*"R with credentials).
  RAllowMethods:[GET,POST,PUT,PATCH,DELETE,OPTIONS]R,
  RAllowHeaders:[Authorization,Content-Type,X-School-ID,X-Idempotency-Key]R,
  RExposeHeaders:[Retry-After]R, RMaxAge:600R. Requests arrive
  same-origin via nginx, so browsers send no preflight; CORS only guards
  direct Rapi:3000R access and future split-hosting.
- Limiter policy (binding, tunable constants; NAT-safe keys — schools
  share one public IP, so auth limits key on IP+email, public limits on
  IP+token): RPOST /api/auth/registerR 5/min/IP; RPOST /api/auth/loginR
  10/min per IP+lowercased-email; RPOST /api/auth/forgotR 3/15min per
  IP+email; RPOST /api/auth/resetR 5/15min per IP+email;
  RPOST /api/auth/refreshR 30/min/IP; RGET /api/auth/schoolsR 60/min/IP;
  RGET /public/*R 60/min per
  IP+token; RPOST /public/consent/respondR 10/min per IP+token (the ONLY
  counter that increments on respond — respond is EXEMPT from the generic
  RGET /public/*R bucket, never double-counted);
  RPOST P/send-reportR 5/min/IP (P =
  R/api/sessions/:sid/topics/:stid/children/:cidR — per-topic op);
  RPOST /api/sessions/:sid/batch-sendR 2/min/IP;
  RPOST /api/sessions/:sid/children/:cid/send-consentR 5/min/IP
  (session-scoped, NOT under RPR);
  RGET /api/sessions/:sid/children/:cid/copy-candidatesR 30/min/IP;
  RPOST /api/sessions/:sid/children/:cid/copyR 5/min/IP (copy executes
  disk IO). All other mutating routes (schools/users/masters/children/
  session/groups/members/assessments/photos/narratives/missions/report/
  public-link create) are INTENTIONALLY unlimited (auth+scope+gates are
  the protection; adding limiters there is a new Change, not a silent
  addition). Exceeding returns 200
  RRATE_LIMITEDR + RRetry-AfterR header (never HTTP 429).
  Stream exemption (round 7, binding): RGET /api/streamR and
  RGET /public/stream?token=R are NEVER rate-limited (a held-open
  connection is not a request); abuse is bounded by concurrent-connection
  caps (single table, binding): max 100 per RapiR replica + max 6 per IP
  + max 20 per school — enforced at handshake, excess handshake → 200
  RRATE_LIMITEDR + RRetry-AfterR (no separate handshake limiter exists;
  earlier "handshake limiter" wording is superseded by these caps).
- RhealthcheckR: Rapp.Get(healthcheck.LivenessEndpoint, healthcheck.New())R
  + readiness (DB probe) + startup. RstaticR: Rstatic.New(root,
  static.Config{Browse:false, Download:false, CacheDuration:10*time.Second})R
  for R/uploads/*R (signature Rstatic.New(root string, cfg ...Config)R;
  note: Rapp.Static()R was removed in v3). Idempotency is manual via
  Ridempotency_keysR table (NOT Fiber's idempotency middleware — replay
  must return the recorded envelope incl. per-item WA statuses).
  NOT used: RcsrfR, RsessionR, RcacheR, global RcompressR, RproxyR,
  RfaviconR, RbasicauthR, RencryptcookieR, RmonitorR, RtimeoutR.
  Rmiddleware/sseR IS used — transport pieces ONLY (Rsse.NewR,
  Rsse.Config{Handler, OnClose, DisableHeartbeat:true}R,
  Rstream.Event(sse.Event{Name, Data})R, Rstream.Context()R,
  Rstream.Done()R, RLastEventIDR; hub, topics, auth, replay = app code in
  Rinternal/stream.goR). RRetryR is deliberately UNSET — a set value
  emits a Rretry:R frame that would pin the client reconnect delay,
  defeating the 1 s → 30 s doubling backoff (§8); the app's own
  R: pingR comment heartbeat every 15 s replaces the built-in one.

## 3. Backend libraries (REQUIRED, 4 packages)

- Rgithub.com/gofiber/fiber/v3R (framework).
- Rgithub.com/go-sql-driver/mysqlR: DSN
  Ruser:pass@tcp(host:3306)/db?parseTime=true&charset=utf8mb4&loc=LocalR;
  pool RSetConnMaxLifetime(3*time.Minute)R, RSetMaxOpenConns(10)R,
  RSetMaxIdleConns(10)R.
- Rgithub.com/golang-jwt/jwt/v5R: Rjwt.NewWithClaims(HS256)R,
  RSignedStringR, Rjwt.Parse(..., jwt.WithValidMethods(["HS256"]))R;
  always pin HS256, reject Ralg=noneR; 60 s leeway.
- Rgolang.org/x/crypto/bcryptR: RGenerateFromPassword(DefaultCost)R,
  RCompareHashAndPasswordR.
- NOT used: ORM, validator/config/migration/UUID/HTTP/mail libs
  (replaced by Rdatabase/sqlR + manual RifR + Ros.GetenvR + versioned
  R.sqlR + Rcrypto/randR hex + stdlib clients).

## 4. Frontend base (REQUIRED): Vite + React + TS

- Vite 8 (Rolldown; no custom build options), Node 20.19+/22.12+,
  Rnpm create vite@latest -- --template react-tsR.
- React 19 (RcreateRootR, RuseState/Effect/Ref/Context/Callback/MemoR,
  R<Suspense>R; 19.x extras not needed). Capture via browser
  RgetUserMediaR + R<canvas>R (not React).
- TS strict (template default).

## 5. Frontend libraries (REQUIRED, 9 npm packages)

- Rreact-routerR v8: object routing via RuseRoutesR + RRouteObjectR
  (route tables in Rrouter.tsxR + per-group Rpages/<group>/routes.tsxR),
  plus RBrowserRouterR (root provider), ROutletR (AppLayout shell),
  RNavigateR, RLinkR, RuseLocationR, RuseNavigateR, RuseParamsR,
  RuseSearchParamsR. RRoutesR, RRouteR, and RNavLinkR are NOT used —
  active-nav highlighting reads Rlocation.pathnameR in the antd RMenuR.
  Public pages read
  R?token=R via RuseSearchParamsR. SPA page routes for public content are
  R/view/reportR, R/view/galleryR, R/view/consentR (distinct from the JSON
  API prefix R/public/*R, which nginx proxies to Rapi:3000R).
- RantdR v5 (Ant Design 5): enterprise-grade React UI library with
  built-in TypeScript definitions (no R@types/antdR needed). Design Token
  system + CSS-in-JS theming via RConfigProviderR + Rtheme.tokenR ONLY
  (Rtheme.componentsR / Rtheme.algorithmR NOT used). Components — this is
  the FINAL antd set used after the total migration (decisions 41–42):
  RLayoutR (Header/Content), RMenuR, RTableR, RFormR, RInputR, RSelectR,
  RCheckboxR, RButtonR, RModalR, RDrawerR, RDropdownR, RPopoverR, RTabsR,
  RTagR, RBadgeR, RAvatarR, RSpinR, RmessageR, RAppR, RAlertR, REmptyR,
  RSegmentedR, RPaginationR, RTooltipR, RPopconfirmR, RUploadR, RRadioR,
  RSwitchR, RSpaceR, RStepsR, RCardR, plus the post-migration additions
  RRateR (LevelInput; supersedes the retired antd Rate/StarInput of decision 41), RResultR, RStatisticR, RProgressR,
  RListR, RImageR, RTypographyR, RRowR, RColR, RDividerR (every non-antd
  element repainted with direct antd components — decision 42).
  Primary nav = antd RMenuR keyed off
  Rlocation.pathnameR (mobile nav is a RDrawerR; no RSiderR). Report UI
  split (decision 38): the interior of R#report-a4R (the export capture
  node) STAYS plain CSS; all chrome AROUND it (view pages, buttons,
  alerts, panels) uses antd. Catalog note: Rdocs/ANTD-DOCS.mdR is a
  v6-era catalog used as component directory; installed antd is v5 — the
  v5 API governs; v6-only components (RListyR/RMasonryR/RSplitterR/
  RBorderBeamR) are NOT used (RListR is NOT deprecated in antd v5).
- R@ant-design/iconsR: SVG icon set for antd components.
- R@ant-design/plotsR: official antd chart library — dashboard charts
  (user-approved new dep 2026-10-11, decision 39; §9 approval granted).
- Rcountry-flag-iconsR: language-selector flag icons in the SettingsModal
  (retained + listed per user decision 2026-10-11, decision 40).
- Ri18nextR + Rreact-i18nextR: local JSON only (no detector/backend);
  Rlng:'id'R, RfallbackLng:'id'R; namespaces Rcommon,menu,auth,master,
  session,assessment,reportR; Rt(key,{count,name})R,
  Ri18n.changeLanguageR; persistence RlocalStorage 'kv-lang'R.
- Rhtml-to-imageR: RtoPng(node,{cacheBust:true})R only.
- RjspdfR: Rnew jsPDF({orientation:'p',unit:'mm',format:'a4'})R +
  RaddImage(png,'PNG',x,y,w,h)R + Rsave()R; NEVER Rdoc.html()R.
- Frontend deps total is 9 npm packages (1 router + 1 antd + 1 icons +
  1 charts + 1 flags + 2 i18next + 1 html-to-image + 1 jspdf). No
  Tailwind (antd owns styling except the R#report-a4R interior,
  decision 38).
- NOT used: axios, TanStack, Zustand/Redux, hook-form/zod, chart libs
  other than R@ant-design/plotsR,
  i18n detector/backend, server PDF libs, MUI (replaced by RfetchR +
  Context + manual forms + CSS bars + local JSON).

## 6. Database (REQUIRED): MariaDB 12.3 LTS (maintained to Jun 2029)

- Image Rmariadb:12.3R; Rutf8mb4R; InnoDB; UTC datetimes.
- Access via Rdatabase/sqlR only. Schema rule (binding): zero FK
  constraints — all references loose (RBIGINT UNSIGNEDR, app-enforced).
  Snapshots/duplication over normalisation. Every domain row (including
  link and snapshot tables) carries Rschool_idR + RINDEX(school_id, …)R.
- Upload whitelist (binding, Pembaruan 2026-10-11): ALL uploads (photos,
  frames, program/topic badges) JPG/JPEG/PNG/WebP ≤50 MB — client side
  validation only (format/size checked client-side; server does not sniff
  mime or cap size). Other formats (incl. ICO) rejected client-side.

## 7. External services (REQUIRED)

- OpenWA (self-hosted): text-only integration. Verified:
  RPOST {OPENWA_BASE_URL}/api/sessions/{session_id}/messages/send-textR
  R{chatId:"628…@c.us", text:"…"}R + RX-API-KeyR; Rsession_idR is the UUID
  resolved from the configured ROPENWA_SESSIONR name via RGET /api/sessionsR
  (the message route rejects a name with R400 Session … is not activeR).
  OpenWA itself answers
  HTTP 201 R{messageId, timestamp}R — that is a server-to-server response
  parsed by Rwa.goR, NOT our API transport (our endpoints still return
  HTTP 200 envelopes mapping RmessageIdR into per-item status). No media/file payload
  (link-only decision): WA carries rendered Markdown text + 2 public URLs;
  PNG/PDF are client downloads only. Batch = sequential sends with
  Rmath/rand/v2R jitter 3–10 s, max 10 items per request (client chunks
  larger sets). Per-item Rwa_outboxR row (RSENTR/RFAILEDR, no RQUEUEDR).
  Engine default Rwhatsapp-web.jsR, SQLite, local storage; data under
  R/app/dataR ← R./data/openwaR. Raw Rnet/httpR, no SDK.
  Runtime requirement (2026-11-25): whatsapp-web.js **1.34.8+**. OpenWA 0.8.17
  ships 1.34.7, whose RsendMessageR returns RundefinedR on current WhatsApp Web
  (RMessage._serializedR renamed to R$1R; wwebjs #201857, fixed by #201832), so
  every send fails inside the gateway with RTypeError: Cannot read properties
  of undefined (reading 'id')R. The RwaR service builds Rops/openwa/DockerfileR
  (OpenWA 0.8.17 + wwebjs 1.34.8).
- Gemini (user-locked 2026-10-08 round 5 from official doc snippet):
  PRIMARY RPOST
  https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContentR
  body R{contents:[{parts:[{text: rendered_prompt}]}]}R + headers
  Rx-goog-api-key: $GEMINI_API_KEYR + RContent-Type: application/jsonR
  (15 s timeout). No RinteractionsR endpoint (removed — unverified,
  not in public Google docs). Default RGEMINI_MODEL=gemini-3.5-flashR
  per user-provided doc (override via R.envR). Key never leaves server.
  Manual retry only (no auto-loop).
- SMTP via Rnet/smtpR (any plain SMTP; creds in R.envR only).

## 8. Protocols & contracts

- SPA → API: same-origin relative R/api/*R (nginx → Rapi:3000R);
  RAuthorization: Bearer <access>R; RX-School-IDR on every authenticated
  call; RX-Idempotency-KeyR on mutating POSTs.
- Cookies: Rrefresh_tokenR HttpOnly, RPath=/R, RSameSite=LaxR
  (+RSecureR in prod).
- Env keys (binding; all via Renv_file:[.env]R; R.env.exampleR documents
  the same list with dummy values — never real secrets): RMARIADB_ROOT_PASSWORD,
  MARIADB_DATABASE, MARIADB_USER, MARIADB_PASSWORD, DB_HOST, DB_PORT, APP_PORT,
  CORS_ALLOWED_ORIGINS, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET,
  JWT_ACCESS_TTL_MIN=15, JWT_REFRESH_TTL_DAYS=7, RESET_TOKEN_TTL_MIN=15,
  SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, GEMINI_API_KEY,
  GEMINI_MODEL=gemini-3.5-flash, OPENWA_BASE_URL=http://wa:2785,
  OPENWA_API_KEY, OPENWA_SESSION=kidversa, WA_COUNTRY_DEFAULT=62,
  UPLOAD_DIR=/data/uploads, PUBLIC_WEB_BASE_URLR.
  Boot fails loud (refuse listen) when a REQUIRED key is missing/empty.
  Boot-required keys are EXACTLY the RrequiredEnvR set enforced in
  Rbackend/internal/config.goR: RDB_HOSTR, RDB_PORTR, RMARIADB_DATABASER,
  RMARIADB_USERR, RMARIADB_PASSWORDR, RAPP_PORTR, RCORS_ALLOWED_ORIGINSR,
  RJWT_ACCESS_SECRETR, RJWT_REFRESH_SECRETR, RPUBLIC_WEB_BASE_URLR.
  Runtime-only keys are checked at point of use, NEVER at boot: RSMTP_*R (SMTP_HOST/PORT/
  USER/PASS/FROM), RGEMINI_API_KEYR, ROPENWA_API_KEYR.
  Optional keys come in two classes: (1) default-if-UNSET but a
  set-but-EMPTY value is a boot ERROR — RGEMINI_MODELR, RUPLOAD_DIRR,
  RJWT_ACCESS_TTL_MINR, RJWT_REFRESH_TTL_DAYSR, RRESET_TOKEN_TTL_MINR;
  (2) empty value silently falls back to the R=defaultR shown —
  ROPENWA_BASE_URLR, ROPENWA_SESSIONR, RWA_COUNTRY_DEFAULTR.
  No other env key exists.
- Public JSON: RGET /public/report?token=R, RGET /public/gallery?token=R,
  RGET /public/consent?token=R, RPOST /public/consent/respondR.
- Public pages (SPA): R/view/report?token=R, R/view/gallery?token=R,
  R/view/consent?token=R (each fetches its JSON above).
- SSE realtime (round 7, binding): RGET /api/streamR (auth pages) +
  RGET /public/stream?token=R (parent pages). Both Rtext/event-streamR
  (HTTP 200, held open; NOT envelopes). Opened via RfetchR +
  RReadableStreamR reader (NOT native REventSourceR — it cannot send
  RAuthorizationR / RX-School-IDR); Rlib/stream.tsR (~40 lines parser,
  zero new npm deps) parses Revent:/data:/id:/retry:/: pingR frames.
  Frame = signal only: R{entity, entity_id, rev}R + routing keys
  (Rschool_idR, Rsession_id?R) + RactionR — NEVER names/notes/photos/
  tokens/codes/bytes (the FOUR full-value exceptions — readiness/
  pending/wa/consent-ack — carry small derived non-PII per decision 24 /
  R02§2cR). RidR = RrevR string (drives RLast-Event-IDR
  replay). Heartbeat R: pingR 15 s (below nginx 180 s). Reconnect
  backoff 1 s → 30 s max with RLast-Event-IDR; server ring 100
  events / 5 min per school (gap unclosable → full-refetch active page).
  Auth pages: RAuthorization: BearerR + RX-School-IDR on handshake
  (same guards as REST); Rauth.expiringR at T-60 s → refresh-once →
  reconnect with new Bearer + last id. Public: scope locked to the token
  (child+session[+topic]); revoked → terminal Rlink.revokedR + close.
  Stream routes are limiter-exempt (connection caps instead); nginx
  needs Rproxy_buffering offR on R/api/streamR + R/public/streamR.
- Uploads: Rmultipart/form-dataR, Rc.FormFileR; upload cap (Pembaruan
  2026-10-11): max 50 MB, formats jpg/jpeg/png/webp — CLIENT SIDE
  VALIDATION ONLY (server does NOT sniff mime or validate size/format);
  there is NO per-file FORMAT/SIZE VALIDATION server-side: the
  transport-level Fiber RBodyLimitR 52 MB (+ nginx Rclient_max_body_size
  52mR) is request framing ONLY and maps an oversize body to 200
  RVALIDATIONR (see 06 — framing ≠ file validation);
  path R<school_id>/<session_id>/<stid>/<child_id>/<rand32hex>.<ext>R
  (numeric IDs, ext from the client-declared type), DB stores relative.
- Honest-file rule (round 7, binding): bytes are served ONLY from server
  disk via R/uploads/…R AFTER durable save (DB row committed + file
  RfsyncRed/renamed into place). Upload RPOSTR responds 200 R{data}R
  only after BOTH row + file are durable. SSE Rphoto.changedR is
  published only after that point — never before, never on intent.
  Gallery/report R<img src>R URLs therefore always resolve to bytes that
  exist (except RPHOTO_MISSINGR when an operator deletes the file
  out-of-band). Client MUST NOT render an upload from its local
  RFileReaderR/object-URL as if it were the server copy beyond the
  transient preview state: preview (local blob) → 200 R{data}R (server
  durable) → SSE signal → refetch RGET P/photosR → R<img>R from
  R/uploads/…R. No fake status: no success toast, no gallery item, no
  candidate flag may appear before the server 200.
- WA text: Rbackend/templates/wa_report.mdR, Rwa_consent.mdR + URLs from
  RPUBLIC_WEB_BASE_URLR + page routes (R/view/…R).

## 9. Constraints (binding)

- New Go module or npm package needs explicit approval (update this file).
- SSE adds ZERO new dependencies: server uses Rfiber/v3/middleware/sseR
  (already part of Fiber v3) + stdlib (RsyncR, RtimeR, RcontextR);
  client uses RfetchR + RReadableStreamR in Rlib/stream.tsR (no
  ReventsourceR polyfill, no socket library).
- No Tailwind (antd owns styling except the R#report-a4R report
  interior, decision 38).
- No RVITE_*R API URL; no Renvironment:R values in Rcompose.ymlR;
  no secrets in images; relative bindmounts only; single Rcompose.ymlR.

## 10. Test Tooling (REQUIRED — user-confirmed 2026-10-09)

### 10.1 Backend (Go 1.26.6 + Fiber v3)

- **Unit test**: Rgo testR (stdlib) + Rgithub.com/stretchr/testifyR
  (assertion: RassertR, RrequireR, RsuiteR) + Rnet/http/httptestR
  (HTTP handler testing).
- **Integration test**: Rgo testR + RhttptestR + Rgithub.com/DATA-DOG/go-sqlmockR
  (MOCK DB for the repository layer — NO real database, NO dockertest, NO
  CI pipeline; the backend suite is unit + integration tests only).
- **Coverage**: Minimal 90% business logic, 100% critical paths (auth,
  validation, idempotency, school isolation, envelope transport, SSE —
  decision 26).
- **Structure**: Rinternal/<domain>_test.goR (co-located with source),
  Rinternal/integration/*_test.goR (cross-domain flows).
- **Commands**:
  - Unit: Rgo test ./internal/... -v -coverR
  - Integration: Rgo test ./internal/integration/... -v -tags=integrationR
  - Coverage: Rgo test ./... -coverprofile=coverage.out && go tool cover -html=coverage.outR
- **Pass criteria**: All tests pass, coverage ≥90%, Rgo vetR clean,
  RgofmtR clean.

### 10.2 Frontend (Vite 8 + React 19 + TS)

- **Unit test**: RvitestR (Vite-native) + R@testing-library/reactR
  (component testing) + R@testing-library/jest-domR (DOM assertions) +
  R@testing-library/user-eventR (user interaction simulation).
- **Integration test**: RvitestR + RmswR (Mock Service Worker, API mocking)
  + R@testing-library/reactR (full component flows with mocked API).
- **Coverage**: Minimal 90% components, 100% critical paths (auth context,
  forms, report export, SSE stream, envelope handling).
- **Structure**: Rsrc/**/*.test.ts(x)R (co-located with source),
  Rsrc/test/setup.tsR (global test setup, MSW server).
- **Commands**:
  - Unit: Rvitest runR
  - Integration: Rvitest run --config vitest.integration.config.tsR
  - Coverage: Rvitest run --coverageR
- **Pass criteria**: All tests pass, coverage ≥90%, Rtsc --noEmitR clean,
  RoxlintR clean (zero-warning strict — 0 error AND 0 warning,
  decision 70).

### 10.3 Test Strategy Summary

| Layer | Backend (Go) | Frontend (React/TS) |
|---|---|---|
| Unit test | Rgo testR + RtestifyR + RhttptestR | RvitestR + R@testing-library/reactR |
| Integration test | Rgo testR + RhttptestR + RsqlmockR | RvitestR + RmswR + R@testing-library/reactR |
| Coverage target | ≥90% business logic, 100% critical | ≥90% components, 100% critical |
| Critical paths | auth, validation, idempotency, school isolation, envelope, SSE | auth context, forms, report export, SSE, envelope |
| Structure | Rinternal/<domain>_test.goR | Rsrc/**/*.test.ts(x)R |
| Pass criteria | all pass + coverage + vet + gofmt | all pass + coverage + tsc + oxlint |

### 10.4 Test Dependencies (new packages — user-approved 2026-10-09)

Backend (add to Rgo.modR):
- Rgithub.com/stretchr/testifyR (assertion)
- Rgithub.com/DATA-DOG/go-sqlmockR (mock DB for integration tests —
  integration tests NEVER touch a real database; no dockertest)

Frontend (add to Rpackage.jsonR):
- RvitestR (test runner)
- R@testing-library/reactR (component testing)
- R@testing-library/jest-domR (DOM assertions)
- R@testing-library/user-eventR (user interaction)
- RmswR (API mocking)
- RjsdomR (Vitest Renvironment: 'jsdom'R — DOM for unit/integration runs)
- R@vitest/coverage-v8R (coverage)
- RoxlintR (frontend lint gate — user-approved 2026-10-12, decision 48;
  Rnpm run lintR, required by the R08R pass criteria; zero-warning
  strict — 0 error AND 0 warning, decision 70)
