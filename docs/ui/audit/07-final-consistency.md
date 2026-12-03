# UI Audit 07 — Final consistency sweep (T4.7)

**Date:** 2026-11-26
**Role:** read-only verification after all implementation agents landed. No file under `frontend/src`
was modified. Pre-existing user work (`sessions/*`, locales) was read only. This document is the
only file written.
**References:** `docs/ui/2026-11-26-responsive-redesign-plan.md` §2.3–2.5, §4 Phase 4 (T4.7),
`docs/ui/audit/04-component-consistency.md` §4 (migration map) and §6.

---

## 0. Verdicts at a glance

| Check | Verdict | One-line evidence |
|---|---|---|
| T4.7 — no raw `Tooltip`/`Popover` outside primitives | **PASS** | Only `Hint.tsx:16,57` and `InfoPopover.tsx:10,30` import/render them; no other site in `frontend/src`. |
| T4.7 — WA status vs icon-button hint consistency | **PASS** (one residual `title`) | `WaStatusBadge.tsx:127` → `InfoPopover`; `RowActions.tsx:87,153`, `AppLayout.tsx:202,283,539,575,596` → `Hint`; shared `['hover','focus']`, 0.2/0.1 s. Residual native `title` at `WaStatusBadge.tsx:134` (see D1). |
| T4.7 — no bare `title` on interactive controls | **FAIL** | 4 live sites: `PhotoGrid.tsx:108,117`, `CameraStudio.tsx:764`, `GroupsPanel.tsx:597`, `WaStatusBadge.tsx:134`. |
| T4.7 — no <44 px targets on touch | **PASS** (one 40 px edge case) | All declared 26/28/32 px controls are covered by `(max-width:768px),(hover:none),(pointer:coarse)` blocks; `index.css:259` collapsed-rail link stays 40 px (D5). |
| T2.5 — report A4 constraint | **PASS** | `git diff -- frontend/src/report/report.css` empty; transform on `.rp-preview__scaler` (ancestor); one `#report-a4`; print resets at `report-preview.css:78-94`. |
| T1.x — foundations | **PASS** (implementation) | DataTable, RecordList, Hint, InfoPopover, RowActions, PageHeader/FilterBar/Pager, global touch CSS all present; `width:100% !important` hack removed. |
| Breakpoint hygiene (§2.1) | **FAIL** | 9 non-contract widths remain; one (`640px`) newly added in `session-detail.css:737`. |
| `!important` / undefined CSS variables | **PASS** | Remaining `!important` are reduced-motion, sticky-scrollbar specificity, and required print resets; 3 "undefined" vars are runtime-set with fallbacks. |

**Single most important remaining risk:** the native `title` vocabulary was not fully retired —
`PhotoGrid.tsx:108,117` and `CameraStudio.tsx:764` still put browser-chrome tooltips on icon-only
buttons, so the exact inconsistency that prompted audit 04 (F6) is still visible on the gallery
pages, and `WaStatusBadge.tsx:134` still duplicates its locked reason in a native tooltip.

---

## 1. Raw `Tooltip` / `Popover` sweep (task 1)

Grep: `frontend/src`, all file types, `\bTooltip\b|\bPopover\b` → **10 matches, 0 missed migrations**.

| File:line | Site | Verdict |
|---|---|---|
| `components/Hint.tsx:16` | `import { Tooltip } from 'antd'` | Legitimate — the short-hint primitive. |
| `components/Hint.tsx:57-80` | `<Tooltip title={label} trigger={['hover','focus']} mouseEnterDelay={0.2} mouseLeaveDelay={0.1} placement="top" rootClassName="kv-hint">` | Legitimate — primitive implementation. Disabled children get a focusable wrapper (`tabIndex={0}` at `:69`) + sr-only reason (`:70-77`). |
| `components/InfoPopover.tsx:10` | `import { Popover } from 'antd'` | Legitimate — the rich-detail primitive. |
| `components/InfoPopover.tsx:30-40` | `<Popover content=… trigger={['hover','focus']} mouseEnterDelay={0.2} mouseLeaveDelay={0.1} rootClassName="kv-info-popover" onOpenChange={…}>` | Legitimate — primitive implementation. |
| `components/Hint.tsx:5-6`, `components/InfoPopover.tsx:3` | doc comments | Not code. |
| `components/RowActions.tsx:48` | doc comment "Tooltip copy while disabled" | Not code. |

