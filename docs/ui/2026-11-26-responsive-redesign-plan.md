# Responsive UI Redesign — Plan & To-Do

**Date:** 2026-11-26
**Scope:** `frontend/src` (React 19 + Ant Design 5 + i18next)
**Hard constraint:** the report card (`#report-a4`, `src/report/report.css`) stays a
fixed 210 × 297 mm A4 page. It must never reflow or become responsive. Only its
on-screen preview may scale (uniform `transform: scale()`), and print/export must
stay 1:1 A4.

---

## 1. Problem statement (critique summary)

The desktop interface is a careful, quiet editorial system. The responsive layer
was added late and only partially:

1. **Tables hide data instead of re-presenting it.** Every list uses
   `scroll={{ x: … }}` (720–1038 px) with a `fixed: 'right'` action column. On a
   phone or portrait tablet the user sees two or three columns and must
   horizontally scroll a sticky-action table to discover the rest. Several pages
   also rely on `ellipsis`, so names/dates are truncated with no touch path to
   the full value.
2. **Action targets are below the WCAG 2.5.8 minimum.** Row actions are 26 × 26
   px (`row-actions.css`); the global `min-height: 44px` rule at ≤768 px is
   out-specified by `.kv-row-actions .kv-row-action.ant-btn`, so the icons stay
   26 px wide/tall. The fixed action column also eats the little width there is.
3. **Tooltips are implemented four different ways.** `RowActions` uses antd
   `Tooltip` with `mouseEnterDelay={0.35}`; `AppLayout` icon buttons use antd
   `Tooltip` with default delay; `WaStatusBadge` uses a rich `Popover` on
   hover/focus and falls back to a native `title` when locked; `StatusPill`,
   rail badges, and several links use native `title` attributes. The same
   affordance therefore looks, delays, and behaves differently depending on
   where the pointer lands.
4. **Page chrome does not stack.** `PageHeader` relies on `Flex wrap` but keeps
   actions right-aligned and buttons at default height; filter trays, pagers,
   and card headers wrap unevenly. At 360 px the primary action can end up alone
   on a second line at 24 px tall.
5. **Report preview duplication.** `ReportsPage` and the public `ReportPage`
   each hand-roll the same fixed-A4 + `ResizeObserver` scale wrapper. Both work,
   but they drift (borders, max width, export buttons) and neither has a small
   screen "fit to width" affordance beyond the observer.
6. **Breakpoints are ad hoc.** `380 / 420 / 480 / 560 / 640 / 768 / 900 / 920 /
   1024 / 1100 / 1279` all appear. Some components have no mobile rule at all
   (dashboard table, batch-send table, reset-token table, report previews).
7. **Touch-specific states are missing.** Hover-only affordances (tooltips,
   row action labels, desktop rail collapse) have no touch equivalent. There is
   no `(hover: none)` handling anywhere.
8. **A11y gaps follow from the above.** Icon-only buttons at 26 px, native
   `title` on non-focusable elements, `aria-disabled` buttons that still fire
   clicks, tables whose off-screen columns are unreachable to keyboard users
   without horizontal scrolling, and no live announcement when a card list
   replaces a table.

---

## 2. Design contract (binding for this work)

### 2.1 Breakpoints

Use exactly three viewport breakpoints plus one container query:

| Token | Width | Behaviour |
|---|---|---|
| `phone` | ≤ 480 px | single column, 16 px page gutter, condensed labels |
| `mobile` | ≤ 768 px | stacked page chrome, 44 px targets, record cards |
| `compact` | ≤ 1024 px | rail → drawer (existing), 2-column record cards |
| `record` | container < 880 px | any data table renders as record cards |

Tables switch on **container width**, not viewport width, so the 288 px rail,
a collapsed rail, split-screen, and portrait tablets all get the right layout.
`ResizeObserver` is the source of truth; jsdom falls back to
`window.innerWidth`.

### 2.2 Record cards (table replacement)

Below the container threshold a table becomes a semantic list:

```html
<ul class="kv-record-list" role="list" aria-label="Sessions">
  <li class="kv-record-card">
    <div class="kv-record-card__head">
      <a class="kv-record-card__title">…</a>   <!-- primary column -->
      <StatusChip />
    </div>
    <dl class="kv-record-card__facts">
      <div><dt>Program</dt><dd>…</dd></div>
      …
    </dl>
    <div class="kv-record-card__actions"> … 40 px targets … </div>
  </li>
</ul>
```

Rules:
- Every visible table column appears in the card. Nothing is dropped.
- The first column (or `mobilePrimary`) becomes the card title; it is not
  repeated in the facts list.
