# UI Audit 04 — Component Consistency / Duplication (read-only)

**Date:** 2026-11-26
**Scope:** `frontend/src/components/*`, `frontend/src/pages/**/*`, `frontend/src/index.css`
**Constraint honoured:** no file under `frontend/src` was modified. Uncommitted user work in
`frontend/src/pages/sessions/*` (and locale files) was read only. This audit writes only to
`docs/ui/audit/04-component-consistency.md`.

---

## 0. Prioritized findings

| ID | Priority | Finding | Evidence |
|----|----------|---------|----------|
| F1 | **P0** | The WA connection badge uses an **antd `Popover`** (hover **+ focus**, rich multi-line detail, network side effect, white surface, stays usable when locked) while every icon button uses an **antd `Tooltip`** (hover only, one-line label, dark surface, disabled via real `disabled` + sr-only reason). Same "hover hint" job, two incompatible primitives. | `components/WaStatusBadge.tsx:12,104-121`; `components/RowActions.tsx:31,72-110,148-185`; `components/AppLayout.tsx:34,500-508,536-546,557-565` |
| F2 | **P0** | Keyboard access differs: WA popover opens on `focus` (`WaStatusBadge.tsx:106`, test `WaStatusBadge.test.tsx:246-256`); RowActions tooltips are **hover-only** (rc-tooltip default `['hover']`) on a native-disabled button that is **not focusable** — its `disabledReason` is mirrored in an sr-only span (`RowActions.tsx:78,91,103-107`) but no keyboard user can reach it. | `RowActions.tsx:80,88,159`; `frontend/node_modules/rc-tooltip/lib/Tooltip.js:25`; `antd/lib/tooltip/index.js:56` |
| F3 | **P0** | Hint delays are inconsistent: WA Popover uses antd default **0.1 s**; RowActions overrides to **0.35 s**; AppLayout tooltips use **0.1 s**; native `title` uses the browser's ~1 s. | `antd/lib/popover/index.js:43-44`; `antd/lib/tooltip/index.js:56-57`; `RowActions.tsx:88,159` |
| F4 | **P1** | Three ways to express "disabled/locked": WA = `aria-disabled` + native `title` + inert `onClick` + CSS `.is-locked` (focus retained); RowActions = real `disabled` + tooltip text swapped to reason + sr-only description; AppLayout = nothing disabled. No shared rule. | `WaStatusBadge.tsx:110-116`; `index.css:1128-1132`; `RowActions.tsx:70-84,92` |
| F5 | **P1** | Three hint surfaces with three visual styles: Tooltip = `colorBgSpotlight` (dark), Popover = `colorBgElevated` (white), native `title` = browser chrome. `APP_THEME` overrides neither token. | `antd/lib/tooltip/style/index.js:121,128`; `antd/lib/popover/style/index.js:25,49,154,158`; `router.tsx:40-60` |
| F6 | **P1** | Native `title` is used for **icon-button labels** (`PhotoGrid.tsx:107-108,116-117`) and for text that is **already visible** (`GroupsPanel.tsx:596-598`; `CameraStudio.tsx:756,764`), not just truncated static text. | see §2.4 |
| F7 | **P2** | Dead/redundant markup: `StatusPill.title` prop is never passed by any caller; `.kv-wa__badge` class has no CSS rule; `StatusPill` wrapped in `Tooltip` on a non-focusable `Tag`; duplicated `PageHeader` markup inside single pages. | `StatusPill.tsx:23-30`; `WaStatusBadge.tsx:118`; `index.css:996-1045`; `ProgramsPage.tsx:372-374`; §5 |

---

## 1. Headline comparison — WA status badge vs icon-button hint

### 1.1 Side-by-side

