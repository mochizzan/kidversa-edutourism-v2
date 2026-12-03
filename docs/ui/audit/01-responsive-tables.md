# Audit 01 — Responsive table behavior

**Date:** 2026-11-26
**Scope:** read-only audit of `frontend/src` table/list rendering. No source file was modified.
**Method:** full grep of `frontend/src/pages` + `frontend/src/components` for `columns=`, `responsive:`, `ellipsis`, `fixed:`, `scroll={{ x:`, `<Table`, `<DataTable`; direct reads of every column definition, the shared wrapper, its CSS, and all co-located tests. Working-tree edits in `frontend/src/pages/sessions/*` and `frontend/src/locales/*` were treated as user work and read only.

**Contract reference:** `docs/ui/2026-11-26-responsive-redesign-plan.md:56-103` (§2.1 breakpoints, §2.2 record cards). Everything below is evidence, not implementation.

---

## 0. Headline correction to the brief

**There is not a single `responsive:` column declaration anywhere in `frontend/src`.**
Grep for `responsive:` returned zero matches; the only `responsive` occurrences are an i18n `maxTagCount="responsive"` (`frontend/src/pages/sessions/controls.tsx:83`) and CSS comments (`frontend/src/pages/dashboard/dashboard.css:3`, `:309`; `frontend/src/pages/sessions/session-detail.css:706`). antd's column-level `responsive: ['md'|'lg']` hiding API is therefore **not** the cause of missing data.

The actual cause is the opposite: **every column is always rendered**, but the table is given a hard `scroll.x` wider than the viewport and a `fixed: 'right'` action column is pinned over the remaining space. Data is not hidden by breakpoint rules — it is pushed off-screen behind a horizontal scroll strip, and `ellipsis: true` makes some values unreachable *even after scrolling*.

There are **17 `DataTable` usages** and **exactly one raw antd `<Table>`** — the one inside the shared wrapper (`frontend/src/components/DataTable.tsx:128`). Every list in the app goes through `DataTable`.

---

## 1. Inventory of all table pages

Widths below are the declared `width` values. "auto" means no `width` was declared and antd distributes the remainder of `scroll.x`. Fixed-width sums match `scroll.x` where noted.

