# UI Audit 05 — Accessibility (WCAG 2.1 AA), current state + redesign plan (read-only)

**Date:** 2026-11-26
**Scope:** `frontend/src/components/**`, `frontend/src/pages/**`, `frontend/src/index.css`,
`frontend/src/router.tsx`, `frontend/src/lib/i18n.ts`, `frontend/index.html`;
plan sections `docs/ui/2026-11-26-responsive-redesign-plan.md` §2.3 and §2.4.
**Constraint honoured:** no file under `frontend/src` was modified. Uncommitted work in
`frontend/src/pages/sessions/*` was read only. Findings are written only to this file.

**Method / caveat.** This is a static code audit plus manual calculation of contrast ratios with the
WCAG relative-luminance formula. No browser/axe run was performed: `frontend/package.json` has no
`axe-core`/`vitest-axe` dependency and no test in `src` invokes axe (grep for `axe` found none).
Ratios below are computed from the literal hex values in `index.css` / `router.tsx`; verify them in
the real rendered states (hover, focus, disabled, `opacity`) during Phase 4.

---

## 0. Prioritized findings

| ID | Priority | WCAG | Finding | Primary evidence |
|----|----------|------|---------|------------------|
| A1 | **P0** | 1.4.3 | `--kv-text-2: #777873` fails AA on white (4.45:1), on `--kv-surface` (4.34:1) and on the rail hover mix (~3.97:1). It is the default secondary text token for 9–11 px metadata, table headers, tags, hints and links. antd's primary button (`#E22F80` + white text) is 4.24:1. | `index.css:20,1005-1009,1026-1030,1204-1223`; `router.tsx:42,48`; `data-table.css:18-25`; `auth.css:187` |
| A2 | **P0** | 3.1.1 | `<html lang="en">` is hard-coded although the app's default and majority locale is `id`; `i18n.languageChanged` only persists the choice and never updates `document.documentElement.lang`. All Indonesian content is pronounced with English rules by screen readers from first paint. | `frontend/index.html:2`; `lib/i18n.ts:37-51`; `AuthLayout.tsx:82-98` |
| A3 | **P0** | 2.1.1 / 4.1.2 | Explanations are attached to **non-focusable** elements: the "not eligible" reason is a `Tooltip` on an antd `Tag`, and the "my assignment" hint is a `Tooltip` on a `<span>`. Neither can be reached by keyboard or touch; on touch there is no hover at all. | `pages/programs/ProgramsPage.tsx:368-375`; `pages/sessions/SessionsPage.tsx:134-140`; plan §2.4 (`:108-122`) |
| A4 | **P1** | 2.1.1 | The gallery table makes the whole row clickable via antd `onRow` but the `<tr>` has no `tabIndex`, role or key handler. Keyboard users have to find the nested name link/action instead; a record-card replacement must not reproduce a click-only `<li>`. | `pages/gallery/GalleryPage.tsx:119-143,182-190`; no `tabIndex`/`onKeyDown`/`role="button"` anywhere in `src` (grep) |
| A5 | **P1** | 2.4.3 / 2.1.2 | The mobile drawer has no app-level focus assertions. antd supplies the trap and focus return, but `onNavigate` closes the drawer **during** route navigation, so the return target can be a burger that is about to unmount/change context. No test covers focus after open, Tab, Esc or link activation. | `AppLayout.tsx:469,557-565,609-625`; `AppLayout.test.tsx:191-219` (id tests only, no focus tests) |
| A6 | **P1** | 1.4.11 / 2.1.1 | Tooltips on icon-only controls use antd's hover-only default, so the visual hint never appears on focus; the WA popover opens on hover+focus but **not click**, so touch users cannot see its detail (tapping the badge opens the connect modal instead). | `RowActions.tsx:88,159`; `AppLayout.tsx:500,536,557`; `WaStatusBadge.tsx:104-117`; `docs/ui/audit/04-component-consistency.md:15-18,69-90` |
| A7 | **P1** | 4.1.3 | State changes are only partly announced: skeletons and error `Alert`s are good, but empty results, the refetch bar, per-card save status and (planned) table→card replacement have no live announcement. No "loading finished" text replaces `aria-busy="true"`. | `DataTable.tsx:74-75,125-126,133-135`; `AssessmentPage.tsx:302-318`; `EmptyState.tsx:24-51`; plan §2.2 `:76-102` |
| A8 | **P1** | 4.1.2 / 1.4.13 | The locked WA badge uses `aria-disabled="true"` but stays focusable and fires a guarded no-op `onClick`; its **only** explanation of the lock is a native `title`. This is the one `aria-disabled` control that still has a handler (guarded correctly), and the rule in plan §2.4 forbids native `title` on interactive controls. | `WaStatusBadge.tsx:110-116`; `index.css:1128-1132`; plan §2.4 `:113-122` |
| A9 | **P1** | 2.5.8 (WCAG 2.2, plan-adopted) | Plan contradicts itself: §2.2 specifies **40 px** card targets, §2.3 requires **44 × 44 px** on `(hover: none)` / `pointer: coarse` / ≤768 px. No `(hover: none)` rule exists in any CSS file; row actions are hard-coded 26 px and out-specify the global 44 px rule. | plan `:89,106-107`; `row-actions.css:22-30`; `index.css:1424-1433`; grep for `hover: none` → none |
| A10 | **P1** | 2.2.2 | The auth promo auto-rotates every 7 s. Motion stops on hover/focus/reduced-motion, but a passive keyboard/screen-reader user has no pause control, and slide text changes are not announced. | `AuthPromo.tsx:48-55,78-86,89-99` |
| A11 | **P2** | 1.3.1 | No table has a caption or explicit `scope="col"`; antd `<Table>` relies on implicit `<th>` association. The planned record cards do specify `<ul role="list" aria-label>` — keep that and add a table caption/aria-label for the desktop branch. | all 17 `scroll={{ x }}` sites, e.g. `SessionsPage.tsx:261`, `DataTable.tsx:128-138`; plan `:78-92` |
| A12 | **P2** | 1.4.11 | Hover/danger colours fail AA for small text: `--kv-coral #FF7873` = 2.57:1 on white (destructive icon hover), `--kv-olive-deep #E22F80` = 4.24:1 (link hover). Disabled row icon `#DCDCD6` = 1.38:1 (exempt as disabled, but the reason must not depend on seeing it). | `row-actions.css:37-40,52-59`; `gallery.css:34-38,56-58`; `session-detail.css:379-382`; `index.css:23,22` |
| A13 | **P2** | 4.1.2 | `StatusPill.title` is a dead native-title prop on a non-focusable Tag; no caller passes it. `AuthPromo` dots have good names, but the language buttons and auth tabs at ≤560 px are still 34 px tall. | `StatusPill.tsx:20-33`; `auth.css:181-190,845-930` |
| A14 | **P2** | 1.3.1 / 4.1.2 | Good patterns to preserve: real `<ul>/<li>` in rail/member/gate lists, decorative SVGs with `aria-hidden`, `inert`+`aria-hidden` on closed submenus, labelled icon buttons everywhere, `aria-describedby` for disabled row actions and for child-picker hints, `role="status"` skeletons, `role="status"` impersonation banner, `role="alert"` antd Alerts. | `AppLayout.tsx:184-188,222-248,268-276,573`; `RowActions.tsx:76-84,103-107`; `controls.tsx:70-71`; `StatusChip.tsx:23`; `WaStatusBadge.tsx:96-99,119` |