| Aspect | WA connection badge (dashboard) | RowActions icon button | AppLayout rail/burger icon button |
|---|---|---|---|
| File:line | `components/WaStatusBadge.tsx:104-121` | `components/RowActions.tsx:72-110`, group `148-185` | `components/AppLayout.tsx:500-508`, `536-546`, `557-565` |
| Primitive | antd **`Popover`** (`import … Popover`, line 12); no `title`, only `content={popoverBody()}` | antd **`Tooltip`** (line 31), `title={reason ?? label}` (88) / `title={label}` (159) | antd **`Tooltip`** (line 34), `title={t('menu:settings')}` etc. |
| Trigger | **explicit `['hover','focus']`** (line 106) | **default `['hover']`** (no `trigger` prop; rc-tooltip default) | **default `['hover']`** |
| Delay | **0.1 s in / 0.1 s out** (antd Popover defaults; no override) | **0.35 s in** (explicit), **0.1 s out** (default) | **0.1 s / 0.1 s** (defaults) |
| Content | Rich: state line + optional session name + localized check time, in `.kv-wa-detail` with `.kv-meta` rows (`82-94`); 3 possible states incl. loading/error | One short string: verb, or the gated reason when disabled (`70,88`) | One short translated noun/verb |
| Side effect | **`onOpenChange` fetches `/api/wa/status`** on first open; caches success, retries errors (`65-74`) — unique among hints | none | none |
| Accessible name | `aria-label={`${t('wa.title')}: ${label}`}` (111), e.g. "Status WhatsApp: Terhubung" | `aria-label={label}` (77) keeps the verb as name | `aria-label` (505, 541, 562) |
| Accessible description | No app-authored `aria-describedby`. antd/rc-tooltip injects `aria-describedby` on its child while overlay content exists (`rc-tooltip/lib/Tooltip.js:74-80`); it points at the whole popover body | **App-authored** `aria-describedby={reasonId}` (78) → `<span id={reasonId} class="kv-sr-only">{reason}</span>` (103-107), **only when disabled**. antd also injects its own `aria-describedby` on the wrapper `<span>` (91), not the button | none (name only) |
| Focusability | Real `<Button>` stays focusable; `aria-disabled={!isSA}` (112) does **not** remove focus; focus opens the popover (test `WaStatusBadge.test.tsx:246-256`) | Real `disabled` (80) → button **cannot be focused**; wrapper `<span class="kv-row-action__target">` (91) exists only to keep hover working. Group trigger has `aria-haspopup="menu"` (179) and hides its tooltip while the menu is open (`159`) | Always-enabled, focusable; no `aria-describedby` |
| Disabled / locked behaviour | ADMIN: `is-locked` class, `aria-disabled="true"`, native `title={wa.adminOnly}` (113), `cursor:not-allowed; opacity:.65` (`index.css:1128-1132`), click guarded by `isSA` (114-116); **popover and focus remain fully available** (test `WaStatusBadge.test.tsx:324-341`). FAS: badge not rendered at all (63). | Disabled: tooltip copy becomes the **reason** (`disabledReason`) + sr-only mirror; `Popconfirm` skipped (92); icon greys via `.kv-row-action:disabled` (`row-actions.css:37-40`). No focus, no reason announcement by keyboard. | Never disabled |
| Visual style | antd Popover → `colorBgElevated` (white surface); content 11 px (`.kv-wa-detail`, `index.css:1124-1126`); default `placement="top"`, arrow; no overlay class | antd Tooltip → `colorBgSpotlight` (dark surface from theme defaults); 26 px ghost icon (`row-actions.css:22-30`); violet focus ring (`row-actions.css:61-64`) | antd Tooltip dark surface; `.kv-rail-icon-btn` 44 px touch target on compact (`index.css:1424-1433`) |
| Test coupling | `WaStatusBadge.test.tsx:42-57,239,246-256,324-341` assert `.kv-wa-detail`, `.ant-popover-hidden`, `role="tooltip"`, native `title`, `aria-disabled` | No dedicated RowActions test; action names asserted via `aria-label` across page tests | `AppLayout.test.tsx` asserts labels/titles |

### 1.2 Why it matters

Both are "explain this control on hover", but they diverge on **every axis a design system should fix**:
primitive, trigger set, timing, background colour, keyboard reachability, disabled semantics, and even
whether the hint performs I/O. A user who learns that focusing an icon reveals its explanation (WA
badge) gets no such behaviour on row actions; a user who expects a one-line dark label gets a white
multi-line panel on the badge. The disabled story is inverted: the WA badge *stays focusable and
explains why it is locked*, while a disabled row action *cannot be focused at all*.

### 1.3 Recommendation (headline fix)

- WA detail → **`InfoPopover`** (`trigger=['hover','focus']`, rich body) — keep its focus behaviour and
  fetch-on-open, but give it the shared wrapper so its surface/tokens match every other rich detail.