| # | File / line of columns | Columns (width, flags) | `fixed: 'right'` | `scroll.x` | DataTable at |
|---|---|---|---|---|---|
| 1 | `frontend/src/pages/sessions/SessionsPage.tsx:123-189` | name 200 `ellipsis`, program 150 `ellipsis`, date 110, location 150 `ellipsis`, status 110, groups 80, members 90, actions 148 (only when `canManage`, pushed at `:170-189`) | `:175` (actions, 148) | `:261` **1038** | `:255` |
| 2 | `frontend/src/pages/sessions/SessionPickTable.tsx:44-73` | name auto, program auto, date 110, location auto, status 110, actions 92 | `:62` (actions, 92) | `:98` **920** | `:92` |
| 3 | `frontend/src/pages/programs/ProgramsPage.tsx:301-394` | name 220, description 240 `ellipsis`, badge 180, topics 80, activities 90, status 110, eligibility 150, actions 122 | `:381` (actions, 122) | `:476` **1020** | `:470` |
| 4 | `frontend/src/pages/topics/TopicsPage.tsx:353-444` | order 90, name 220, description 240 `ellipsis`, program 180, badge 180, status 110, actions 122 | `:425` (actions, 122) | `:535` **920** | `:529` |
| 5 | `frontend/src/pages/activities/ActivitiesPage.tsx:290-361` | order 90, name 200, program 180, topic 160, indicator 240 `ellipsis`, actions 92 | `:343` (actions, 92) | `:466` **1000** | `:460` |
| 6 | `frontend/src/pages/missions/MissionsPage.tsx:297-357` | name 200, program 180, topics 240, actions 92 | `:336` (actions, 92) | `:459` **860** | `:453` |
| 7 | `frontend/src/pages/frames/FramesPage.tsx:285-339` | image 80, name 220, programs auto, actions 92 | `:323` (actions, 92) | `:425` **800** | `:419` |
| 8 | `frontend/src/pages/children/ChildrenPage.tsx:421-505` | name 180, age 70, school 160 `ellipsis`, motherName auto `ellipsis`, motherWa auto, status 110, actions 122 (conditional, `:473-505`) | `:479` (actions, 122) | `:606` **1010** | `:600` |
| 9 | `frontend/src/pages/users/UsersPage.tsx:164-232` | name 170 `ellipsis`, email 200 `ellipsis`, role 110, decision 110, school 150 `ellipsis` (SA only, `:189-200`), status 100, actions **176** | `:215` (actions, 176) | `:410` **1020** | `:404` |
| 10 | `frontend/src/pages/users/ResetTokensPanel.tsx:67-130` | user auto, code auto, expires auto, status auto, actions 92 — **actions column has NO `fixed`** (`:107-109`) | none | `:153` **760** | `:147` |
| 11 | `frontend/src/pages/schools/SchoolsPage.tsx:92-157` | schoolName 220 `ellipsis`, country 140 `ellipsis`, city 140 `ellipsis`, status 120, createdAt 140, actions 122 | `:136` (actions, 122) | `:255` **940** | `:249` |
| 12 | `frontend/src/pages/consent/ConsentListPage.tsx:164-219` | child 180 `ellipsis`, group 160 `ellipsis`, status 150, respondent 180 `ellipsis`, time 170, actions 92 | `:196` (actions, 92) | `:332` **930** | `:326`; `rowSelection` `:333-342` (44px column) |
| 13 | `frontend/src/pages/gallery/GalleryPage.tsx:113-145` | child 220 `ellipsis`, group 190 `ellipsis`, school auto `ellipsis`, consent 170, actions 126 | `:137` (actions, 126) | `:181` **880** | `:176`; `onRow` click handler `:182-188` |
| 14 | `frontend/src/pages/dashboard/SchoolSummaryTable.tsx:37-87` | schoolName 220 `ellipsis`, status 96, children 110, open 96, finished 100, reports 100 (sum = 722) | none | `:103` **722** | `:98` |
| 15 | `frontend/src/pages/reports/BatchSendPanel.tsx:230-288` (matrix) | child auto, topic auto (conditional, `:232`), complete 100, narrative 90, missions 80, photo 90, links 140, actions 92 | `:273` (actions, 92) | `:386` **720** | `:380`; `rowSelection` `:387-392` |
| 16 | `frontend/src/pages/reports/BatchSendPanel.tsx:290-326` (result) | child auto, topic auto (conditional, `:292`), status 320 — **copy-URL `RowAction`s are nested inside the status cell render at `:306-321`, not an `actions` column** | none | `:426` **640** | `:421` |
| 17 | `frontend/src/pages/reports/ReportsTopicsPage.tsx:59-76` | topic auto, actions 92 | `:65` (actions, 92) | **none** | `:98` — the only table without `scroll.x` |

### Cross-cutting inventory facts

- `ellipsis: true` appears in **9 pages**: `SessionsPage:128,145,147`, `ProgramsPage:319`, `TopicsPage:386`, `ActivitiesPage:335`, `ChildrenPage:447,454`, `UsersPage:165,166,196`, `SchoolsPage:98,105,112`, `ConsentListPage:165,170,183`, `GalleryPage:118,125,126`, `SchoolSummaryTable:43`. The wrapper documents the reveal mechanism: "Long cells truncate with a native title tooltip (`ellipsis` on the column)" — `frontend/src/components/DataTable.tsx:13`. Two columns add their own `title` on links: `SessionsPage:131`, `GalleryPage:120`.
- All 17 tables set `pagination={false}` (`SessionsPage:260`, `SessionPickTable:97`, `ProgramsPage:475`, `TopicsPage:534`, `ActivitiesPage:465`, `MissionsPage:458`, `FramesPage:424`, `ChildrenPage:605`, `UsersPage:409`, `ResetTokensPanel:152`, `SchoolsPage:254`, `ConsentListPage:331`, `GalleryPage:180`, `SchoolSummaryTable:102`, `BatchSendPanel:385,425`, `ReportsTopicsPage:102`). Paging, where it exists, is a separate `Pager` component outside the table.
- Only two tables use `rowSelection`: `ConsentListPage:333-342` (with `columnWidth: 44` and per-row `disabled`) and `BatchSendPanel:387-392` (select-all used heavily by tests, §4).
- `sortable` columns needing a header click exist in `ProgramsPage:306`, `TopicsPage:360,373`, `ActivitiesPage:298,311`, `MissionsPage:303`, `FramesPage:296`, `ChildrenPage:426`.
- `RowActions` icon buttons are hard-locked to **26 × 26 px** at `frontend/src/components/row-actions.css:22-30`. The global ≤768px `min-height: 44px` rule (`frontend/src/index.css:1424-1433`) cannot override them because of specificity (`.kv-row-actions .kv-row-action.ant-btn` = 0,3,0 vs `.ant-btn` = 0,1,0), and the rule sets `height`, not just `min-height`.