**Positive result:** no raw `<div>/<span onClick>` was found; no `aria-hidden` wrapping focusable
content; no custom focus traps that could break antd; no custom `tabIndex` misuse; status chips,
pills, consent tags and the WA badge all render a text label next to the colour (never colour alone).

---

## 1. Keyboard navigation

### 1.1 Interactive behaviour on non-interactive elements
- **A4** `pages/gallery/GalleryPage.tsx:182-190`: `onRow` puts `onClick` on the `<tr>` and calls
  `navigate(...)`. `<tr>` is not focusable, has no `role`, no `tabIndex`, no `onKeyDown`. The nested
  name `Link` (`:119-123`) and "Buka" `Link` (`:138-143`) are keyboard alternatives, so this is not
  a total lock-out, but the row-sized pointer target has no keyboard equivalent and must not be
  copied into the record cards (plan §2.2 `:78-92`).
- Grep for `tabIndex`, `onKeyDown`, `onKeyPress`, `role="button"` across all `.tsx` returned **no
  matches**. Consequently there are no other hand-rolled clickable div/spans, and no focusable
  wrapper for the natively disabled row actions.
- `pages/auth/AuthPromo.tsx:89-99` correctly uses real `<button aria-pressed>` dots;
  `pages/auth/AuthLayout.tsx:82-99` uses real `<button aria-pressed>` language toggles;
  `pages/gallery/CameraStudio.tsx:747-775,844-850` uses real buttons with `aria-pressed` /
  `aria-label`. These are the patterns to keep.