- RowActions / AppLayout icon hints → **`Hint`** (`trigger=['hover','focus']`, one short string).
  For natively disabled buttons, keep the sr-only `aria-describedby` mirror **and** make the reason
  reachable: either wrap with a `tabIndex={0}` span (current wrapper already exists at
  `RowActions.tsx:91`; add `tabIndex={disabled ? 0 : undefined}` + `role="note"`) or switch to
  `aria-disabled` with a guarded handler, matching WA. Do **not** change the accessible name.
- Standardise one delay (recommend **0.2 s in / 0.1 s out**) in both primitives; remove the
  per-site `mouseEnterDelay={0.35}` overrides.

---

## 2. Inventory of every tooltip / hint mechanism

### 2.1 antd `Tooltip` (short labels)

| Component | Site | Copy source | Notes |
|---|---|---|---|
| `RowActions.RowAction` | `components/RowActions.tsx:88` | `disabledReason ?? label` | `mouseEnterDelay={0.35}`; hover-only; sr-only mirror when disabled |
| `RowActions.RowActionGroup` | `components/RowActions.tsx:159` | `label` | `open={open ? false : undefined}` hides tooltip while menu open; hover-only |
| `AppLayout` settings gear | `components/AppLayout.tsx:500-508` | `menu:settings` | default delay; `aria-label` only |
| `AppLayout` rail collapse toggle | `components/AppLayout.tsx:536-546` | `menu:expandNav` / `menu:collapseNav` | default delay; `aria-expanded`/`aria-controls` on button |
| `AppLayout` mobile burger | `components/AppLayout.tsx:557-565` | `menu:openNav` | default delay |
| `SessionsPage` "my assignment" chip | `pages/sessions/SessionsPage.tsx:135-140` | `list.myAssignmentHint` | wraps a **non-focusable `<span>`**; hover-only → keyboard users get no hint |
| `ProgramsPage` ineligible pill | `pages/programs/ProgramsPage.tsx:372-374` | `master:programs.ineligible` | wraps `StatusPill` (`Tag`); non-focusable; hover-only |

**Inconsistency:** two sites override the delay, five do not; two sites wrap non-interactive elements,
three wrap buttons; none opens on focus.

### 2.2 antd `Popover` (rich detail)

| Component | Site | Trigger | Notes |
|---|---|---|---|
| `WaStatusBadge` | `components/WaStatusBadge.tsx:104-121` | `['hover','focus']` | fetches detail on open; caches; error state; `.kv-wa-detail` / `.kv-meta` styling; locked state keeps it working |

Only one `Popover` in the entire app — the vocabulary has a single, unrepeated "rich hint" pattern.

### 2.3 `Popconfirm` (confirmation, not a hint — listed for completeness)

| Site | Purpose |
|---|---|
| `components/RowActions.tsx:93-99` | row action confirmation; skipped when disabled (`:92`) |
| `components/WaConnectModal.tsx:214-225` | disconnect confirmation |
| `pages/reports/LinksPanel.tsx:136,163` | revoke / regenerate confirmation |

These use antd's Popover-based white surface; keep as the confirmation primitive (see §3.5).

### 2.4 Native `title=` attributes (browser tooltip)

| Site | Content | Classification |
|---|---|---|
| `components/StatusPill.tsx:24,30` | optional `title` prop on `Tag` | **Dead**: no caller passes it (grep of all `<StatusPill>` sites: 25 usages, none with `title`). Delete the prop. |
| `components/AppLayout.tsx:206` | collapsed group link label | Icon-label hint → migrate to `Hint` |
| `components/AppLayout.tsx:263` | collapsed nav link label | Icon-label hint → migrate to `Hint` |
| `components/AppLayout.tsx:271` | pending approvals count on `<span class="kv-rail-badge">` | Count explanation; duplicated by inner `.kv-sr-only` (`:273`). Keep sr-only text, drop `title` or fold into link `aria-label` |
| `components/WaStatusBadge.tsx:113` | `wa.adminOnly` when locked | Disabled/locked reason — keep as native title only until `Hint` supports disabled reasons; test-pinned (`WaStatusBadge.test.tsx:337`) |
| `pages/sessions/SessionsPage.tsx:131` | full session name on truncating `Link` | ✅ Allowed: truncated static text |
| `pages/gallery/GalleryPage.tsx:120` | full child name on truncating `Link` | ✅ Allowed: truncated static text |
| `pages/gallery/CameraStudio.tsx:764` | `frame.name` on frame chip | **Redundant**: visible name at `:756`/`:769`. Delete |
| `pages/gallery/PhotoGrid.tsx:108,117` | `gallery.candidate`, `gallery.delete` | **Duplicated** with `aria-label` on the same Button (`:107,116`). Migrate to `Hint` or drop one |
| `pages/sessions/GroupsPanel.tsx:596-598` | blocked reason on `.kv-child-option__status` | **Redundant**: reason is also rendered as text at `:597`. Delete `title` |
| antd Table `ellipsis` (documented `components/DataTable.tsx:13`) | full cell text | ✅ Allowed: truncated static text |