---

## 2. What is unreachable at 375 px and 768 px

**Geometry used.** Page gutter is `var(--kv-space-4)` = 16 px at ≤768 px (`frontend/src/index.css:41`, `:1390-1393`), so the table container is ~343 px at 375 px and ~736 px at 768 px (minus 2 px border, `frontend/src/components/data-table.css:12-16`). A `fixed: 'right'` column is pinned and overlays the right edge: the *data* viewport is container width minus fixed action width (minus 44 px selection column where present). When antd `sticky` is on, the horizontal scrollbar is antd's **10 px div** (`--kv-scrollbar-size: 10px`, `frontend/src/index.css:52`; styled at `frontend/src/components/data-table.css:64-104`), not a native scrollbar.

**Critical distinction.** Horizontal scrolling recovers *off-screen columns* but **never recovers the full text of an `ellipsis: true` cell** — the cell itself keeps its declared width with `text-overflow: ellipsis` (`frontend/src/components/data-table.css:171-174` applies the same treatment to skeletons; antd applies it to `.ant-table-cell`). The only reveal is a native `title` tooltip (`DataTable.tsx:13`), which does not exist on touch and is not keyboard-focusable. So for ellipsized values, horizontal scrolling is **not** even a partial path on a phone.

| # | Page | 375 px phone (343 px container) | 768 px portrait tablet (736 px container) | Is h-scroll the only path? |
|---|---|---|---|---|
| 1 | Sessions (`1038`, fixed 148) | Data viewport ~195 px: only the first 200 px name cell (ellipsized) is visible; program, date, location, status, groups, members are off-screen. Full name/program/location values are unrecoverable on touch. | Data viewport ~588 px: name, program, date and ~128 px of location visible; status, groups, members off-screen. Full location unrecoverable on touch. | Yes for off-screen columns; **no path at all** for ellipsized full text on touch. |
| 2 | SessionPick (`920`, fixed 92) | Data viewport ~251 px: name (~202) and ~49 px of program visible; location and status off-screen. | Data viewport ~644 px: name, program, date, ~130 px of location visible; status (~110) off-screen. | Yes. The 10 px sticky strip is the only affordance. |
| 3 | Programs (`1020`, fixed 122) | Data viewport ~221 px: only part of the 220 px name cell; description (ellipsized), badge, both counts, status, eligibility off-screen. | Data viewport ~614 px: name + description + ~154 px of badge visible; topics, activities, status, eligibility off-screen. Full description unrecoverable on touch. | Yes / no path for description. |
| 4 | Topics (`920`, fixed 122) | Data viewport ~221 px: order (90) + ~131 px of name; description, program, badge, status off-screen. | Data viewport ~614 px: order, name, description + ~64 px of program; badge and status off-screen. Full description unrecoverable on touch. | Yes / no path for description. |
| 5 | Activities (`1000`, fixed 92) | Data viewport ~251 px: order (90) + ~161 px of name; program, topic, indicator off-screen. | Data viewport ~644 px: order, name, program, topic visible; indicator (240, ellipsized) off-screen. Full indicator unrecoverable on touch. | Yes / no path for indicator. |
| 6 | Missions (`860`, fixed 92) | Data viewport ~251 px: name (200) + ~51 px of program; topics (list of pills) off-screen. | Data viewport ~644 px: name + program + topics (620 px) all visible; ~124 px of h-scroll remains but no data is lost. | Yes at 375; at 768 the scroll is cosmetic, data fits. |
| 7 | Frames (`800`, fixed 92) | Data viewport ~251 px: image (80) + ~171 px of name; program badges off-screen. | Data viewport ~644 px: image + name + ~344 px of the 408 px auto program column; the tail of a long program-pill list can be off-screen. | Yes (marginal at 768). |
| 8 | Children (`1010`, fixed 122) | Data viewport ~221 px: name (180) + ~41 px of age; school, mother name, mother WA, status off-screen. Full school/mother name unrecoverable on touch. | Data viewport ~614 px: name, age, school + ~204 px of the 368 px mother-name cell; mother WA and status off-screen. Full mother name unrecoverable on touch. | Yes / no path for ellipsized names. |
| 9 | Users (`1020`, fixed **176**) | Data viewport **167 px**: only part of the 170 px ellipsized name cell. Email, role, decision, school, status all off-screen. The pinned action column alone eats **51% of the 343 px viewport**. | Data viewport ~560 px: name, email, role + ~80 px of decision; school and status off-screen. Full name/email/school unrecoverable on touch. | Yes / no path for ellipsized text. **Worst fixed-column ratio in the app.** |
| 10 | ResetTokens (`760`, actions **not fixed**) | Table is 760 px wide; ~417 px of h-scroll. user and code (~167 each) visible; expires, status and the reveal/revoke buttons are entirely off-screen with **no pinned affordance** — the primary row actions are invisible on a phone. | Table 760 px ≤ 736 px? No — 24 px of scroll; nearly everything visible, but actions still sit at the far right edge. | Yes, and here even the action column needs h-scroll. |
| 11 | Schools (`940`, fixed 122) | Data viewport ~221 px: only part of the 220 px ellipsized school-name cell; country, city, status, createdAt off-screen. Full school name/country/city unrecoverable on touch. | Data viewport ~614 px: name, country, city + ~114 px of status; createdAt off-screen. | Yes / no path for ellipsized text. |
| 12 | Consent (`930`, fixed 92 + selection 44) | Data viewport ~207 px: ~180 px child + ~27 px of group; status, respondent, time off-screen. Selection checkbox and actions are visible. Full child/group/respondent unrecoverable on touch. | Data viewport ~600 px: child, group, status + ~110 px of respondent; time off-screen. | Yes / no path for ellipsized text. |
| 13 | Gallery (`880`, fixed 126) | Data viewport ~217 px: part of the 220 px ellipsized child link; group, school, consent status off-screen. Full child/group/school unrecoverable on touch. | Data viewport ~610 px: child, group, school (174 px auto) visible; consent status (170) off-screen. | Yes / no path for ellipsized text. |
| 14 | SchoolSummary (`722`, no fixed) | Table 722 px, ~379 px of h-scroll; school name (220, ellipsized) + status (96) visible; children, open, finished, reports counts off-screen. | 722 px ≤ 736 px → no scroll, all six columns visible. | Yes at 375 (and no reveal path for the school name). |
| 15 | BatchSend matrix (`720`, fixed 92 + selection) | Data viewport ~219 px: child (64) + topic (64) + part of complete (100); narrative, missions, photo, links off-screen. The pinned "open report" action is visible. | 720 px ≤ 736 px → no h-scroll, all columns effectively visible. | Yes at 375; not at 768. |
| 16 | BatchSend result (`640`, no fixed) | Table 640 px, ~297 px of h-scroll; child and topic visible, but the 320 px status cell — which **contains the copy-URL buttons** (`BatchSendPanel.tsx:306-321`) — is mostly off-screen and the copy actions require h-scroll. | 640 px ≤ 736 px → all visible. | Yes at 375. |
| 17 | ReportsTopics (no `scroll.x`) | Two columns auto-fit the 343 px container; topic name (~251 px) wraps and the 92 px pinned action is visible. **No data is hidden.** | Same, no scroll. | No — this is the control case proving the problem is `scroll.x` + fixed columns, not the table itself. |