- `key === 'actions'` columns render in the card footer at ≥40 px targets.
- `rowSelection` renders a labelled checkbox in the card head.
- Empty state, loading skeleton, and refetch bar keep the same slots.
- The `<Table>` stays in the DOM only at/above the threshold; no duplicate
  interactive elements.

### 2.3 Touch & interaction

- Minimum interactive target: 44 × 44 px on `(hover: none)`, `pointer: coarse`,
  and ≤768 px. Icon buttons may look 32 px but must own a 44 px hit area.
- Hover-only information must also appear on focus and, for icon-only controls,
  be present in the accessible name. No essential information in `title` alone.
- Row actions become labelled buttons (icon + text) in record cards; the
  icon-only cluster remains for pointer/desktop tables.

### 2.4 Tooltips & popovers (one vocabulary)

| Primitive | Use | Behaviour |
|---|---|---|
| `Hint` | short label for an icon-only control or truncated value | antd `Tooltip`, `mouseEnterDelay 0.35`, `placement="top"`, also opens on focus, never the only accessible name |
| `InfoPopover` | rich status/detail (WhatsApp connection) | antd `Popover`, hover + focus + click, titled, body uses house type scale |
| native `title` | static truncated text only | allowed only when the full text is already in the DOM; never on an interactive control |

`RowActions`, `AppLayout` rail buttons, `WaStatusBadge`, `StatusPill`, and page
links all migrate to these two primitives.

### 2.5 Report card (non-negotiable)

- `#report-a4` keeps `width: 210mm; height: 297mm; padding: 10mm`, fixed type
  scale, `overflow: hidden`, print rules untouched.
- A single shared `ReportPreview` component owns the scale-to-fit wrapper
  (`ResizeObserver`, `transform: scale`, aspect-preserving box, border).
- At ≤480 px the preview still shows the whole A4 page scaled down; export
  buttons stack below the title and stay 44 px.
- No card-mode, no reflow, no font-size clamp inside `report.css`.

### 2.6 Spacing, type, colour

- Only `--kv-space-*`, `--kv-radius-*`, `--kv-hover`, and the existing palette.
- No new colours, gradients, shadows, or arbitrary px in new CSS.
- Keep the compact type scale; mobile body text may step up to 12/16 px for
  legibility but headings stay at their desktop sizes minus one step at most.

---

## 3. Workstreams & file ownership

Each workstream owns its files exclusively to allow parallel execution.

| # | Workstream | Owns |
|---|---|---|
| W1 | Responsive table engine + record cards + tests | `components/DataTable.tsx`, `components/data-table.css`, new `components/RecordList.tsx` (+ test), `components/DataTable.test.tsx` |
| W2 | Shared primitives: `Hint`, `InfoPopover`, `PageHeader`, `FilterBar`, `Pager`, `RowActions`, `EmptyState`, global CSS | `components/Hint.tsx`, `components/InfoPopover.tsx`, `components/PageHeader.tsx`, `components/FilterBar.tsx`, `components/Pager.tsx`, `components/RowActions.tsx`, `components/row-actions.css`, `components/empty-state.css`, `index.css` |
| W3 | Shell + WhatsApp badge | `components/AppLayout.tsx`, `components/WaStatusBadge.tsx`, `components/WaStatusBadge.test.tsx`, `index.css` shell section (coordinated with W2) |
| W4 | Report preview extraction | `report/ReportPreview.tsx` (+ test), `pages/reports/ReportsPage.tsx`, `pages/view/ReportPage.tsx` |
| W5 | Sessions domain | `pages/sessions/*` (list, detail, groups, controls, css) |
| W6 | Masters domain | `pages/programs/*`, `pages/topics/*`, `pages/activities/*`, `pages/missions/*`, `pages/frames/*` |
| W7 | People & schools | `pages/children/*`, `pages/users/*`, `pages/schools/*`, `pages/profile/*` |
| W8 | Reports & consent flows | `pages/reports/BatchSendPanel.tsx`, `LinksPanel.tsx`, `MissionPanel.tsx`, `NarrativePanel.tsx`, `ReportsParticipantsPage.tsx`, `ReportsTopicsPage.tsx`, `pages/consent/*` |
| W9 | Dashboard & analytics | `pages/dashboard/*`, `pages/dashboard/dashboard.css` |
| W10 | Gallery & camera | `pages/gallery/*`, `pages/gallery/*.css`, `pages/view/GalleryPage.tsx` |
| W11 | Assessment | `pages/assessment/*` |
| W12 | Auth/public pages | `pages/auth/*`, `pages/view/ConsentPage.tsx` |
| W13 | Consistency sweep + docs | audit report, `docs/ui/*`, final grep for native `title` / raw `Tooltip` / 26 px targets |