### 2.5 `aria-label` only (accessible names — not visual hints)

Grouped by role; these are *names*, not tooltips, and must survive any migration unchanged.

- **Icon / control buttons:** `AppLayout.tsx:205,488,505,541,562`; `RowActions.tsx:77,178`;
  `PhotoGrid.tsx:107,116`; `Profile/PhotoEditorModal.tsx:215,304,310,322,331`;
  `PhotoCapture.tsx:170`; `CameraStudio.tsx:649,723,796,811,826,834,849`;
  `ChildGalleryPage.tsx:282`; `WaStatusBadge.tsx:111`; `Breadcrumbs.tsx:124,145`;
  `SettingsModal.tsx:40`; `StarInput.tsx:32,38`; `ResetPasswordModal.tsx:130`;
  `AuthPromo.tsx:89,96`; `AuthLayout.tsx:47,58,82`.
- **Form controls / filters:** `ActivitiesPage.tsx:400,421,438`; `MissionsPage.tsx:393,414,431`;
  `UsersPage.tsx:311,330,348,365`; `ChildrenPage.tsx:560,575`; `FramesPage.tsx:380,397`;
  `TopicsPage.tsx:490,507`; `ProgramsPage.tsx:444`; `SchoolsPage.tsx:203,221`;
  `SessionsPage.tsx:219,236`; `ConsentListPage.tsx:254,272`; `BatchSendPanel.tsx:372`;
  `view/ConsentPage.tsx:188`; `controls.tsx:70,140`; `LoginPage.tsx:104`;
  `ResetTokensPanel.tsx:180`.
- **Nav landmarks / groups:** `AppLayout.tsx:228,532,548,620`; `FilterBar.tsx:29`;
  `StartGateDialog.tsx:76`; `GalleryPage.tsx:170`; `AuthLayout.tsx:58,82`;
  `PhotoEditorModal.tsx` (see above).

**Inconsistency:** some controls carry both `aria-label` **and** native `title` (PhotoGrid) — two
mechanisms saying the same thing; some icon-only links rely on native `title` only (AppLayout
collapsed rail) — no stable accessible name when the title is suppressed by AT.

### 2.6 `kv-sr-only` descriptions / status text

| Site | Content |
|---|---|
| `components/RowActions.tsx:103-107` | disabled reason, referenced by `aria-describedby` (only authored hint-description in the app) |
| `components/AppLayout.tsx:273-275` | full pending-approvals explanation inside the Users nav link |
| `components/DataTable.tsx:75` | "loading" announcement inside `role="status"` |
| `components/PageSkeleton.tsx:29` | "loading" announcement |
| `pages/dashboard/DashboardSkeleton.tsx:13` | "loading" announcement |
| CSS definition | `index.css:699-709` |

The last three are status announcements, **not** hints — keep them.

### 2.7 `aria-describedby`

| Site | Target | Purpose |
|---|---|---|
| `components/RowActions.tsx:78,103-107` | generated `useId()` span | disabled reason |
| `pages/sessions/controls.tsx:71` | caller-supplied id (`GroupsPanel.tsx:575,688`) | visible combobox helper text — correct pattern, keep |
| implicit | rc-tooltip `cloneElement` (`rc-tooltip/lib/Tooltip.js:74-80`) | every antd Tooltip/Popover child receives a generated `aria-describedby` while overlay content exists |

### 2.8 Visual defaults (evidence)

- Tooltip: `antd/lib/tooltip/style/index.js:121,128` → `colorBgSpotlight` (dark in antd default).
- Popover: `antd/lib/popover/style/index.js:25,49,154,158` → `colorBgElevated` (white).
- App theme `router.tsx:40-60` overrides neither `colorBgSpotlight` nor `colorBgElevated`; it sets
  brand/coral/violet tokens and 12 px font size, so the two surfaces remain visibly unrelated.