**Summary of unreachable information classes**

1. **Off-screen columns** — reachable only by dragging the 10 px antd sticky scroll bar (`data-table.css:64-104`) or a trackpad swipe; there is no visible "scroll for more" hint and no keyboard-focusable scroll affordance.
2. **Ellipsized values** — full text exists only in a native `title` tooltip (`DataTable.tsx:13`) or a `title` on a link (`SessionsPage:131`, `GalleryPage:120`). On touch and for keyboard users these values are **unreachable by any path**, including h-scroll.
3. **Row actions** — pinned and visible in 15 of 17 tables, but at 26 × 26 px (`row-actions.css:22-30`); in `ResetTokensPanel` they are not pinned and disappear entirely at 375 px.
4. **Sorting** — sort controls live only in `<th>` cells (e.g. `TopicsPage.test.tsx:166-181`); when a card list replaces the table there is no sort control unless one is added.

---

## 3. Root cause in the shared `DataTable`

1. **P0 — No non-table render path at all.** `frontend/src/components/DataTable.tsx:117-138` has exactly two branches: `SkeletonTable` when `booting`, otherwise `<Table>`. There is no container measurement, no threshold, and no card/list renderer. Every caller's `scroll.x` is passed straight through via `...rest` (`:137`), so the wrapper actively propagates the overflow instead of adapting it. This is the single root cause of findings 1–3 in §2.

