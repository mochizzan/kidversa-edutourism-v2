# 02 — Touch targets & page chrome audit

**Date:** 2026-11-26
**Scope:** read-only static audit of `frontend/src` (React 19 + Ant Design 5 + TypeScript).
**Contract:** `docs/ui/2026-11-26-responsive-redesign-plan.md` §2.3 — *"Minimum interactive target: 44 × 44 px on `(hover: none)`, `pointer: coarse`, and ≤768 px. Icon buttons may look 32 px but must own a 44 px hit area. Hover-only information must also appear on focus and, for icon-only controls, be present in the accessible name."*
**Thresholds:** WCAG 2.5.8 (AA) = 24 × 24 CSS px minimum (with spacing exception); project = 44 × 44.
**Method:** source/CSS reading only. No browser was run and no file under `frontend/src` was modified. Computed sizes below are derived from declarations + the CSS used-value algorithm; items marked *verify in browser* need a real layout check (jsdom does not compute CSS).

---

## 0. Executive summary

| # | Finding | Severity |
|---|---|---|
| F1 | **Zero touch-media support.** `(hover: none)` / `(pointer: coarse)` / `any-pointer` have **0 matches** in `frontend/src`. Every 44 px rule is viewport-only (`@media (max-width:768px)`), so a 820 px portrait tablet with a coarse pointer gets desktop-sized (16–32 px) targets. | **P0** |
| F2 | Row actions are 26 px wide: `row-actions.css:22-30`. At ≤768 the global `min-height:44px` clamps the *height* to 44, but **width stays 26 px** — the plan's "icons stay 26 × 26" is only half correct (see §2). | **P0** |
| F3 | Table-cell links, gallery links, progress links and several `<Button size="small">` controls have **no hit-area declaration at all** (16–24 px tall); they are not covered by the global `.ant-btn` rule because they are anchors. | **P0** |
| F4 | Pagination's 44 px rule covers **only numbered items** (`.ant-pagination-item`); prev/next and the size changer stay ~32 px. `Pager.tsx` has no `simple` mode and no `responsive` prop. | **P1** |
| F5 | `PageHeader` never stacks: `Flex` sets `justify="space-between"` (`PageHeader.tsx:14`) and `.kv-page-header` (`index.css:869-875`) has **no mobile override**. | **P1** |
| F6 | Modal close buttons are 32 px (`.kv-member-add`) or antd default (~22–24 px) everywhere else; the "44 px on touch" promise exists only at ≤640 px. | **P1** |
| F7 | Hover-only affordances are everywhere (40 `:hover` rules, antd `Tooltip`/`Popover`, native `title=`); `:focus-visible` exists globally but `:active`/touch equivalents and `Hint`/`InfoPopover` do not. | **P1** |

---

## 1. Undersized interactive controls

Legend: **PASS-24** = meets WCAG 2.5.8 minimum; **FAIL-24** = below 24 px; **FAIL-44** = below the contract's mobile/coarse target.

### 1.1 Row actions and card actions

| Control | JSX evidence | CSS that sets the size | Size | Verdict |
|---|---|---|---|---|
| `RowAction` (all table action icons: edit / open / close / delete / reveal / revoke) | `components/RowActions.tsx:72-85` (`size="small"`, `icon={icon}`, `aria-label`); rendered at `pages/sessions/SessionRowActions.tsx:77-118`, `pages/users/ResetTokensPanel.tsx:110-128` and every master list | `components/row-actions.css:22-30` → `width:26px; height:26px; min-width:26px; padding:0` | 26 × 26 at >768; **26 × 44** at ≤768 (see §2) | PASS-24 / **FAIL-44** (width never grows) |
| `RowActionGroup` overflow trigger (EllipsisOutlined) | `components/RowActions.tsx:174-181` | same rule `row-actions.css:22-30` | 26 × 26 → 26 × 44 | **FAIL-44** |
| `RowActionsDivider` | `RowActions.tsx:117-119` | `row-actions.css:9-14` → `width:1px; height:16px; margin:0 5px` | 1 × 16 | Not interactive (`aria-hidden`), but consumes 11 px of the fixed action column |
| Group-card actions (edit / add members / delete) | `pages/sessions/GroupsPanel.tsx:226-257` | `pages/sessions/session-detail.css:357-363` → `height:26px; padding-inline:6px` | 26 px tall, text-wide | PASS-24 / **FAIL-44** at 641–768; clamped to 44 at ≤768 via global min-height |
| Member-row actions (assess / gallery / remove) | `pages/sessions/GroupsPanel.tsx:281-309` | `session-detail.css:480-486` → `height:26px` | 26 px tall | PASS-24 / **FAIL-44** (same clamping caveat) |
| Groups section "add" button | `GroupsPanel.tsx:181-188` | `session-detail.css:258-263` → `height:28px` | 28 px | PASS-24 / **FAIL-44** |