- Row action icon CSS: `components/row-actions.css:16-64`; WA badge CSS: `index.css:1100-1132`.

---

## 3. Near-duplicate components — verdicts

| Pair / family | Verdict | Evidence & reason |
|---|---|---|
| `StatusPill` (`components/StatusPill.tsx`) vs `StatusChip` (`components/StatusChip.tsx`) | **KEEP-BOTH** | Deliberate split documented at `StatusPill.tsx:1-14`: `StatusChip` is the 3-state session lifecycle (`DRAFT/OPENED/FINISHED`, `StatusChip.tsx:9-23`, CSS `index.css:996-1019`); `StatusPill` is row facts with four tones (`StatusPill.tsx:18-33`, CSS `index.css:1021-1045`). Both used widely: lifecycle in `SessionsPage.tsx:152`, `SessionDetailPage.tsx:217`, `ReportsPage.tsx:208`, `ConsentListPage.tsx:235`, `SessionPickTable.tsx:56`; tones in `UsersPage.tsx:180,206`, `ChildrenPage.tsx:468-470`, `ProgramsPage.tsx:359-373`, etc. Merge would erase a real semantic distinction. Optional P2: extract the shared `.kv-status.ant-tag` base into a private `StatusTag` used by both — internal only, no API change. |
| `RefreshButton` (`components/RefreshButton.tsx:19-25`) vs `RowActions` icon buttons / AppLayout rail buttons | **KEEP-BOTH** | Different scope and density: `RefreshButton` is a labelled text+icon list-level affordance (doc `:1-8`) used on 10+ page headers (`SessionsPage.tsx:197`, `ProgramsPage.tsx:419`, `UsersPage.tsx:445`, …); row icons are 26 px compact actions (`row-actions.css:22-30`) and rail icons are navigation. An icon-only refresh would lose the visible label that makes the fallback discoverable. |
| `EmptyState` variants (`components/EmptyState.tsx:10-23`) | **KEEP-ONE (already unified)** | One component with `variant: 'table' \| 'card'`; used by `DataTable.tsx:134`, `OverviewCards.tsx:74-78` (card), `GroupsPanel.tsx:202-207,650-658` (table), and 10+ pages. No second implementation found — no merge required. |
| `ConfirmDialog` (`components/ConfirmDialog.tsx:26-76`) vs raw `<Modal>` confirmations | **MERGE (shell only), KEEP-BOTH (semantics)** | `ConfirmDialog` is the typed-text/danger confirm; it is correctly reused by `DeleteSessionDialog.tsx:54-85`, `UsersPage.tsx:502`, `SchoolsPage.tsx:293`, `GroupsPanel.tsx:378,787`, `LinksPanel.tsx:138,165`, all master pages. Raw `<Modal>` sites with simple OK/Cancel (`SessionMetaModal.tsx:74-83`, `GroupsPanel.tsx:504`, `SchoolModal.tsx:71`, `UserModal.tsx:125`) duplicate footer/mask/loading conventions — route them through a small `Dialog` shell (P2). Informational modals with custom bodies (`SettingsModal.tsx:28-35`, `WaConnectModal.tsx:163-170`, `ResetPasswordModal.tsx:191-207`, `StartGateDialog.tsx:55-71`) should keep their own content but use the same shell. |
| `ConfirmDialog` vs `Popconfirm` (`RowActions.tsx:93-99`, `WaConnectModal.tsx:214-225`, `LinksPanel.tsx:136,163`) | **KEEP-BOTH** | Inline, low-stakes confirmation vs blocking modal with typed text and scope counts. Do not replace Popconfirm with a modal (and vice versa). |
| `WaConnectModal` vs `SettingsModal` | **KEEP-BOTH** | Both `footer={null}` but unrelated content/state machines (QR polling vs language switch). Share only the proposed shell. |
| `ResetPasswordModal` vs `ImpersonationModal` / `StartGateDialog` | **KEEP-BOTH** | Distinct flows (generate/manual password, impersonate, gate failure review). `StartGateDialog` deliberately has a "review" action, not a confirm (`:64-71`). |
| Master-page form modals (`ActivitiesPage.tsx:157`, `ProgramsPage.tsx:161`, `TopicsPage.tsx:190`, `FramesPage.tsx:150`, `MissionsPage.tsx:159`, `SchoolModal.tsx:71`, `UserModal.tsx:125`, `SessionMetaModal.tsx:74`) | **MERGE shell, KEEP form logic** (P2) | Each repeats `Modal` + `Form` + error `Alert` + loading state with slightly different validation strategies. A shared `FormModal` should own title/footer/mask/error-alert placement only. |
| `PageHeader` (`components/PageHeader.tsx:12-31`) vs `Card title` headings (`OverviewCards.tsx:65-72`, `AnalyticsCharts.tsx:64,136,165`, `SchoolSummaryTable.tsx:92`, `SessionDetailPage.tsx:216`) | **KEEP-BOTH** | Page title vs card title are different hierarchy levels (`Typography.Title level={1}` vs `level={2}` in `OverviewCards.tsx:68`). Not duplicates. |
| Repeated `PageHeader` within one page (`CapturePage.tsx:178/197`, `ChildGalleryPage.tsx:157/179`, `ReportsPage.tsx:154/180`, `ReportsTopicsPage.tsx:46/81`, `ReportsParticipantsPage.tsx:40/60`) | **MERGE within file** (P2) | Loading and loaded branches render the same `<PageHeader>` twice; hoist one header above the conditional. |
| Badges: `.kv-rail-badge` custom span (`AppLayout.tsx:270-276`) vs antd `Badge count` (`DashboardPage.tsx:134-137`) | **MERGE** (P2) | Two count-badge implementations for the same "pending approvals" number; use one antd `Badge` with sr-only full text in both places. |
| WA dot (`WaStatusBadge.tsx:118` antd `Badge status`) vs `StatusChip`/`StatusPill` | **KEEP-BOTH** | Dot + text label inside one control vs standalone status tags; both follow "never colour alone" (`WaStatusBadge.tsx:96-99,119`). |
| `PhotoEditorModal` (`components/profile/PhotoEditorModal.tsx:166`) | **KEEP** | Specialised crop UI; no true duplicate. |