2. **P0 — Sticky + fixed columns make h-scroll the sole discovery mechanism.** `sticky = true` is the default (`DataTable.tsx:110`) and is applied at `:132`. `data-table.css:12-16` hides the container's overflow, while `:64-104` explicitly rebuilds antd's div-based horizontal scrollbar (10 px tall per `index.css:52`). The action columns are pinned (`data-table.css:44-62` gives them opaque backgrounds and a seam shadow), so they visually imply "this is the whole row" while consuming 92–176 px of a 343 px viewport.

3. **P1 — Skeleton is a different geometry and is clipped, not scrollable.** `SkeletonTable` (`:49-101`) copies every column, including the fixed-width action column, into a flex row (`:62-72`, `:83-98`). The wrapper is `overflow: hidden` (`data-table.css:139-144`). On a phone, off-screen skeleton cells are simply clipped with no scroll path, and the loading state shows N columns where the eventual table shows two — violating the plan's "skeleton in the same slots" rule (`docs/ui/...plan.md:100`). It also ignores `rowSelection` and `ellipsis` entirely.

4. **P1 — Breakpoint source is wrong.** `useStickyOffset` uses a viewport media query `(max-width: 1024px)` (`DataTable.tsx:31,35-47`) for sticky offset only. There is no container query; the plan requires a `record` container threshold of 880 px and `ResizeObserver` as source of truth (`plan.md:60-72`). With the 288 px rail collapsed to a drawer at ≤1024 px (`index.css:1347-1364`), a 1024 px viewport yields ~992 px of content — already close to the 880 px threshold — so viewport and container behaviour diverge.

5. **P1 — Native-title truncation policy is baked into the wrapper's contract.** `DataTable.tsx:13` documents hover-only reveal; `data-table.css:163-174` repeats ellipsis for the skeleton. Nothing in the wrapper offers a touch path to a truncated value.

6. **P2 — Conditional columns are page-built, not wrapper-aware.** `SessionsPage:170-189` mutates the `columns` array after declaration; `ChildrenPage:473-505` and `UsersPage:189-200` spread conditional columns. Any card renderer must derive from the final array on every render and must key actions by `key === 'actions'` (plan §2.2, `plan.md:98`) — which fails for `BatchSendPanel:306-321`, where the interactive copy buttons live inside a `status` cell render.

7. **P2 — Row-level click behaviour would be lost.** `GalleryPage:182-188` attaches navigation via `onRow` and explicitly guards `closest('a, button')` to avoid double navigation. The wrapper forwards `onRow` through `...rest` but a card renderer must call it and keep the same guard.

---

## 4. Behaviour currently locked by tests

### `DataTable.test.tsx` does not exist

A glob of `frontend/src/components/**/*.test.tsx` lists 17 component test files (`WaStatusBadge`, `Pager`, `AppLayout`, …) but **no `DataTable.test.tsx`**. No test references `kv-table-skeleton` or `kv-table__refetch`. The wrapper's first-load skeleton, refetch bar and sticky offset are therefore **untested** — a redesign must add those tests rather than preserve existing ones.