### 1.2 Links in table cells and cards

These are anchors, so the global `.ant-btn { min-height:44px }` block (`index.css:1424-1433`) **does not apply**.

| Control | JSX evidence | CSS evidence | Size | Verdict |
|---|---|---|---|---|
| Session name (primary column link) | `pages/sessions/SessionsPage.tsx:129-133` | `pages/sessions/sessions.css:15-20` — `display:block`-less inline `<a>`, `overflow/text-overflow/white-space` only; **no height/min-height** | ~16–20 px tall (body line-height `index.css:74-75`) | **FAIL-24** |
| Gallery child name link | `pages/gallery/GalleryPage.tsx:120` | `pages/gallery/gallery.css:22-32` — `inline-block`, no min-height | ~16–20 px | **FAIL-24** |
| Gallery "open" row link | `pages/gallery/GalleryPage.tsx:139` | `gallery.css:41-49` — `inline-flex`, `font-size:12px`, no min-height | ~18 px | **FAIL-24** |
| Dashboard pending-approvals chip | `pages/dashboard/DashboardPage.tsx:134` | `dashboard.css:75-88` → `min-height:32px` | 32 px | PASS-24 / **FAIL-44** (not in global list) |
| Dashboard per-session progress link | `pages/dashboard/OverviewCards.tsx:83` | `dashboard.css:114-121` → colour/weight only, no size | ~16 px | **FAIL-24** |
| Report readiness link | `pages/reports/ReportsPage.tsx:250` | no dedicated rule; plain `<Link>` | ~16 px | **FAIL-24** |
| Member assess/gallery links wrapping small buttons | `GroupsPanel.tsx:284-293` | `session-detail.css:480-486` → 26 px button inside `<Link>` | ~26 px | PASS-24 / **FAIL-44** |
| Session detail nav links (Gallery / Reports) | `pages/sessions/SessionDetailPage.tsx:221-228` | `session-detail.css:58-74` → `height:32px`; `session-detail.css:731-733` raises to 44 only at **≤640** | 32 px at 641–768 | PASS-24 / **FAIL-44** at 641–768 |

### 1.3 Icon-only buttons and small buttons