### 1.2 Hover-only triggers
- antd `Tooltip` defaults to `trigger="hover"` (see `docs/ui/audit/04-component-consistency.md:15-18,
  69-90`). Sites: `RowActions.tsx:88,159`; `AppLayout.tsx:500,536,557`;
  `ProgramsPage.tsx:372-374`; `SessionsPage.tsx:135-140`. All icon-only controls still have an
  `aria-label`, so their **names** are available (WCAG 4.1.2), but plan §2.4 requires `Hint` to
  "also open on focus" — currently it does not.
- **A3** The two non-button wrappers (`ProgramsPage.tsx:372-374` Tag, `SessionsPage.tsx:135-140`
  span) cannot receive focus, so the explanation text exists **only on hover**. The ineligibility
  reason is essential information, not decoration.
- **A6** `WaStatusBadge.tsx:104-107` explicitly sets `trigger={['hover','focus']}` (the only
  focus-aware overlay), but there is no `click` trigger. On a touch device tapping the button runs
  `onClick` (`:114-116`) instead of revealing the detail popover. Plan §2.4 says `InfoPopover` must
  support hover **+ focus + click**.
- `Dropdown` triggers are all `['click']` (`AppLayout.tsx:475-484`, `RowActions.tsx:161-173`) — correct;
  no hover-only dropdown was found.

### 1.3 Disabled controls
- `StarInput.tsx:26-44` is the good example: antd `Rate` receives real `disabled`, each radio gets
  `aria-disabled` and `aria-label`, and `StarInput.test.tsx:50-60` verifies clicks are ignored and
  `tabindex="-1"` is set. No issue.
- `RowActions.tsx:72-84,91-107` uses real `disabled`, so a keyboard user cannot reach the button;
  the `disabledReason` is mirrored in an sr-only `aria-describedby` span, but that span lives inside a
  non-focusable wrapper. Reason text is therefore unavailable by keyboard (see audit 04 F2). Plan's
  `Hint` must make the wrapper focusable when the child is natively disabled.
- **A8** `WaStatusBadge.tsx:110-116` is the only `aria-disabled` control that still has an `onClick`.
  The handler is correctly guarded (`if (isSA)`), so it is a no-op for ADMIN and the control stays
  discoverable by Tab — but the lock reason is native `title` only.

### 1.4 Focus traps
- No custom focus-trap implementation exists in `src`. all `Modal`/`Drawer` usage goes straight to
  antd (`AppLayout.tsx:609-626`, `ConfirmDialog.tsx:50-74`, `SettingsModal.tsx:28-35`,
  `WaConnectModal.tsx:163-170`, `StartGateDialog.tsx:55-71`, plus all page form modals). antd supplies
  focus lock, Esc-to-close, scroll lock and focus return; no custom code overrides them.
- `ConfirmDialog.tsx:65-71` uses `autoFocus` only for the typed-text variant — good.
- **A5** Remaining risk is navigation-triggered drawer closure (`AppLayout.tsx:469` `onNavigate`
  closes the drawer at `:207,240,264,304,614-615`). antd's focus return targets the burger, which may
  no longer be the meaningful place to land after a route change. Verify manually (§6.2).

---

## 2. ARIA & naming