### Behaviour locked indirectly by page tests (a redesign must keep these green)

| Locked behaviour | Evidence |
|---|---|
| A real `<table>` with `columnheader` cells exists in desktop/jsdom mode; sticky header is mirrored into `.ant-table-sticky-holder`, so tests deliberately skip it | `frontend/src/pages/dashboard/DashboardPage.test.tsx:29-31`, `:405-417`; `frontend/src/pages/users/UsersPage.test.tsx:168-174`, `:264`; `frontend/src/pages/activities/ActivitiesPage.test.tsx:154-155`; `frontend/src/pages/topics/TopicsPage.test.tsx:101,166,180`; `frontend/src/pages/frames/FramesPage.test.tsx:93,152`; `frontend/src/pages/missions/MissionsPage.test.tsx:131,206`; `frontend/src/pages/programs/ProgramsPage.test.tsx:122`; `frontend/src/pages/children/ChildrenPage.list.test.tsx:119`; `frontend/src/pages/reports/BatchSendPanel.test.tsx:101` |
| Row values are scoped to a `<tr>` via `closest('tr')` + `within(row)` | `DashboardPage.test.tsx:419-424`; `UsersPage.test.tsx:162-166` |
| Sorting is performed by **clicking the column header** and asserting `aria-sort` | `ActivitiesPage.test.tsx:154-165`; `TopicsPage.test.tsx:166-185`; `FramesPage.test.tsx:93,152` |
| `rowSelection` has a **select-all header checkbox at index 0** and exact checkbox counts | `BatchSendPanel.test.tsx:176-178`, `:236-238`, `:307`, `:337`, `:363`, `:393`; `ConsentListPage.test.tsx:250-256` (4 boxes = 1 header + 3 rows, index 3 disabled) |
| Empty state renders by translated text, not by role, and never a stuck spinner | `BatchSendPanel.test.tsx:142-163`; `ReportsTopicsPage.test.tsx:51`; `ResetTokensPanel.test.tsx:155`; `UsersPage.test.tsx:216`; `GalleryPage.test.tsx:112`; `DashboardPage.test.tsx:217,455` |
| Row actions are reachable by **accessible name** (`aria-label` on the 26 px icon button), e.g. "Buka rapor" | `BatchSendPanel.test.tsx:103-106`; `RowActions.tsx:72-85` |

### Test-environment traps

- `frontend/src/test/setup.ts:41-47` installs a **no-op `ResizeObserver`** that never fires its callback. A hook that waits for an observer measurement will keep its initial state forever in jsdom.
- `frontend/src/test/setup.ts:27-39` stubs `matchMedia` to always return `matches: false`, so `useStickyOffset()` (`DataTable.tsx:35-47`) is always 0 in tests.
- jsdom's default `window.innerWidth` is 1024 (> 880). If the container-width fallback initializes to `window.innerWidth`, **all existing tests stay in table mode** and remain green. If it initializes to `0` or any value < 880, every table/columnheader/checkbox assertion above breaks across ~10 test files. This must be an explicit design decision, not an accident.

---

## 5. Proposed minimal-change fix (W1 ownership, aligned with `plan.md:74-103`)

**Single file to change first:** `frontend/src/components/DataTable.tsx` (+ new `RecordList.tsx`/CSS). No page needs to change for the engine to work — every page already passes full `columns` and `dataSource`.

1. **Measure the container, once, in `DataTable`.** Add `const RECORD_BREAKPOINT = 880` and a `useContainerWidth` hook attached to the existing `.kv-table` div (`DataTable.tsx:124`). Initialize with `window.innerWidth` so jsdom (1024) and SSR stay in table mode. Subscribe with `ResizeObserver`; on each entry take `contentRect.width` (or `borderBoxSize`), fall back to `window.innerWidth` when RO is unavailable/never fires. Keep `useStickyOffset` for the table branch only.