| Control | JSX evidence | CSS evidence | Size | Verdict |
|---|---|---|---|---|
| Photo grid: candidate / delete (icon-only, `title` present) | `pages/gallery/PhotoGrid.tsx:104-120` | `size="small"` → antd controlHeightSM 24; `node_modules/antd/lib/button/style/index.js:121,398` sets `minWidth:controlHeight`, `height:controlHeight`. No project override; global min-height clamps only the height at ≤768 | 24 × 24 (>768), 24 × 44 (≤768) | PASS-24 / **FAIL-44** |
| Photo editor zoom in/out (icon-only) | `components/profile/PhotoEditorModal.tsx:302-303,320-321` | no `.kv-crop-*` button rule in `components/profile/PhotoEditorModal.css` | 24 × 24 → 24 × 44 | **FAIL-44** |
| Settings gear in rail/drawer | `components/AppLayout.tsx:500-508` | `index.css:669-673` (`.kv-rail-icon-btn.ant-btn`, no size) | 32 × 32 → 32 × 44 | PASS-24 / **FAIL-44** |
| Rail collapse toggle | `AppLayout.tsx:536-546` | `index.css:198-202` (no size) | 32 × 32 → 32 × 44 | PASS-24 / **FAIL-44** (hidden ≤1024 anyway: `index.css:1347-1350`) |
| Mobile burger | `AppLayout.tsx:557-565` | `index.css:1425-1431` lists `.kv-burger` for `min-height:44px`; no min-width | 32 × 44 | PASS-24 / **FAIL-44** width |
| Impersonation "Exit" (`size="small"`, icon + text) | `AppLayout.tsx:581-588` | `index.css:1474-1476` (no size) | 24 px tall → 44 at ≤768 | PASS-24 / **FAIL-44** on desktop touch |
| Filter clear link (`size="small"`, `padding-inline:0`) | `components/FilterBar.tsx:33-35` | `index.css:1232-1236` | 24 px tall → 44 at ≤768 | PASS-24 / **FAIL-44** |
| Auth promo dots (decorative carousel buttons) | `pages/auth/AuthPromo.tsx:89-97` | `auth.css:617-626` → `width:30px; height:26px` | 30 × 26 | PASS-24 / **FAIL-44** |
| Dashboard card-header period `Segmented` | `pages/dashboard/AnalyticsCharts.tsx:69-79` | antd `node_modules/antd/lib/segmented/style/index.js:33-35` → label height `controlHeight − 2×trackPadding` ≈ 26 px; **no project `.ant-segmented-item` override** and not in the global list | ~26 px | PASS-24 / **FAIL-44** |

### 1.4 Tabs, pagination, modal close

| Control | JSX evidence | CSS evidence | Size | Verdict |
|---|---|---|---|---|
| Pagination numbered items | `components/Pager.tsx:24-42` | `index.css:1435-1441` sets 44 × 44 | 44 × 44 at ≤768 | PASS-44 (mobile only) |
| Pagination **prev / next / size changer** | `Pager.tsx:29-30` (`showSizeChanger`) | **No rule** for `.ant-pagination-prev`, `.ant-pagination-next`, `.ant-pagination-item-link`, `.ant-pagination-options`, `.ant-pagination-options-size-changer`; antd default ≈32 px (`Pagination.js:54,68` uses `xs` only when `responsive`, which `Pager.tsx` never sets) | ~32 px | PASS-24 / **FAIL-44** |
| Modal close — add-member dialog | `GroupsPanel.tsx:625` (Modal) | `session-detail.css:550-562` → 32 × 32; `session-detail.css:688-699` → 44 × 44 **only ≤640** | 32 px at 641–768 | PASS-24 / **FAIL-44** |
| Modal close — all other modals | `ConfirmDialog.tsx:52`, `SettingsModal.tsx:31`, `UserModal.tsx:127`, `WaConnectModal.tsx:166`, `PhotoEditorModal.tsx:169`, `SessionMetaModal.tsx:76`, `GroupsPanel.tsx:378,506,625,787`, `ResetPasswordModal.tsx:193`, `ImpersonationModal.tsx:59` | **No `.ant-modal-close` rule anywhere except** `session-detail.css:551,558,688,695` → antd default icon button (~22–24 px). Global `.ant-btn` rule does not match `.ant-modal-close` | ~22–24 px | **FAIL-24 / FAIL-44** (*verify in browser*) |
| Auth login/register tabs | `pages/auth/AuthLayout.tsx:57-72` | `auth.css:181-195` → `min-height:34px`; the phone block `auth.css:845-930` sizes inputs/radio/submit but **not `.kv-auth__tab`** | 34 px | PASS-24 / **FAIL-44** |
| antd Tabs (Users / Assessment / Reset-password) | `UsersPage.tsx:453-473`, `AssessmentPage.tsx:410-412`, `ResetPasswordModal.tsx:199-202` | **No `.ant-tabs-*` rule in any project CSS** (grep: 0 matches outside `index.css:781-835` breadcrumbs); inherits antd tokens | token-driven, unverified | **FAIL-44 risk** — needs explicit rule |
| Breadcrumb links | `components/Breadcrumbs.tsx:133-145` | `index.css:1405-1422` sets `height:44px; line-height:44px` at ≤768; plain-text crumbs at >768 (`index.css:781-785`, 16 px) pass only because contract is mobile-first | 44 at ≤768, 16 otherwise | PASS-44 at ≤768; **fails on coarse devices >768** |