---

## 4. Proposed single vocabulary (proposal only — no files changed)

### 4.1 `Hint` — short label (replaces most `Tooltip` and icon `title`)

- Wrapper around antd `Tooltip`; one prop `label: ReactNode`, optional `disabledReason?: ReactNode`.
- `trigger={['hover','focus']}`, shared `mouseEnterDelay={0.2}`, `mouseLeaveDelay={0.1}`,
  `placement="top"`, a stable `rootClassName="kv-hint"` for theming.
- Applies `aria-describedby` to an sr-only reason when `disabledReason` is set; never replaces the
  child's `aria-label`.
- For a natively `disabled` child, make the existing wrapper focusable (`tabIndex={0}`) so the reason
  is reachable by keyboard.

### 4.2 `InfoPopover` — rich detail (replaces the WA-only raw `Popover`)

- Wrapper around antd `Popover`; `content: ReactNode`, `trigger={['hover','focus']}`, same delay
  constants, `rootClassName="kv-info-popover"`.
- Optional `onOpen?: (open: boolean) => void` for fetch-on-open (WA's `openDetail`) — the side effect
  stays at the call site, not inside the primitive.
- Use only for multi-line/structured content (state + session + timestamp, definitions, etc.), never
  for a one-word action label.

### 4.3 Rules

1. **`Hint`** = one short string naming an icon/button or one-line gating reason.
2. **`InfoPopover`** = structured or multi-line detail that needs its own typography/layout.
3. **Native `title`** = **truncated static text only** (antd Table `ellipsis`, truncating links). Never
   for icon labels, never where the text is already visible, never for disabled reasons.
4. **`aria-label`** = accessible name for every icon-only control; keep independent of the hint copy.
5. **`aria-describedby` + `.kv-sr-only`** = the canonical way to expose a gated/disabled reason; keep
   the name and the description distinct.
6. **Delay** = one constant pair (0.2/0.1) in both primitives; no per-site `mouseEnterDelay`.
7. **`Popconfirm` / `ConfirmDialog`** remain the only confirmation primitives.

### 4.4 Migration map (exact import / edit sites)

| # | Current site | Current mechanism | Target | Import / edit |
|---|---|---|---|---|
| 1 | `components/WaStatusBadge.tsx:12,104-121` | `Popover` | `InfoPopover` | Change `import { Badge, Button, Popover } from 'antd'` → `{ Badge, Button }`; `import InfoPopover from './InfoPopover'`; replace `<Popover …>` with `<InfoPopover content={popoverBody()} onOpen={openDetail}>`; keep `aria-label`, `aria-disabled`, focus trigger; decide native `title` (113) vs `disabledReason` prop |
| 2 | `components/RowActions.tsx:31,88,159` | `Tooltip` + `mouseEnterDelay={0.35}` | `Hint` | `import { Button, Dropdown, Popconfirm, Tooltip }` → drop `Tooltip`; `import Hint from './Hint'`; `<Hint label={reason ?? label} disabledReason={reason}>`; add `tabIndex={0}` to `:91` wrapper when disabled; remove both delay overrides |
| 3 | `components/AppLayout.tsx:34,500-508,536-546,557-565` | `Tooltip` | `Hint` | Drop `Tooltip` from antd import (`:27-36`), add `import Hint from './Hint'`; replace three wrappers; keep `aria-label` on buttons |
| 4 | `components/AppLayout.tsx:204-210,259-265` | native `title` on collapsed links | `Hint` | Add `Hint` import (same as #3); wrap the collapsed `<Link>`s, keep `aria-label` at `:205` |
| 5 | `components/AppLayout.tsx:270-276` | native `title` + sr-only | sr-only only / antd `Badge count` | Remove `title=` at `:271`; keep `:273-275`; optionally reuse `Badge` as in `DashboardPage.tsx:134-137` |
| 6 | `components/StatusPill.tsx:23-30` | native `title` prop | delete | Remove `title` from `StatusPillProps` and from `<Tag>`; no caller is affected |
| 7 | `pages/sessions/SessionsPage.tsx:135-140` | `Tooltip` on non-focusable span | `Hint` + focusable wrapper | Add `import Hint from '../../components/Hint'`; give `.kv-session-mine` `tabIndex={0}` or wrap in a focusable span |
| 8 | `pages/programs/ProgramsPage.tsx:28,372-374` | `Tooltip` on `StatusPill` | `Hint` (or inline reason) | Drop `Tooltip` from import at `:28`; `import Hint from '../../components/Hint'`; make pill focusable or render the reason inline |
| 9 | `pages/gallery/PhotoGrid.tsx:104-120` | `aria-label` + native `title` | `Hint` | `import Hint from '../../components/Hint'`; remove both `title=` (`:108,117`), keep `aria-label` |
| 10 | `pages/gallery/CameraStudio.tsx:758-766` | native `title` duplicating visible name | delete | Remove `title={frame.name}` at `:764` |
| 11 | `pages/sessions/GroupsPanel.tsx:595-599` | native `title` duplicating visible reason | delete | Remove `title={reason}` at `:596` (user-owned file — do not edit in this audit; migration only) |
| 12 | `pages/sessions/SessionsPage.tsx:131`, `pages/gallery/GalleryPage.tsx:120`, antd Table ellipsis | native `title` on truncated text | **keep** | No edit |
| 13 | All `aria-label`-only controls (§2.5) | accessible name | **keep** | No edit |
| 14 | `components/DataTable.tsx:75`, `components/PageSkeleton.tsx:29`, `pages/dashboard/DashboardSkeleton.tsx:13` | sr-only status | **keep** | No edit |
| 15 | `components/RowActions.tsx:93-99`, `components/WaConnectModal.tsx:214-225`, `pages/reports/LinksPanel.tsx:136,163` | `Popconfirm` | **keep** | No edit |

New files would be `frontend/src/components/Hint.tsx` and `frontend/src/components/InfoPopover.tsx`
with a shared delay constant (e.g. `components/hint-constants.ts`); CSS additions belong in
`index.css` near `:699` (`.kv-sr-only`) and `:1100` (WA block).

---

## 5. Redundant implementations that can be deleted outright

1. **`StatusPill.title` prop** — `components/StatusPill.tsx:23-24` and `title={title}` at `:30`.
   Zero callers pass it (all 25 `<StatusPill>` usages use only `tone`/children). Delete prop and attribute.
2. **`.kv-wa__badge` class** — `components/WaStatusBadge.tsx:118`; no matching rule in `index.css`
   (the WA block at `:1100-1132` styles `.kv-wa`, `.kv-wa-detail`, `.kv-wa.is-locked` only). Remove the class.
3. **Duplicate native `title` on visible text** — `pages/gallery/CameraStudio.tsx:764` (visible name at
   `:756`/`:769`) and `pages/sessions/GroupsPanel.tsx:596` (visible reason at `:597`).
4. **Dual `aria-label` + `title` on the same icon button** — `pages/gallery/PhotoGrid.tsx:107-108`
   and `:116-117`; keep the name, migrate the visual hint per §4.4 #9.
5. **Duplicated `PageHeader` branches** — `pages/gallery/CapturePage.tsx:178/197`,
   `pages/gallery/ChildGalleryPage.tsx:157/179`, `pages/reports/ReportsPage.tsx:154/180`,
   `pages/reports/ReportsTopicsPage.tsx:46/81`, `pages/reports/ReportsParticipantsPage.tsx:40/60`.
6. **Two pending-count badge implementations** — `.kv-rail-badge` (`AppLayout.tsx:270-276`) vs antd
   `Badge count` (`DashboardPage.tsx:134-137`); keep one.
7. **Per-site tooltip delays** — `RowActions.tsx:88,159`; remove in favour of the shared constant.
8. **`(title)` on the WA locked badge** (`WaStatusBadge.tsx:113`) is *not* redundant today (it is the
   only locked-reason explanation), but should be replaced, not duplicated, when `Hint` gains a
   `disabledReason` prop.

---

## 6. Tests referencing old markup (update when migrating)

| Test | Lines | Coupling | Action |
|---|---|---|---|
| `components/WaStatusBadge.test.tsx` | `42-57` (`.kv-wa-detail`, `.ant-popover-hidden`), `239` (`role="tooltip"`), `246-256` (focus opens detail), `324-341` (`aria-disabled`, native `title`) | Heavily coupled to Popover markup and to `title=` | Update selectors to `.kv-info-popover` if the wrapper adds a class; keep functional assertions (fetch-on-open, cache, focus, lock) unchanged; move the locked-reason assertion to `Hint`'s sr-only/`disabledReason` once migrated |
| `components/WaConnectModal.test.tsx` | `193,221,247,267` | `closest('.ant-popover')` for Popconfirm | Unaffected by Hint migration; update only if Popconfirm is consolidated |
| `pages/users/UsersPage.test.tsx:104`, `pages/users/ResetTokensPanel.test.tsx:241,270` | `.ant-popover` Popconfirm helpers | Same as above |
| `pages/sessions/GroupsPanel.test.tsx:411` | `aria-describedby="kv-member-add-children-hint"` | Pins the authored description pattern | Must keep working — `Hint`/`InfoPopover` must not overwrite caller-authored `aria-describedby` |
| `pages/reports/ReportsTopicsPage.test.tsx:34` | `toHaveClass('kv-row-action')` | Class-based icon lookup | Keep `.kv-row-action` class when wrapping with `Hint` |
| `pages/sessions/SessionsPage.test.tsx:126` | comment on icon `aria-label` joining accessible name | Name semantics | Keep `aria-label` unchanged |
| `components/PhotoCapture.test.tsx:210` | `aria-label` on video | Control name | Unaffected |
| ~20 page tests (`Pager.test.tsx:24`, `ActivitiesPage.test.tsx:130,151,192,210,272`, `FramesPage.test.tsx:117,133,149,200`, `MissionsPage.test.tsx:182,…`, `SchoolsPage.test.tsx:112,…`, `ChildrenPage.list.test.tsx:90,…`, `UsersPage.test.tsx:420,540`, `ProgramsPage.test.tsx:98,…`, `TopicsPage.test.tsx:126,…`, `SessionPickTable.test.tsx:43`, `SessionsPage.test.tsx:59`, `sessions.integration.test.tsx:89,120`) | `getByTitle('2')` | antd Pagination's own page-number `title`, **not app code** | Do not migrate; exempt from the native-title rule. Keep as-is |

---

## 7. Final note

The audit found **no second implementation of `EmptyState`, `PageHeader`, `StatusChip` or `RefreshButton`**
— the codebase is already well consolidated for those. The real duplication is in the *hint layer*:
seven raw `Tooltip` wrappers, one raw `Popover`, five native-title icon labels and one hand-authored
sr-only reason pattern, with no shared primitive. Introducing `Hint` + `InfoPopover` (§4) and applying
the migration map removes the WA-vs-icon inconsistency that prompted this audit without changing any
visible copy or accessible name.