2. **Mutually exclusive render branches.** When `width < 880`:
   ```tsx
   <div className="kv-table kv-table--records" ref={ref}>
     <RefetchBar />                              // existing :125-127, unchanged
     <RecordList columns={columns} rows={rows}
       rowKey={rowKey} rowSelection={rowSelection}
       primaryKey={mobilePrimary} onRow={onRow}
       empty={empty} locale={locale} loading={loading} />
   </div>
   ```
   Otherwise render the existing `<Table>` unchanged (`:128-138`). **Do not render both with `display:none`** — antd would still build fixed-column DOM and duplicate interactive elements, violating `plan.md:101-102`.

3. **`RecordList` rendering rules** (`plan.md:78-92`):
   - `<ul class="kv-record-list" role="list" aria-label={…}>`, one `<li class="kv-record-card">` per row using `rowKey`.
   - Head: the `rowSelection` checkbox (labelled, `disabled` from `getCheckboxProps(row)`, wired to `onChange(keys)`) + the **primary column** (first column, or `mobilePrimary`). Call the column's own `render(value, row, index)` so antd `<Link>`s (e.g. `SessionsPage:129-143`, `GalleryPage:119-122`) are reused as the title — do **not** wrap them in another `<a>` (nested anchors). Do not repeat the primary in `<dl>`.
   - `<dl class="kv-record-card__facts">` with one `<div><dt>{title}</dt><dd>{render(...)}</dd></div>` for **every other non-actions column**, including `ellipsis` columns — now with no truncation, so the value is actually readable. Null/undefined falls back to the same `render` output as the table.
   - Footer: columns with `key === 'actions'` render into `.kv-record-card__actions`; CSS raises hit areas to ≥40 px inside cards. Visible text labels require the `RowAction` labelled variant (W2, `plan.md:110`); W1 can rely on the existing `aria-label` (`RowActions.tsx:77`) and larger hit area. **Exception to handle explicitly:** `BatchSendPanel:306-321` has `RowAction`s inside a `status` cell render — they will land in `<dd>` and must also get the enlarged hit-area CSS via a descendant selector, not the `actions` footer.
   - Spread `onRow(row)` props onto the `<li>` (keeps `GalleryPage:182-188` navigation and its `closest('a, button')` guard).
   - Empty state: render the same `empty ?? <EmptyState title={t('empty')} />` used at `DataTable.tsx:134`. Loading: keep the same refetch bar; **replace** `SkeletonTable` with card-shaped skeleton slots (head + N facts + actions) in card mode, preserving the sr-only label from `:74-75`.

4. **Sorting in card mode (small addition, P1).** Six pages have `sorter: true` columns. Render a compact toolbar above the list with one button per sortable column that calls the same `onChange(pagination, filters, sorter)`; set `aria-sort` on it. This keeps the capability without a hidden `<th>`. jsdom stays in table mode, so existing header-click tests are unaffected.

5. **Announce the mode switch (P2).** `plan.md:51-52` flags the missing live announcement; add an `aria-live="polite"` sr-only line when `isRecord` flips, e.g. "Tampilan daftar kartu"/"Card list view".

### antd / tooling pitfalls to avoid

- **Do not use antd's `responsive: ['md']` on columns.** It removes columns from the DOM entirely (data loss) and keys off viewport breakpoints, not the container — contrary to `plan.md:69-72`. There are none in the codebase today (§0); keep it that way.
- **`fixed: 'right'` requires `scroll.x`** (`antd ^5.29.3`, `frontend/package.json:19`). When switching to cards, do not mount a `<Table>` with `fixed` columns but no `scroll`, or antd will warn/misalign. Keep the `scroll` prop only in the table branch.
- **Sticky mirrors the header.** antd renders a second `<table>` inside `.ant-table-sticky-holder`; `DashboardPage.test.tsx:29-31` filters it out. Keep exactly one real table in desktop mode.
- **`ResizeObserver` is a no-op in tests** (`test/setup.ts:41-47`); initialization must be deterministic. Add new W1 tests that stub RO with a callback (or inject a `containerWidth` override prop) to exercise card mode, and assert: all columns present, checkbox wired, actions in footer, empty/skeleton slots, no duplicate buttons, `role="list"`.
- **jsdom `window.innerWidth === 1024`** means card mode is invisible to the current suite unless explicitly forced; do not infer "tested" from a green run.
- **Column arrays are mutated/spread conditionally** (`SessionsPage:170-189`, `ChildrenPage:473-505`, `UsersPage:189-200`); derive cards from the final array every render, never memoize on a stale identity.
- **`render` signature** is `(value, row, index)` and `dataIndex` can be absent (`key: 'actions'`, `key: 'badge'`, `key: 'image'` etc.). Use `column.dataIndex` to compute the value; pass `undefined` for key-only columns; call `render` rather than reading raw values so pills/avatars/links/popconfirms survive.
- **`rowSelection.columnWidth: 44`** (`ConsentListPage:339`) is table-only; in cards the checkbox needs its own accessible label and ≥40 px hit area.
- **Never nest the actions `<RowActions>` inside the primary `<a>`** — several rows contain `<Button>`/`<Popconfirm>` (`RowActions.tsx:88-109`) and nesting interactive elements is invalid HTML and breaks the double-navigation guard.
- **Hover-only tooltips** on 26 px buttons (`RowActions.tsx:88`, `row-actions.css:22-30`) must gain focus/touch equivalents per `plan.md:104-110` (W2), otherwise card-mode actions stay unlabelled for touch users.