---

## 2. Does the global `@media (max-width:768px) { .ant-btn { min-height:44px } }` rule win?

**Evidence:**
- Global rule: `index.css:1424-1433` (selector list includes `.ant-btn` at 0,1,0).
- Competing rule: `components/row-actions.css:22-30`, `.kv-row-actions .kv-row-action.ant-btn` at **0,3,0**, declaring `width:26px; height:26px; min-width:26px`.
- Import order: `main.tsx:3` imports `index.css`; `RowActions.tsx:34` imports `row-actions.css`. Order does not decide this conflict.

**Precise answer:** it is **not a simple specificity win in either direction** — the two rules touch different properties:

1. For `height`, the more specific `row-actions.css` rule (0,3,0) **wins** over any same-property declaration of lower specificity. The global rule does not declare `height`, so no conflict exists.
2. The global rule declares **`min-height:44px`**, a *different* property. Per the CSS sizing algorithm, `min-height` clamps the used height upward: `used height = max(height, min-height)`. Because `row-actions.css` never declares `min-height`, the 44 px value applies. So at ≤768 the button is **44 px tall**, not 26 px.
3. For width, the global rule declares **no `min-width`** for `.ant-btn`. `row-actions.css:25` declares `min-width:26px` at 0,3,0, so the used width is **26 px**. antd's own `minWidth: token.controlHeight` (`node_modules/antd/lib/button/style/index.js:121`) is also overridden by 0,3,0.

**Net result at ≤768: a 26 × 44 px hit area.** It clears WCAG 2.5.8 in both axes (26 ≥ 24) but fails the project's 44 × 44 contract in width. **The plan's §1.2 statement that the icons "stay 26 px wide/tall" is inaccurate — only the width stays 26 px.** Verify in a real browser before relying on this.

The same clamping applies to:
- `.kv-session-page .kv-group-card__actions .ant-btn { height:26px }` — `session-detail.css:357-363` (0,2,0 vs 0,1,0) → 44 tall, text-wide.
- `.kv-session-page .kv-member__actions .ant-btn { height:26px }` — `session-detail.css:480-486` → 44 tall, text-wide.
- `.kv-session-link { height:32px }` — `session-detail.css:58-74`, plus an explicit `min-height:44px` at ≤640 (`session-detail.css:731-733`) → 44 only ≤640.
- `.kv-dash__pending { min-height:32px }` — `dashboard.css:75-88`; it is an `<a>`, so neither rule applies → 32 px everywhere.

**Other specificity traps:**
- `FilterBar.tsx:55` sets inline `width`, beaten only by `index.css:1327-1329` `.kv-filter-field { width:100% !important; }`. This works but is the `!important` hack flagged in plan T1.9.
- `PageHeader.tsx:14` uses antd `Flex justify="space-between"`. antd emits utility classes (`.ant-flex-justify-space-between`, `node_modules/antd/lib/flex/style/index.js:76-82`) at runtime with 0,1,0 specificity; a plain `.kv-page-header { justify-content:... }` override (also 0,1,0) is injection-order dependent. Use `.kv-shell .kv-page-header` (0,2,0) or change the component props.

---

## 3. Page chrome at ≤768 px