| Check | Result | Evidence |
|-------|--------|----------|
| Icon-only buttons missing accessible name | None found. Every icon-only `Button`/`Link` carries `aria-label`, or antd `aria-pressed` + visible label. | `AppLayout.tsx:205,488,505,541,562`; `RowActions.tsx:77,178`; `PhotoGrid.tsx:107,116`; `CameraStudio.tsx:826,834,849`; `PhotoEditorModal.tsx:304,322,331`; `ProfilePage.tsx:170` |
| `aria-disabled` controls firing `onClick` | One: WA badge, correctly guarded but explained only via `title` (A8). | `WaStatusBadge.tsx:112-116` |
| `title`-only information | WA locked reason (A8). All other native `title` attributes duplicate text already in the DOM or are allowed truncated-static-text cases: `SessionsPage.tsx:131`, `GalleryPage.tsx:120`, `CameraStudio.tsx:764`, `GroupsPanel.tsx:596-598`, `AppLayout.tsx:206,263,271`, `StatusPill.tsx:30` (dead prop). Plan §2.4 `:119` restricts native `title` to truncated static text and forbids it on interactive controls. | see audit 04 §2.4 |
| Tables with no caption/scope | All antd tables lack `<caption>` and explicit `scope`; no `aria-label` is passed from pages (A11). | `DataTable.tsx:128-138`; 17 `scroll={{x}}` sites |
| Lists marked up as divs | None in current code: rail `ul/li` (`AppLayout.tsx:192-299`), member list `ul/li` (`GroupsPanel.tsx:279-321`), gate groups `ul/li` (`StartGateDialog.tsx:76-83`). Planned record cards must use `ul role="list" aria-label`. | as cited; plan `:78-92` |
| `aria-hidden` misuse | None found. Decorative only: `EmptyState.tsx:26-34`, `AuthPromo.tsx:29,71`, `AuthLayout.tsx:37`, `AppLayout.tsx:184,188,266,311,584`, `CameraStudio.tsx:161,168,671,711`, `DataTable.tsx:76,84`, `PageSkeleton.tsx:33-68`. Closed rail submenu is both `inert` and `aria-hidden` (`AppLayout.tsx:222-227`) — correct. | as cited |
| Landmarks / headings | `PageHeader` renders one `h1` (`PageHeader.tsx:16-18`); rail section labels are `h2` (`AppLayout.tsx:288-293`); card titles `h2`. `FilterBar` is a named `section`; breadcrumbs and rail are named `nav`. Document language is wrong (A2). | `PageHeader.tsx:16`, `FilterBar.tsx:29`, `Breadcrumbs.tsx:124-145` |

`RowActions.tsx:138-141,152-156` correctly strips icons from menu-item accessible names with
`aria-hidden`, so "login icon" is not prefixed to action labels — keep this when introducing `Hint`.

---

## 3. Focus management

- **Drawer (`AppLayout.tsx:609-625`).** antd `Drawer` opens with `open={drawerOpen}`, `placement="left"`,
  `width={304}`, `rootClassName="kv-drawer"`, a `Brand` link as title and `onClose={onNavigate}`.
  antd's rc-drawer locks body scroll, auto-focuses the panel and traps Tab; on close it restores focus
  to the trigger. No app code disables these. The rail/drawer id namespaces (`kv-` vs `kv-drawer-`,
  `AppLayout.tsx:162-164,515-525`) avoid duplicate ids between the two nav trees.
  **Gaps:** (a) no `afterOpenChange` moves focus deliberately to the first nav link/heading; users
  start at the drawer close/title rather than the nav; (b) activating a nav link closes the drawer in
  the same event that changes routes (`:469`, `:207,240,264,304,614-615`), so focus return may land on
  a stale/unmounted burger; (c) zero automated focus assertions (`AppLayout.test.tsx:191-219` only
  checks ids). Priority A5.
- **Modals.** `SettingsModal`, `ConfirmDialog`, `StartGateDialog`, `WaConnectModal`,
  `WaStatusBadge`'s connect modal, profile photo editor and all page form modals use antd `Modal`;
  no `focusLock={false}` or `destroyOnClose` misuse found. `ConfirmDialog.tsx:41-46` resets typed
  text on open; `:65-71` puts focus in the input. `maskClosable={!loading}` (`:57`) correctly prevents
  dismissing an in-flight destructive action. Focus behaviour is inherited, not custom-tested.
- **Popconfirm / Dropdown** (`RowActions.tsx:93-99,161-173`; `WaConnectModal.tsx:214-225`;
  `LinksPanel.tsx:136,165`) are antd-managed; no custom focus handling to break.

---

## 4. Live regions & state announcements

### Working
- `DataTable.tsx:74-75`: first-load skeleton is `role="status" aria-live="polite" aria-busy="true"`
  with an sr-only "Loading…" label; decorative rows `aria-hidden`.
- `PageSkeleton.tsx:23-29`, `DashboardSkeleton.tsx:12-13`: same pattern.
- `AppLayout.tsx:572-589`: impersonation strip is `role="status" aria-live="polite"`.
- `WaConnectModal.tsx:185`: connection status line is `role="status" aria-live="polite"`.
- antd `Alert` renders `role="alert"` (asserted in `PhotoCapture.test.tsx:130`,
  `ProfilePage.test.tsx:146,297,415`), so error Alerts inserted on failure are announced.