---

## 4. To-do list

### Phase 0 — Audit ✅ COMPLETE (2026-11-26)
- [x] T0.1 Responsive audit: every route at 320 / 375 / 768 / 1024 / 1440 → `docs/ui/audit/01-responsive-tables.md`
- [x] T0.2 Component-consistency audit (tooltips, buttons, pills, modals, tables, empty states) → `docs/ui/audit/04-component-consistency.md`
- [x] T0.3 Accessibility audit (keyboard, ARIA, focus, touch, contrast, headings) → `docs/ui/audit/05-accessibility.md`
- [x] T0.4 CSS/token audit (hard-coded values, breakpoint drift, dead rules) → `docs/ui/audit/06-css-and-breakpoints.md`
- [x] T0.5 Publish critique + evidence in `docs/ui/2026-11-26-ui-audit.md` (also `02-touch-and-chrome.md`, `03-report-a4.md`)

### Phase 1 — Foundations ✅ COMPLETE
- [x] T1.1 `useContainerWidth` + record-card renderer in `DataTable` (880px container, mutually exclusive with table).
- [x] T1.2 `rowSelection` support in record cards (select-all, per-row disabled, onChange).
- [x] T1.3 Record-card CSS: 1 column ≤768, 2 columns 769–1024, 44 px targets + visible `aria-label` text.
- [x] T1.4 `Hint` + `InfoPopover` primitives with tests (hover+focus, 0.2/0.1 s).
- [x] T1.5 `RowActions` 44 px hit areas on coarse pointers; labelled actions in cards.
- [x] T1.6 `PageHeader` stacks title/actions ≤768; primary action full-width ≤480.
- [x] T1.7 `FilterBar` fields full-width via `--kv-filter-width` (the `!important` hack is gone).
- [x] T1.8 `Pager` simple mode ≤576, 44 px prev/next/size changer.
- [x] T1.9 Global CSS: combined touch query, safe-area insets, 44 px widths, tokens repaired.

### Phase 2 — Shell & report ✅ COMPLETE
- [x] T2.1 Mobile bar: 44 px burger, brand truncation, sticky offset unchanged.
- [x] T2.2 Drawer: focus moves in on open and returns to the burger on close; safe-area padding.
- [x] T2.3 `WaStatusBadge` → `InfoPopover`; locked state inert, explained by sr-only + `aria-describedby` (native `title` retired).
- [x] T2.4 `ReportPreview` shared component; both preview pages use it.
- [x] T2.5 A4 geometry frozen (`git diff report.css` empty), print resets added, PNG/PDF export tests unchanged.

### Phase 3 — Domains ✅ COMPLETE
- [x] T3.1 Sessions list/detail/groups/controls (user's lifecycle edits preserved).
- [x] T3.2 Masters (programs, topics, activities, missions, frames).
- [x] T3.3 Children, users, schools, profile.
- [x] T3.4 Reports flow + consent list/batch send.
- [x] T3.5 Dashboard cards, charts, school summary.
- [x] T3.6 Gallery, child gallery, capture studio (row keyboard access added).
- [x] T3.7 Assessment.
- [x] T3.8 Auth + public consent/gallery.

### Phase 4 — Verification
- [x] T4.1 `npm run typecheck` — clean.
- [x] T4.2 `npm run lint` — no errors (pre-existing warnings only).
- [x] T4.3 `npx vitest run` — 841/841 passed (see `docs/ui/audit/07-final-consistency.md`).
- [x] T4.4 `npx vitest run --config vitest.integration.config.ts` — 14/14 passed.
- [x] T4.5 New tests: DataTable/RecordList (14), Hint/InfoPopover, ReportPreview (13).
- [ ] T4.6 Manual viewport matrix (320/375/414/768/820/1024/1440) — **NOT RUN: no browser tool in this environment.** Static CSS + unit verification only; recommend a real-browser pass before release.
- [x] T4.7 Consistency sweep — `docs/ui/audit/07-final-consistency.md` + residual fixes (native titles retired, newly added 640px breakpoint removed).
- [x] T4.8 Final critique appended in `docs/ui/2026-11-26-ui-audit.md`.

---

## 5. Verification commands

```bash
cd frontend
npm run typecheck
npm run lint
npx vitest run
npx vitest run --config vitest.integration.config.ts
```

## 6. Non-goals

- No backend/API changes.
- No new design system, colour palette, or font.
- No change to the report's A4 geometry or print output.
- No rewrite of business logic or data fetching.