| Question | Evidence | Verdict |
|---|---|---|
| Does `PageHeader` stack title/actions? | `PageHeader.tsx:14` — `<Flex justify="space-between" align="flex-start" gap="middle" wrap>`; `index.css:869-875` `.kv-page-header { display:flex; justify-content:space-between }`; `index.css:912-916` `.kv-page-actions { flex-wrap:wrap }`; **no `@media` rule targets `.kv-page-header`** (grep: none) | **No.** Actions stay right-aligned; only the inner `Space` wraps. At 360 px the primary action can land alone on a 44 px line, not full-width. Plan T1.6 unimplemented. |
| Do `FilterBar` fields wrap / go full-width? | `FilterBar.tsx:29-39`; `index.css:1186-1202` (column tray + `flex-wrap:wrap` row); `index.css:1322-1330` (`width:100% !important` at ≤768); `index.css:1424-1433` gives `.ant-input` / `.ant-select-selector` 44 px | **Yes**, but via `!important` over the inline width. The `Input.Search` submit button keeps ~32 px width (only `min-height` is set), and the clear link is small (`FilterBar.tsx:33`, `index.css:1232-1236`). |
| Does `Pager` wrap? | `Pager.tsx:24-42`; `index.css:1174-1179` `.kv-pager { flex-wrap:wrap; justify-content:flex-end }`; `index.css:1435-1441` | **Partially.** It wraps, but there is no `simple` mode ≤576, no stacked size changer, and prev/next/options stay ~32 px. `showTotal` text can push the pager to a second row. Plan T1.8 unimplemented. |
| Do card headers wrap correctly? | `dashboard.css:17-28` `.kv-dash .ant-card-head { min-height:46px }` / `.ant-card-extra { padding:9px 0 }`; `AnalyticsCharts.tsx:69-79` puts a `Segmented` in `extra`; **no `.ant-card-head` media rule** in `dashboard.css:309-347` | Header chrome does not wrap; the segmented control shrinks to ~26 px tall and there is no mobile card-head rule. |
| Do any buttons disappear? | `index.css:279-282` collapsed rail chevron/subwrap `display:none`; `index.css:296-315` collapsed-rail school/user text hidden; `index.css:1347-1350` rail hidden ≤1024 but drawer re-renders the same nav (`AppLayout.tsx:609-625`); `index.css:1446-1450` brand wordmark hidden ≤380 with `aria-label` preserved (`AppLayout.tsx:304`); `session-detail.css:749-752` group-card action **icons** hidden ≤640 (text labels remain); `session-detail.css:518-520` empty-state art hidden; `auth.css:815-818` promo copy hidden; `auth.css:328` radio pseudo-element hidden | **No functional button is removed at ≤768.** Icon hiding at ≤640 is intentional and labels survive. |
| Is data lost off-screen? | 16 tables use `scroll={{ x: … }}` with 640–1038 px widths, e.g. `SessionsPage.tsx:261` (1038) with `fixed:'right'` actions at `SessionsPage.tsx:171-188`; full list: `ActivitiesPage.tsx:466`, `SchoolSummaryTable.tsx:103`, `ChildrenPage.tsx:606`, `GalleryPage.tsx:181`, `FramesPage.tsx:425`, `TopicsPage.tsx:535`, `ConsentListPage.tsx:332`, `ResetTokensPanel.tsx:153`, `UsersPage.tsx:410`, `MissionsPage.tsx:459`, `BatchSendPanel.tsx:386,426`, `ProgramsPage.tsx:476`, `SessionPickTable.tsx:98`, `SchoolsPage.tsx:255`, `SessionsPage.tsx:261` | **Yes** — columns are reachable only by horizontal scroll of a sticky action table; no record-card renderer exists yet (`DataTable.tsx:103-141` renders `<Table>` only). Plan W1/T1.1 unimplemented. |

---

## 4. Hover-only affordances / missing coarse-pointer handling

**Global gap:** grep for `(hover: none)`, `(pointer: coarse)`, `any-pointer`, `any-hover` across `frontend/src` returns **0 matches**. Every touch rule in `index.css:1389-1442` is viewport-gated (`max-width:768px`). A coarse-pointer device wider than 768 px gets none of them.

### 4.1 CSS hover-only state changes