### Gaps
1. **A7** `DataTable.tsx:125-127`: the refetch bar is inserted with `role="status"` and `aria-label`
   but no pre-existing live region and no text node. Dynamically inserted `role=status` nodes are not
   reliably announced by all AT; prefer a persistent sr-only live region whose text toggles.
2. **A7** `DataTable.tsx:133-135`: `emptyText` (default `<EmptyState>` at `EmptyState.tsx:24-51`) is a
   plain `<div>` with no live region. Filtering to zero rows is silent.
3. **A7** Completion is never announced: `aria-busy="true"` is removed when the skeleton unmounts,
   but no "N records loaded" message is emitted. WCAG 4.1.3 cares about the change, not the spinner.
4. **A7** `AssessmentPage.tsx:302-318`: "saving / saved / failed" is plain `Typography.Text`; screen
   readers never hear the result of an autosave.
5. **A7** Plan §2.2 (`:76-102`) replaces `<Table>` with `<ul class=kv-record-list>` at a container
   threshold but specifies no announcement. When the container crosses 880 px, a screen-reader user
   must be told "Showing N sessions as cards" (with count), and focus must stay on the same record.
   Do not announce on every `ResizeObserver` tick — debounce and announce only on mode change.
6. **A10** `AuthPromo.tsx:48-55` auto-rotating content has no pause button and no announcement.
7. Keep `TokenCountdown.tsx:13-23` deliberately **not** live: a 1 s tick would spam AT. Give it a
   visible/associated label (table header or sr-only text) if the mm:ss column has no header context.

---

## 5. Contrast & non-colour-only status

### 5.1 Computed ratios (WCAG formula, literal tokens)

| Pair | Ratio | AA normal text (4.5:1)? | Source |
|------|-------|------------------------|--------|
| `--kv-text #20201E` / white | 16.32:1 | ✅ | `index.css:19`, `router.tsx:47` |
| `--kv-text-2 #777873` / white | **4.45:1** | ❌ | `index.css:20` |
| `--kv-text-2` / `--kv-surface #FCFCFB` | **4.34:1** | ❌ | `index.css:16,20` |
| `--kv-text-2` / approximate rail-hover mix | **~3.97:1** | ❌ | `index.css:30,201-207` |
| `--kv-rail-text #51514C` / rail `#F2F2EF` | 7.12:1 | ✅ | `index.css:29,34` |
| `--kv-rail-section #5C5C56` / rail | 6.00:1 | ✅ | `index.css:29,36` |
| White / `--kv-violet #8140DC` (status "opened", focus ring) | 5.68:1 | ✅ | `index.css:25,1011-1014,79-82` |
| `--kv-text` / `--kv-olive #FFCA95` (status "finished"/"positive") | 10.98:1 | ✅ | `index.css:21,1016-1019,1032-1035` |
| `--kv-text` / coral-soft 35% on white | 12.21:1 | ✅ | `index.css:24,1037-1040` |
| White / antd `colorPrimary #E22F80` (primary button) | **4.24:1** | ❌ | `router.tsx:42`; antd solid button uses `colorTextLightSolid: #fff` |
| `--kv-coral #FF7873` / white (danger hover text/icon) | **2.57:1** | ❌ (also <3:1 non-text) | `index.css:23`; `row-actions.css:56-59`; `session-detail.css:379-382` |
| `--kv-olive-deep #E22F80` / white (link hover, accent icon) | **4.24:1** | ❌ for text, ✅ ≥3:1 for icons | `gallery.css:34-38,56-58`; `row-actions.css:42-49` |
| `--kv-border-strong #DCDCD6` / white (disabled row icon) | 1.38:1 | exempt (disabled) | `row-actions.css:37-40` |

A suitable darker secondary token that clears every surface is `#6E6E69`
(5.13:1 white, 4.99:1 surface, 4.57:1 rail). For the primary button, `#D42A75` gives 4.79:1 with
white text; if the "no new colours" rule in plan §2.6 (`:136-140`) is binding, the alternative is to
stop using white-on-`#E22F80` for small text (larger/bolder text or a darker derived text token).
Resolve this contradiction explicitly — do not silently waive A1.