---

## 6. Prioritized findings

### P0 — blocks the user-reported symptom

1. **No responsive fallback exists.** `DataTable.tsx:117-138` only ever renders a skeleton or an antd table; 16 of 17 tables declare `scroll.x` 640–1038 px (`§1` table), so on a 343 px phone most columns require horizontal scrolling. Root cause of every "data is hidden" report.
2. **Ellipsized values are unreachable on touch and keyboard.** `DataTable.tsx:13` + 17 `ellipsis: true` declarations (`§1`): even after scrolling, the full text is only in a native `title`. Affects names, descriptions, schools, mothers' names, indicators.
3. **Fixed action columns consume the scarce width and are 26 px.** `row-actions.css:22-30`, e.g. `UsersPage.tsx:214-215` (176 px = 51% of a 375 px viewport); `index.css:1424-1433` cannot override it. `ResetTokensPanel.tsx:107-109` has no fixed column, so its actions vanish entirely on a phone.
4. **Horizontal scroll is a 10 px antd div, with no hint.** `data-table.css:64-104`, `index.css:52`; `.kv-table .ant-table-container { overflow: hidden }` (`data-table.css:12-16`). Not a usable touch target, not keyboard reachable.

### P1 — must be handled by the redesign to avoid regressions

5. **Skeleton geometry mismatches and clips on small screens.** `DataTable.tsx:49-101`, `data-table.css:139-174`.
6. **`rowSelection` and nested actions are non-uniform.** `ConsentListPage.tsx:333-342`, `BatchSendPanel.tsx:387-392`, and the nested copy buttons at `BatchSendPanel.tsx:306-321` (no `actions` key).
7. **Sorting lives only in `<th>` cells.** `TopicsPage.tsx:360,373`, `ActivitiesPage.tsx:298,311`, etc.; locked by `TopicsPage.test.tsx:166-185`.
8. **Test environment hides card mode by default.** `test/setup.ts:27-47` (no-op RO, `matches:false`); jsdom `innerWidth` 1024. Existing assertions (`DashboardPage.test.tsx:29-31,405-424`; `BatchSendPanel.test.tsx:176-178`; `ConsentListPage.test.tsx:250-256`) all assume table DOM.
9. **Viewport breakpoint used instead of container width.** `DataTable.tsx:31-47` vs `plan.md:60-72`.

### P2 — consistency / follow-up

10. **Row click semantics must be carried over.** `GalleryPage.tsx:182-188`.
11. **No live announcement when layout switches.** `plan.md:51-52`.
12. **Conditional column arrays and `role`/`title` affordances need a consistency pass** (`SessionsPage.tsx:170-189`, `ChildrenPage.tsx:473-505`, `UsersPage.tsx:189-200`, `RowActions.tsx:88`, `data-table.css:171-174`).

---

**Files read (no changes made):** `docs/ui/2026-11-26-responsive-redesign-plan.md`; `frontend/src/components/{DataTable.tsx,data-table.css,RowActions.tsx,row-actions.css}`; `frontend/src/test/setup.ts`; `frontend/src/index.css`; `frontend/package.json`; all 17 table column definitions and their co-located tests listed in §1 and §4.