| Rule | Evidence | Touch equivalent |
|---|---|---|
| `.kv-dash__pending:hover` (border + colour) | `dashboard.css:90-93` | none (link state invisible until tapped) |
| `.kv-progress-row__head a:hover` | `dashboard.css:119-121` | none |
| `.kv-session-link:hover` + icon colour | `session-detail.css:82-89` | none (`:focus-visible` only comes from global `index.css:79-82`) |
| Gallery child link underline on hover | `gallery.css:34-38` | none — on touch the link is identified by colour/weight alone |
| Gallery open-arrow nudge | `gallery.css:56-62` | decorative only |
| Row action hover backgrounds / danger reveal | `row-actions.css:32-35,46-49,56-59` | none; destructive intent is invisible until hover (`row-actions.css:51-59`) |
| Auth tab hover colour | `auth.css:197-199` | none (active tab has background, others do not) |
| Auth dot `::before` hover | `auth.css:640` | none; dots are 30 × 26 px (`auth.css:617-626`) |
| Camera resume / frame chip hover | `capture.css:191-193`, `capture.css:299-301` | none; frame chip has `.is-selected` so selection is safe |
| Sticky scrollbar hover | `data-table.css:92-97` | decorative |
| WA badge border on hover | `index.css:1116-1118` | none (badge text always states status — good) |

`gallery.css:17-20` already pairs `:hover` with `:focus-within` — the pattern to copy elsewhere.

### 4.2 Tooltip / Popover / `title=` inventory

| Primitive | Evidence | Touch behaviour |
|---|---|---|
| `Tooltip` on row actions | `RowActions.tsx:88` (label/reason, `mouseEnterDelay={0.35}`), `RowActions.tsx:159` (group trigger) — tooltip is attached to a `<span className="kv-row-action__target">` (`RowActions.tsx:91,160`), not the button. Accessible name is in `aria-label` (`RowActions.tsx:77,178`) and disabled reason in sr-only (`RowActions.tsx:103-107`), so the a11y name is fine, but **tapping executes the action immediately and never reveals the label** | No `(hover:none)` strategy; no visible text labels in record cards yet |
| `Tooltip` on shell icon buttons | `AppLayout.tsx:500-508` (settings), `536-546` (rail toggle), `557-565` (burger) | Icon-only on touch; names are in `aria-label`; the rail itself is hidden ≤1024 so only burger/gear matter on phones |
| `Popover` on WA status badge | `WaStatusBadge.tsx:104-121`, `trigger={['hover','focus']}` | Focus works with keyboard; touch tap fires `onClick` (opens connect modal for SA) rather than showing detail; ADMIN's locked state is inert but only explained by `title` (`WaStatusBadge.tsx:113,112`) |
| Native `title` on **interactive** controls | `AppLayout.tsx:206` (collapsed group `<Link>`), `AppLayout.tsx:263` (collapsed rail `<Link>`), `WaStatusBadge.tsx:113` (Button), `PhotoGrid.tsx:108,117` (Buttons), `SessionsPage.tsx:131` (Link), `GalleryPage.tsx:120` (Link) | No hover on touch; where full text is also in the DOM (`SessionsPage.tsx:131-133`, `GalleryPage.tsx:120-122`, `PhotoGrid` has `aria-label`) it is acceptable per contract §2.4; otherwise not |
| Native `title` on **non-focusable** elements | `AppLayout.tsx:271` (pending badge span — sr-only duplicate at 273-275), `StatusPill.tsx:30` (`<Tag title>`), `GroupsPanel.tsx:596` (blocked-reason span) | Unreachable by keyboard or touch; contract §2.4 forbids `title` as the only carrier of essential information |

---

## 5. Proposed fixes (concrete selectors / component changes)

All selectors below are written to win specificities from §2 without `!important`.

### 5.1 One touch media query for both coarse pointers and small viewports

```css
/* index.css — replace the viewport-only block at 1389-1442 */
@media (max-width: 768px), (hover: none), (pointer: coarse) {
  /* shared 44px rules */
}
```
Keep `min-height:44px` **and add `min-width:44px`** to each control class that currently gets only a height (`.kv-burger`, `.kv-rail-icon-btn`, `.ant-pagination-prev .ant-pagination-item-link`, etc.). Keep the existing `prefers-reduced-motion` block unchanged.

### 5.2 44 px hit areas without visually oversized buttons (pseudo-element expansion)

For the icon-only desktop table cluster, keep the 26 px visual box but give each target a transparent 44 × 44 overlay:

```css
@media (hover: none), (pointer: coarse), (max-width: 768px) {
  .kv-row-actions .kv-row-action.ant-btn {
    position: relative;       /* 0,3,0 — beats row-actions.css:22-30 on new properties */
  }
  .kv-row-actions .kv-row-action.ant-btn::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 44px;
    height: 44px;
    transform: translate(-50%, -50%);
    /* no pointer-events:none — clicks on the pseudo-element are clicks on the button */
  }
}
```

Caveats to verify in-browser:
- `data-table.css:12-16` puts `overflow:hidden` on `.ant-table-container`, and antd ellipsis cells clip; a pseudo-element extending outside the 26 px button can be clipped at cell edges. If clipped, fall back to `width:44px; height:44px; min-width:44px; display:inline-flex; align-items:center; justify-content:center` on the button (icon stays 14 px, so it still *looks* quiet) and widen the `fixed:'right'` column (`SessionsPage.tsx:174` currently `width:148`).
- The tooltip wrapper is `.kv-row-action__target` (`RowActions.tsx:91`); keep `position:relative` on the **button**, not the span, so the overlay belongs to the click target.
- Neighbouring buttons sit 2 px apart (`row-actions.css:6`); 44 px overlays will overlap. Either increase `gap` on coarse pointers or use `RowActionGroup` to collapse the cluster.

Where a visible label already exists, prefer **labelled buttons** over pseudo-element expansion (per contract §2.3): add a `variant?: 'icon' | 'labelled'` prop to `RowAction`/`RowActions` in `RowActions.tsx`, rendering `<Button>{label}</Button>` with `min-height:44px` in record cards, and flatten `RowActionGroup` (`RowActions.tsx:148-185`) into an inline list there.

### 5.3 PageHeader stacking

`PageHeader.tsx:14` — drop `justify="space-between"`/`align="flex-start"` (or compute from `useBreakpoint`) and add:

```css
@media (max-width: 768px), (pointer: coarse) {
  .kv-shell .kv-page-header {        /* 0,2,0 — beats antd's flex utility class */
    flex-direction: column;
    align-items: stretch;
  }
  .kv-page-actions { width: 100%; }
}
@media (max-width: 480px) {
  .kv-page-actions > .ant-btn-primary { flex: 1 1 100%; }
}
```

### 5.4 FilterBar and Pager

- `FilterBar.tsx:55` — replace inline `style={{ width }}` with `style={{ '--kv-filter-field-width': `${width}px` } as CSSProperties}` plus `.kv-filter-field { width: var(--kv-filter-field-width, 220px) }`; then `index.css:1327-1329` can drop `!important`.
- Give `.ant-input-search .ant-input-search-button` a `min-width:44px` and `.kv-filterbar__clear.ant-btn` horizontal padding ≥8 px on coarse pointers.
- `Pager.tsx:24-42` — add `simple` at ≤576 (via `useBreakpoint`) and `responsive` so antd can size down deliberately; add CSS:

```css
@media (max-width: 768px), (pointer: coarse) {
  .ant-pagination .ant-pagination-prev .ant-pagination-item-link,
  .ant-pagination .ant-pagination-next .ant-pagination-item-link,
  .ant-pagination .ant-pagination-item,
  .ant-pagination .ant-pagination-options .ant-select-selector {
    min-width: 44px;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .kv-pager { justify-content: flex-start; }
}
```

### 5.5 Links, tabs, modal close

```css
@media (max-width: 768px), (pointer: coarse) {
  /* table/card links — otherwise 16–26px tall */
  .kv-sessions-name > a,
  .kv-gallery-child-link,
  .kv-gallery-open,
  .kv-progress-row__head a,
  .kv-dash__pending,
  .kv-session-link {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }
  .kv-auth__tab,
  .kv-auth__dot { min-width: 44px; min-height: 44px; }
  .ant-modal-close { width: 44px; height: 44px; }
  .ant-modal-close-x { width: 44px; height: 44px; line-height: 44px; }
  .ant-segmented-item,
  .ant-tabs-tab { min-height: 44px; }
}
```
Note `.kv-session-link` already has `height:32px` (`session-detail.css:62`); `min-height:44px` clamps it, so the ≤640-only rule at `session-detail.css:731-733` can be widened. `.ant-modal-close` rule replaces the one-off `.kv-member-add` sizing (`session-detail.css:550-562,688-699`).