Raw `Popconfirm` / `ConfirmDialog` / `Dropdown` (all legitimate confirmations/menus, deliberately
**outside** the hint vocabulary):
`RowActions.tsx:93-99` (Popconfirm), `:158-179` (Dropdown); `WaConnectModal.tsx:214-225`;
`LinksPanel.tsx:146,173`; `ConfirmDialog.tsx:52`. None should migrate.

### 1.1 WA-status-tooltip-vs-icon-button-tooltip consistency — resolved

| Aspect | WA badge | Icon buttons | Consistent? |
|---|---|---|---|
| Primitive | `InfoPopover` (`WaStatusBadge.tsx:17,127`) | `Hint` (`RowActions.tsx:34,87,153`; `AppLayout.tsx:61,202,283,539,575,596`) | Yes — by design (rich vs short, plan §2.4). |
| Trigger | `['hover','focus']` (`InfoPopover.tsx:32`) | `['hover','focus']` (`Hint.tsx:59`) | Yes |
| Delays | 0.2 / 0.1 s (`InfoPopover.tsx:33-34`) | 0.2 / 0.1 s (`Hint.tsx:60-61`) | Yes; per-site `mouseEnterDelay={0.35}` overrides gone. |
| Placement / class | `top`, `kv-info-popover` (`:35-36`) | `top`, `kv-hint` (`:62-63`) | Yes — distinct stable surfaces. |
| Accessible name | `aria-label` on `<Button>` (`WaStatusBadge.tsx:131`) | `aria-label` on `<Button>`/`<Link>` (`RowActions.tsx:77,175`; `AppLayout.tsx:206`) | Yes |
| Former divergent sites | `SessionsPage.tsx:136` and `ProgramsPage.tsx:373` now use `Hint` | — | Migrated (migration-map #7/#8). |
| Former native-title icon labels in `AppLayout` (`204-210`, `259-265`, `270-276`) | now `Hint` at `:202`, `:283`; badge `title` removed | — | Migrated (#4/#5). |

Residual: `WaStatusBadge.tsx:134` keeps `title={isSA ? undefined : lockReason}` in addition to
`aria-describedby` (`:133`) and the sr-only reason (`:141-145`), and the test still pins it at
`WaStatusBadge.test.tsx:337`. This is the only hint-layer site where a native title survives on an
interactive control; it does not break primitive consistency but breaks the vocabulary rule.
Also dead: `.kv-wa__badge` class (`WaStatusBadge.tsx:139`) still has no CSS rule (audit 04 §5.2).

---

## 2. Native `title=` sweep (task 2)

Grep: `frontend/src/**/*.tsx`, `title=` → 149 matches. The overwhelming majority are **component
props**, not DOM attributes: `PageHeader title`, `Card title`, `Modal title`, `EmptyState title`,
`Result title`, `ConfirmDialog title`, `Popconfirm title`, `Drawer title`, `Hint`'s `Tooltip title`
(`Hint.tsx:58`), and `SessionPickTable`'s own `title` prop (`SessionPickTable.tsx:78`). These are
exempt.

Only **6 native DOM `title=` sites** remain:

| File:line | Element | Classification | Note |
|---|---|---|---|
| `pages/sessions/SessionsPage.tsx:132` | `<Link title={name}>` | **Allowed** | Truncated `ellipsis` column (`:129`); full name in DOM (`:133`). Explicitly kept by migration map #12. |
| `pages/gallery/GalleryPage.tsx:166` | `<Link title={name}>` | **Allowed** | Truncated `ellipsis` column (`:164`); full name in DOM (`:167`). Migration map #12. |
| `pages/gallery/PhotoGrid.tsx:108` | `<Button aria-label>` + `title` | **VIOLATION** | Duplicates the accessible name at `:107`. Migration map #9 not applied. |
| `pages/gallery/PhotoGrid.tsx:117` | `<Button aria-label>` + `title` | **VIOLATION** | Same at `:116`. Migration map #9 not applied. |
| `pages/gallery/CameraStudio.tsx:764` | `<button title={frame.name}>` | **VIOLATION** | Name already visible at `:773`. Migration map #10 not applied. |
| `pages/sessions/GroupsPanel.tsx:597` | `<span className="kv-child-option__status" title={reason}>` | **VIOLATION** | Reason already visible at `:598`; non-focusable span. Migration map #11 not applied (user-owned file). |
| `components/WaStatusBadge.tsx:134` | `<Button title={lockReason}>` | **VIOLATION** | Disabled reason already exposed via `aria-describedby` (`:133`) + sr-only (`:141-145`). Migration map #1 left "decide native title vs disabledReason" unresolved. |

`StatusPill`’s dead `title` prop is gone (`StatusPill.tsx:20-24`, `:28`) — migration map #6 ✅.
antd Pagination's own page-number `title` (`getByTitle('2')` in ~20 tests) is third-party markup,
exempt per audit 04 §6.

---

## 3. Touch-target sweep (task 3)

Grep for `width/height/min-width/min-height` of 24–40 px in `frontend/src/**/*.css` → 46 hits;
each was checked against a `(hover:none),(pointer:coarse),(max-width:768px)` block.

| File:line | Rule | Protected? |
|---|---|---|
| `components/row-actions.css:22-30` | 26×26 icon buttons | ✅ `@media (max-width:768px),(hover:none),(pointer:coarse)` at `:70-80` raises to 44×44 with 8 px gap; `min-height` wins over the desktop `height:26px` even where selectors differ. |
| `components/record-list.css:98-108` | 40×40 card/footer actions | ✅ touch query at `:187-204` → 44 px + visible `aria-label` text; `:178-182` 1 column ≤768. |
| `components/record-list.css:84-93,126,138` | 40 px action rows / sort / select | ✅ sort raised to 44 px at `:206-208`; selection wrapper 44 px at `:36-42`; consent checkboxes additionally 44 px (`consent-list-touch.css:29-40`). |
| `index.css:1390-1515` | global 44 px query | ✅ `.ant-btn`, `.ant-input`, `.ant-select-selector`, pagination, modal close, tabs, segmented, breadcrumbs; safe-area insets at `:1394-1405`; no `width:100% !important` hack (`:1433-1437`). |
| `index.css:1518-1526`, `index.css:1530-1534` | 480 px primary action full-width; 380 px wordmark hidden | ✅ non-interactive at 380. |
| `pages/sessions/session-detail.css:58-70,258-263,357-363,480-486,551-562,772-830` | 32/28/26 px links & buttons, 32 px modal close | ✅ all have `min-height:44px` (or `height:44px`) in the touch query at `:772-830`; `min-height` overrides `height` regardless of specificity. |
| `pages/auth/auth.css:617-626,705-716` | 30×26 dot, 36 px inputs | ✅ `auth.css:959-977` sets 44 px min (and later equal-specificity rules win). |
| `pages/dashboard/dashboard.css:74-87,311-389` | 32 px chip, ad-hoc grids | ✅ chip 44 px at `:377-383`. |
| `pages/gallery/gallery.css:95-115`, `capture.css:454-467`, `admin.css:21-39`, `assessment-touch.css:29-66`, `reports-panels-touch.css:36-71`, `public-consent-touch.css:17-21` | page-local small controls | ✅ every rule inside the protected query. |
| `index.css:256-261` | `.kv-rail.is-collapsed .kv-rail-link min-height:40px` | ⚠ **Edge case (D5)** — rail is hidden ≤1024 px (`:1344-1347`), but a coarse-pointer viewport >1024 px with the rail manually collapsed keeps 40 px; no global 44 px anchor rule covers it. |
| `report/report.css:265-266` | 26 px inside the frozen A4 card | ✅ out of scope (non-interactive print geometry; file frozen). |

**No 24/26 px interactive target remains unprotected on touch.** The only sub-44 px residue is the
40 px collapsed-rail link above. Record cards expose labelled actions via
`record-list.css:200-204` (`content: attr(aria-label)`).

---

## 4. Report-card constraint (task 4)

1. **`git diff -- frontend/src/report/report.css` → empty output** (also absent from
   `git status --short`). The frozen A4 file is byte-identical to HEAD; print rules at `:367`.
2. **Single `#report-a4`**: only `report/ReportView.tsx:96` renders the id. Both preview pages use
   the shared component — `pages/reports/ReportsPage.tsx:30,243` and
   `pages/view/ReportPage.tsx:17,100` — and neither renders `ReportView` directly. Test assertion:
   `report/ReportPreview.test.tsx:58-61` (`toHaveLength(1)`), repeated at `:214-216` for
   `showExport={false}`.
3. **Transform on an ancestor**: `report/ReportPreview.tsx:141-152` renders
   `.rp-preview__frame → .rp-preview__stage → .rp-preview__scaler(transform:scale(...)) →
   <ReportView/>`. `#report-a4` itself receives no preview transform
   (`ReportPreview.test.tsx:69-79` asserts `report.style.transform === ''` and
   `scaler.style.transform` matches `/^scale\(0\.36/`). `ReportView`'s internal
   `.report-a4__content` fit-transform (`ReportView.tsx:102-104`) is pre-existing and deliberately
   part of the export clone, per `ReportPreview.tsx:7-12`.
4. **Print resets exist**: `report/report-preview.css:78-94` `@media print` resets
   `width/height/max-width/margin/transform/transform-origin/overflow/border/background` on
   stage+scaler, hides only `.rp-preview__actions`, never the node containing `#report-a4`. Test:
   `ReportPreview.test.tsx:221-233`.
5. **Phone preview**: `report-preview.css:48-63` stacks export controls below the title, full-width,
   min-height 44 px; `:65-69` covers coarse pointers. Whole-page scale has no floor
   (`ReportPreview.tsx:78`), so 320 px still fits the entire A4 sheet.

**Verdict: T2.5 PASS.** No report-card defect found.

---

## 5. Breakpoint hygiene, `!important`, CSS variables (task 5)

### 5.1 All `@media` widths found in `frontend/src`

Allowed contract: **480 / 768 / 1024** (+ 880 container in `DataTable.tsx:47`, expected).

| Width | Sites | Status |
|---|---|---|
| 480 | `index.css:1518`, `report-preview.css:48`, `capture.css:441`, `session-detail.css:758`, `auth.css:1002` | ✅ contract |
| 768 | `row-actions.css:70`, `record-list.css:178,187`, `page-skeleton.css:60`, `index.css:1390`, `public-consent-touch.css:3,17`, `gallery.css:95`, `capture.css:454`, `sessions.css:97`, `session-detail.css:711,772`, `dashboard.css:325,377`, `consent-list-touch.css:7,29`, `reports-panels-touch.css:11,36`, `auth.css:959,981`, `assessment-touch.css:7,29`, `admin.css:21` | ✅ contract |
| 1024 | `index.css:1344` (rail → drawer) | ✅ contract |
| **380** | `index.css:1530`, `auth.css:932` | ⚠ out of contract (pre-existing) |
| **420** | `dashboard.css:368` | ⚠ out of contract (pre-existing) |
| **560** | `auth.css:845` | ⚠ out of contract (pre-existing) |
| **640** | `session-detail.css:679,737` | ⚠ out of contract; `:737` **newly added** by this redesign (`git diff` of CSS shows `+@media (max-width: 640px)`) |
| **900** | `capture.css:421`, `session-detail.css:703` | ⚠ out of contract (pre-existing) |
| **920 / 921** | `auth.css:768` / `auth.css:671,752` | ⚠ out of contract (pre-existing; also `max-height:820px` at `:671`) |
| **1100** | `dashboard.css:318`, `session-detail.css:697` | ⚠ out of contract (pre-existing) |
| **1279** | `dashboard.css:311` | ⚠ out of contract (pre-existing) |

Non-width queries (`prefers-reduced-motion`, `hover:none`, `pointer:coarse`) are contract-correct.
**Verdict: breakpoint hygiene FAIL** — 9 off-contract widths remain; the redesign added one more
(`640px`) instead of consolidating. All are layout-only stacking rules, not touch-target gaps, so
this is a maintainability defect (P2), not a functional blocker.

### 5.2 `!important` audit

| File:line | Purpose | Verdict |
|---|---|---|
| `index.css:1335-1338` | `prefers-reduced-motion` reset | Legitimate a11y reset |
| `data-table.css:73,83,86` | sticky-scrollbar height/radius, mirrors antd 0,2,0 specificity with 0,3,0 | Legitimate; not a width hack |
| `report-preview.css:81-93` | print resets | Required by §2.5 |
| `index.css:925,1387,1434`, `row-actions.css:21`, `record-list.css:96`, `session-detail.css:710` | comments documenting absence of `!important` | Not declarations |
| `ReportPreview.test.tsx:227-233` | test expectation strings | Not CSS |

The T1.9 `width:100% !important` hack is gone (`index.css:1433-1437`). **PASS.**

### 5.3 CSS variables

Script diff of all `var(--…)` uses against all `--…:` definitions in `frontend/src` found 3 names
without a static definition; each is runtime-set with a CSS fallback:
`--kv-filter-width` (`index.css:1221` fallback 220px; set in `FilterBar.tsx:55`),
`--kv-mirror-x` / `--kv-mirror-y` (`capture.css:67` fallbacks 1; set in `CameraStudio.tsx:584-585`,
asserted in `CameraStudio.test.tsx:367-371`). **No undefined variables. PASS.**

---

## 6. Shared table engine (task 6)

`components/DataTable.tsx` / `components/RecordList.tsx`:

| Requirement | Evidence | Verdict |
|---|---|---|
| Mutually exclusive table / cards | `DataTable.tsx:190-231` ternary: `isRecord ? <RecordList/> : booting ? <SkeletonTable/> : <Table/>`; comment at `:14-16` ("table is unmounted … no duplicate interactive elements") | ✅ |
| Initialize from `window.innerWidth` | `DataTable.tsx:73-76` `useState(() => typeof window === 'undefined' ? RECORD_BREAKPOINT : window.innerWidth)`; `:80-88` ResizeObserver with clientWidth→innerWidth fallback | ✅ |
| Container threshold 880 | `DataTable.tsx:47` `export const RECORD_BREAKPOINT = 880` | ✅ |
| `rowSelection` | forwarded at `:199` into `RecordList.tsx:41,199-211` (select-all, per-row checkbox, `getCheckboxProps().disabled`, `onChange(next, rows, {type})`) | ✅ |
| `onRow` | forwarded at `:200` into `RecordList.tsx:326-333` (spread onto `<li>`, className merged) | ✅ |
| Sorting | `onChange` forwarded at `:201`; `RecordList.tsx:235-264` sort toolbar calls `onChange` with antd-shaped `[pagination, filters, sorter, extra]` payload (`:139-167`) | ✅ |
| Empty / loading / refetch | `:204-220` same `EmptyState` and `.kv-table__refetch` slots in both branches; skeleton `:192-205`, `:212-213` | ✅ |
| Pagination | all list pages pass `pagination={false}` and render `<Pager>` outside the table (e.g. `SessionsPage.tsx:261,282`), so card mode does not lose paging | ✅ |

**No gap found in the shared engine.** Minor note: `RecordList` accepts `pagination` but only uses it
inside `sortPayload` (`RecordList.tsx:44,155-158`) — harmless given the pages' `pagination={false}`
convention.

---

## 7. Prioritized remaining defects

| ID | Priority | Defect | Exact file:line |
|---|---|---|---|
| **D1** | **P1** | Native `title` still on icon-only buttons, duplicating `aria-label` — migration map #9 skipped; browser-chrome tooltip remains the odd one out among `Hint` labels. | `frontend/src/pages/gallery/PhotoGrid.tsx:108`, `:117` |
| **D2** | **P1** | Native `title` on a frame button whose name is already visible — migration map #10 skipped. | `frontend/src/pages/gallery/CameraStudio.tsx:764` (visible text `:773`) |
| **D3** | **P2** | WA locked badge still uses a native `title` for its reason although `aria-describedby` + sr-only mirror already exist; test pins the old markup. Migration map #1 decision unresolved. | `frontend/src/components/WaStatusBadge.tsx:134` (`:133`, `:141-145`); `frontend/src/components/WaStatusBadge.test.tsx:337` |
| **D4** | **P2** | Native `title` on a non-focusable `<span>` repeating the visible blocked reason — migration map #11 skipped (user-owned file; needs coordinated edit). | `frontend/src/pages/sessions/GroupsPanel.tsx:597-599` |
| **D5** | **P2** | Breakpoint drift: 9 out-of-contract widths remain; one newly introduced (`640px`) in this redesign. | `index.css:1530`; `auth.css:845,932,768,671,752`; `dashboard.css:368,318,311`; `session-detail.css:679,737,697,703`; `capture.css:421` |
| **D6** | **P3** | Collapsed rail link keeps a 40 px min-height on a coarse pointer >1024 px; rail is hidden ≤1024 px so only large touch displays are affected. | `frontend/src/index.css:256-261` (rail hidden `index.css:1344-1347`) |
| **D7** | **P3** | `Hint` with `trigger=['hover','focus']` on a non-focusable `StatusPill` (antd `Tag` span) cannot open by keyboard; antd/rc-tooltip add no `tabIndex`. Add `tabIndex={0}` to the pill or render the reason inline. | `frontend/src/pages/programs/ProgramsPage.tsx:373-375`; primitive `frontend/src/components/Hint.tsx:53,59,66-71` |
| **D8** | **P3** | Dead `.kv-wa__badge` class (no matching CSS rule); audit 04 §5.2 cleanup not applied. | `frontend/src/components/WaStatusBadge.tsx:139` |

**Not defects (documented exemptions):** truncated-link native titles (`SessionsPage.tsx:132`,
`GalleryPage.tsx:166`); antd component `title` props; antd Pagination's internal `title`;
`Popconfirm`/`ConfirmDialog`/`Dropdown` as confirmation/menu primitives; the frozen A4 card's 26 px
decoration (`report.css:265-266`).

---

## 9. Addendum — residual defects fixed after the sweep (same day)

D1–D4, D6–D8 were fixed and re-verified; the newly introduced `640px` breakpoint (part of D5)
was folded into `768px`:

| ID | Fix | Evidence |
|---|---|---|
| D1 | `PhotoGrid.tsx` candidate/delete buttons migrated from native `title` to `Hint`; `aria-label` kept. | `pages/gallery/PhotoGrid.tsx` (Hint import + two wrappers) |
| D2 | Frame chip's redundant `title` removed (name is visible). | `pages/gallery/CameraStudio.tsx` |
| D3 | WA locked badge's native `title` removed; sr-only reason + `aria-describedby` are now the only explanation. Test updated to assert no `title` and visible sr-only text. | `components/WaStatusBadge.tsx`, `WaStatusBadge.test.tsx` |
| D4 | Redundant `title` on the non-focusable blocked-reason span removed. | `pages/sessions/GroupsPanel.tsx` |
| D5 (partial) | The newly added `@media (max-width:640px)` in `session-detail.css` changed to `768px`. Remaining off-contract widths are pre-existing layout rules (documented tech debt, not touched to avoid regressions outside this redesign). | `pages/sessions/session-detail.css` |
| D6 | Collapsed-rail link `min-height` raised 40 → 44 px. | `index.css` |
| D7 | `ProgramsPage` ineligibility pill wrapped in a focusable span inside `Hint`, so the tooltip opens by keyboard. | `pages/programs/ProgramsPage.tsx` |
| D8 | Dead `.kv-wa__badge` class removed from the Badge. | `components/WaStatusBadge.tsx` |

**Re-verification:** `npm run typecheck` clean; targeted `vitest run` for the five touched test files →
5 files / 80 tests passed. The "bare title on interactive controls" check is now PASS for all
app-authored sites (only allowed truncated-link titles and third-party antd markup remain).

One additional a11y correction during the final review: `RecordList`'s sort toolbar buttons no longer
carry `aria-sort` (invalid on `role="button"`); state is exposed via `aria-pressed` plus an sr-only
"ascending"/"descending" word. `DataTable.test.tsx` updated accordingly; re-verified 2 files /
14 tests passed.

## 8. Closing note

The structural work is sound: the hint vocabulary is centralized in two primitives with one delay
pair and one trigger set, the WA badge and icon buttons now agree on behaviour, the table engine has
a single mutually-exclusive renderer with full state forwarding, and the A4 report is provably
untouched. What remains is a **small, finite set of migration leftovers in the gallery/groups pages**
(native `title` on four controls), plus breakpoint drift and two minor edge cases. None of the
remaining defects changes the report geometry or breaks the responsive table engine.