Affected high-frequency text: `data-table.css:18-25` (10 px headers), `index.css:1204-1223` (10 px
filter labels/hints), `index.css:905-910` (11 px page description), `index.css:953-957` (9 px
`.kv-meta`), `empty-state.css:39-45` (11 px description), `StatusChip.tsx:23` + `index.css:1005-1009`
(draft tag), `StatusPill.tsx:30` + `index.css:1026-1030` (neutral tag), `gallery.css:41-48`
(`kv-gallery-open`), `auth.css:181-190` (11 px auth tabs).

### 5.2 Non-colour-only status (pass)
- `StatusChip.tsx:21-23` always renders the translated status word next to the colour.
- `StatusPill.tsx:28-33` always renders `children` as the label; `ConsentTag`
  (`pages/sessions/controls.tsx:165-169`) reuses it with a visible SETUJU/DITOLAK/PENDING label.
- `WaStatusBadge.tsx:96-99,109-120` renders `label` text plus the antd status dot; the dot is inside
  a button whose `aria-label` already names the state. Locked state additionally has a CSS cue
  (`index.css:1129-1132`) **and** a text reason — but that reason is `title`-only (A8); migrate it to
  `Hint`/`aria-describedby` so non-visual users get it too.
- `.kv-rail-badge` (`AppLayout.tsx:270-276`) duplicates the count in an sr-only span, and
  `DashboardPage.tsx:134-137` uses antd `Badge count` next to a text link. Both pass 1.4.1.
- Focus indicator: global `:focus-visible` is a 2 px violet outline (`index.css:79-82`), 5.68:1 on
  white; row actions repeat it (`row-actions.css:61-64`). No CSS sets `outline: none` (grep confirmed).

---

## 6. Acceptance checklist for the redesign

### 6.1 Per-component "must satisfy"

- [ ] **DataTable / RecordList (W1)** — At the 880 px **container** threshold exactly one of
      `<Table>` / `<ul role="list" aria-label>` is in the DOM (plan `:101-102`); no duplicate
      interactive elements. Cards use `<dl><dt>/<dd>` for every visible column, a real link for the
      title, a labelled checkbox for `rowSelection`, and row actions as real buttons. Keep desktop
      `<th>` associations: give the table a caption or the `DataTable` wrapper an `aria-label`, and
      ask antd for `scope="col"` on header cells (A11). Add a debounced polite live region announcing
      the mode switch and result count (A7).
- [ ] **RowActions + Hint (W2)** — `aria-label` names stay unchanged. `trigger={['hover','focus']}`,
      one shared delay, never the sole accessible name. A natively disabled action gets a focusable
      wrapper (`tabIndex=0`) plus `aria-describedby` reason; a locked action uses
      `aria-disabled` + guarded no-op + `aria-describedby` (not native `title`). All targets ≥44×44
      on `(hover: none)` / `pointer: coarse` / ≤768 px, including the record-card labelled variant.
      Resolve the 40 px vs 44 px conflict in plan §2.2/§2.3 in favour of 44.
- [ ] **InfoPopover / WaStatusBadge (W3)** — `trigger={['hover','focus','click']}`, titled, rich body
      in the house type scale; tap on touch reveals the same detail as focus. ADMIN's locked reason
      becomes `aria-describedby`, not `title`. Text label always names the state (keep the dot).
- [ ] **AppLayout drawer (W3)** — On open, focus moves to the first nav item (or an explicit
      `aria-label`ed nav heading); Tab/Shift+Tab stay inside; Esc and the close button return focus
      to the burger; after activating a nav link, focus lands on the new page's `h1`/main content,
      never `body`. Body scroll lock and safe-area padding verified at 320 px. Add tests for open,
      Tab, Esc and link-navigation focus (A5).
- [ ] **PageHeader / FilterBar / Pager / EmptyState (W2)** — Every control keeps its visible label at
      320 px; clear/retry actions are 44 px; empty state stays a plain text block but is wrapped by a
      persistent polite live region when the row count changes (A7). One `h1` per page, `h2` cards,
      no heading-order skips.
- [ ] **Global CSS / theming (W2)** — Darken `--kv-text-2` (suggest `#6E6E69`) and the primary
      button background/derived text token until every state clears 4.5:1; fix coral/olive-deep
      hover text; add `@media (hover: none), (pointer: coarse)` 44 px rules; keep `:focus-visible`
      and `prefers-reduced-motion` intact (A1, A9, A12).