### 5.6 Hover-only → focus/touch vocabulary

- Add `:focus-visible` and `:active` companions to `dashboard.css:90,119`, `session-detail.css:82`, `gallery.css:34,56`, `auth.css:197,640`, `row-actions.css:32,46,56` (mirror the good `:focus-within` pattern at `gallery.css:18`).
- Implement `Hint` / `InfoPopover` from plan §2.4 and migrate: `RowActions.tsx:88,159`; `AppLayout.tsx:500,536,557`; `WaStatusBadge.tsx:104-113`; `StatusPill.tsx:30`; `AppLayout.tsx:271`; `GroupsPanel.tsx:596`; `PhotoGrid.tsx:108,117`; `SessionsPage.tsx:131`; `GalleryPage.tsx:120`. Keep all essential text in the DOM; `title` only for static truncated text that is already visible elsewhere.
- On coarse pointers, replace icon-only `PhotoGrid.tsx:104-120` and `PhotoEditorModal.tsx:302-321` with labelled buttons (`icon + text`) rather than relying solely on hit-area expansion.

---

## 6. Prioritized findings list

| Priority | Finding | Evidence | Suggested workstream |
|---|---|---|---|
| **P0** | No `(hover:none)` / `(pointer:coarse)` handling anywhere; all touch sizing is viewport-only | grep = 0 matches; `index.css:1389-1442` | W2 (global CSS) |
| **P0** | Row actions remain 26 px wide; plan misstates the height behaviour | `row-actions.css:22-30`; `index.css:1424-1433`; §2 above | W2 (RowActions) |
| **P0** | Table/card links are 16–26 px and never receive the 44 px global rule | `SessionsPage.tsx:131`, `gallery.css:22-49`, `dashboard.css:75-121`, `OverviewCards.tsx:83` | W1 + W13 |
| **P0** | 16 tables hide columns behind horizontal scroll; no record cards | list in §3; `DataTable.tsx:103-141` | W1 |
| **P1** | Pagination prev/next/size changer below 44; no simple mode | `Pager.tsx:24-42`; `index.css:1435-1441` | W2 |
| **P1** | PageHeader does not stack; primary action not full-width ≤480 | `PageHeader.tsx:14`; `index.css:869-875` | W2 |
| **P1** | Modal close ≤24 px except one dialog ≤640 | `session-detail.css:550-562,688-699`; modal list in §1.4 | W2 |
| **P1** | Icon-only buttons on coarse pointers (PhotoGrid, PhotoEditor, rail gear/burger) | `PhotoGrid.tsx:104-120`, `PhotoEditorModal.tsx:302-321`, `AppLayout.tsx:500-565` | W2/W10 |
| **P1** | Hover-only info with no touch/focus equivalent; mixed tooltip vocabulary | §4; 40 `:hover` rules; `RowActions.tsx:88,159`; `WaStatusBadge.tsx:104-113` | W2/W3/W13 |
| **P2** | Dashboard period `Segmented`, antd Tabs, auth tabs/dots lack 44 px rules | `AnalyticsCharts.tsx:69-79`, `UsersPage.tsx:453-473`, `auth.css:181-195,617-626` | W2/W9/W12 |
| **P2** | `FilterBar` full-width relies on `width:100% !important`; search button stays ~32 px wide | `FilterBar.tsx:55`; `index.css:1327-1329,1232-1236` | W2 |
| **P2** | Session-detail 44 px rule stops at 640, not 768; icons hidden at 640 leave text-only actions | `session-detail.css:731-733,749-752` | W5 |

---

## 7. Limitations

- Static audit only: no browser viewport matrix (320/375/768/820/1024), no computed-style capture, no touch-emulation. Sizes marked *verify in browser* (antd defaults for modal close, Tabs) are inferred from source tokens.
- `frontend/src/pages/sessions/*` contained uncommitted user work; it was read only and is reported as-is.
- No files under `frontend/src` were changed. This document is the only artifact written.