- [ ] **ReportPreview / A4 (W4)** — Scale-only reflow; report images keep `alt` from `ReportView.tsx:56`
      and the retry button keeps its accessible name; no interactive element inside the scaled sheet
      loses its 44 px hit area at ≤480 px.
- [ ] **All domains (W5–W12)** — No new `onClick` on a `div`/`span`/`tr`; no new native `title` on a
      control; no icon-only button without `aria-label`; no new colour-only status; every new modal
      uses the antd/dialog shell so focus trap and return are inherited.
- [ ] **i18n (cross-cutting)** — `i18n.on('languageChanged')` and bootstrap both set
      `document.documentElement.lang = lang` (`lib/i18n.ts:37-51`, `index.html:2`) (A2).
- [ ] **AuthPromo (W12)** — Add a persistent pause/stop control (or remove auto-rotation); pause on
      focus must include keyboard focus reaching the dots, and slide changes must not be announced
      as live updates (A10).

### 6.2 Manual keyboard steps at 320 × 640 (perform for SA, ADMIN, FASILITATOR)

- [ ] Load `/login`. Press Tab from the address bar: every stop has a **visible** focus ring;
      focus is never clipped by the 16 px gutter. Activate each button with Enter **and** Space.
- [ ] Press Tab to the promo dots: `aria-pressed` announced, rotation stops while focused, Tab can
      leave the group. No auto-advance while a screen reader is idle.
- [ ] Log in. Tab to the burger, press Enter: focus enters the drawer (first nav item), Tab/Shift+Tab
      cycle only inside it, Esc closes and focus returns to the burger. Reopen, activate "Sesi";
      verify focus is on the new page's `h1`, not `body`. Repeat with a school switch and logout.
- [ ] Open Settings modal, a typed-text `ConfirmDialog`, `WaConnectModal` and `StartGateDialog`:
      focus is inside each; Tab is trapped; Esc closes; focus returns to the exact trigger; the typed
      confirm input has focus on open.
- [ ] On each list (sessions, users, children, programs, reports, consent, dashboard summary): Tab
      through the first three records. At 320 px the card list is the only interactive tree; every
      title link, checkbox and action is reachable, announced with its label, and operable by
      Enter/Space. Shrink/grow across 880 px container width: exactly one mode is focusable and a
      polite announcement states the mode and row count.
- [ ] Tab to `WaStatusBadge`: focus reveals the detail popover; on a touch emulation, tap reveals it
      too; as ADMIN the lock reason is announced via `aria-describedby` and activation does nothing.
- [ ] Tab through row actions on a desktop-width table: each icon announces its verb; a disabled
      action's reason is announced from its focusable wrapper; no 26 px target remains on coarse
      pointers; the sticky action column never covers the focus ring.
- [ ] Apply a filter that yields zero rows: an announcement is heard; press Retry while the API
      fails: an `role="alert"` message is heard. On the assessment page, change a rating and wait for
      autosave: "saved"/"failed" is announced.
- [ ] Switch UI language to Indonesian: a screen reader pronounces Indonesian text with the correct
      voice (`html[lang="id"]`); switch back to `en` and re-check.
- [ ] Enable `prefers-reduced-motion: reduce`: skeleton shimmer/refetch bar animations stop; layout
      and all controls remain usable.

### 6.3 axe-core rules to run (320 / 375 / 768 / 1024 / 1440; default + hover/focus/disabled states)

Run with axe DevTools or add `vitest-axe`/`@axe-core/playwright` (none installed today). Required rule
IDs: `button-name`, `link-name`, `image-alt`, `label`, `aria-input-field-name`,
`aria-command-name`, `aria-dialog-name`, `aria-allowed-attr`, `aria-valid-attr-value`,
`aria-required-attr`, `aria-prohibited-attr`, `aria-hidden-focus`, `duplicate-id-aria`,
`nested-interactive`, `list`, `listitem`, `th-has-data-cells`, `empty-table-header`,
`scope-attr-valid`, `heading-order`, `empty-heading`, `landmark-one-main`, `region`,
`color-contrast`, plus the opt-in WCAG 2.2 `target-size` rule for the 44 px policy.

**Exit gate:** zero critical/serious axe violations on every route in every role, all manual steps in
§6.2 pass, and every contrast ratio in §5.1 is ≥4.5:1 (≥3:1 for icons/focus indicators) in resting,
hover, focus and locked states. Record the viewport matrix in `docs/ui/*` with before/after notes.
