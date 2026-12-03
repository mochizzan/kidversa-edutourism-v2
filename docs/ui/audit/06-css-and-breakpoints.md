# 06 — CSS tokens, breakpoints & dead-rules audit

**Date:** 2026-11-26 · **Scope (read-only):** `frontend/src/index.css` and every `*.css` under
`frontend/src/components`, `frontend/src/pages`, `frontend/src/report`.
**Binding contract:** `docs/ui/2026-11-26-responsive-redesign-plan.md` §2.1 (480 / 768 / 1024 +
container 880) and §2.6 (only `--kv-space-*`, `--kv-radius-*`, `--kv-hover` and the existing palette;
no new colours, gradients, shadows or arbitrary px in new CSS). No file under `frontend/src` was
modified. Uncommitted `pages/sessions/*` files were read only.

---

## Executive summary (prioritized)

| ID | Priority | Finding | Evidence |
|----|----------|---------|----------|
| F1 | **P0** | Breakpoint drift: 11 ad-hoc viewport widths and 6 separate `768px` blocks; none of the table/list CSS uses a container query. | §1 table below |
| F2 | **P0** | Filter fields are forced with `width: 100% !important` only because `FilterField` writes an inline `width: 220`. | `index.css:1328`, `FilterBar.tsx:53-55` |
| F3 | **P1** | Undefined tokens in the impersonation strip introduce a **new** amber colour (`#d97706`) and a parallel radius token that bypass the palette. | `index.css:1462-1465` |
| F4 | **P1** | Touch rules are defeated by selector specificity; there is **no** `(hover: none)`, `pointer: coarse` or safe-area handling anywhere in `frontend/src`. | `index.css:1424-1441`, `row-actions.css:22-30`; grep = 0 hits |
| F5 | **P1** | `data-table.css` has **zero** viewport/container media queries; tables remain scroll-x only, and no 880px record threshold exists. | `data-table.css:1-174`; `DataTable.tsx:31-47,132` |
| F6 | **P2** | Duplicate/overridden definitions: `.kv-list-error` twice with different values; repeated auth overrides across four width blocks; antd-specific 26px targets; `display:none` subjects still styled. | §3 |

---

## 1. `@media` inventory (all 25 queries)

Legend: **KEEP** = matches the intended set or is a non-width query that stays; **MAP** = fold into
480 / 768 / 1024; **DELETE** = redundant/overridden; **EXEMPT** = report print (fixed A4 per §2.5).

| # | File:line | Query | What it changes | Verdict |
|---|-----------|-------|-----------------|---------|
| 1 | `index.css:1322` | `max-width: 768px` | `.kv-filterbar` padding → `--kv-space-3`; `.kv-filter-field` width → 100% `!important` | **MAP** keep at 768, remove `!important` (F2). Merge with #8/#11 |
| 2 | `index.css:1334` | `prefers-reduced-motion: reduce` | Global animation/transition/scroll-behavior reset (`!important`) | **KEEP** (non-width; `!important` justified) |
| 3 | `index.css:1347` | `max-width: 1024px` | `.kv-rail` `display:none`; `.kv-mobilebar` sticky 56px; content padding/border reset | **KEEP** — matches `compact`; this is the only query `DataTable.tsx:31` tracks |
| 4 | `index.css:1389` | `max-width: 768px` | Content padding 16px; settings row stacks; breadcrumbs become 44px tap rows; min-height 44px on `.ant-btn/.ant-input/.ant-select-selector`; 44px pagination items | **KEEP** at 768, merge with #1/#11; move touch part to `(hover:none)` too (F4) |
| 5 | `index.css:1446` | `max-width: 380px` | Hides `.kv-mobilebar .kv-rail-brand__name` | **MAP → 480px** (`phone`) |
| 6 | `index.css:1478` | `max-width: 768px` | Impersonation strip stacks, exit button right-aligns | **KEEP**, merge with #1/#4 |
| 7 | `components/page-skeleton.css:60` | `max-width: 768px` | Skeleton KPI grid 3 → 2 columns | **KEEP** at 768, **add** 1-column at 480 (missing phone state) |
| 8 | `components/row-actions.css:66` | `prefers-reduced-motion: reduce` | Removes button transition | **KEEP** (non-width) |
| 9 | `report/report.css:367` | `print` | `#report-a4` print box → auto size, no padding/overflow | **EXEMPT** — §2.5 forbids reflow; print rules untouched |
| 10 | `pages/dashboard/dashboard.css:311` | `max-width: 1279px` | KPI grid 4 → 3 columns | **MAP → container query on KPI grid / 1024** (off-grid) |
| 11 | `pages/dashboard/dashboard.css:318` | `max-width: 1100px` | Dash split → single column | **MAP → 880px container** (off-grid; see §5.4) |
| 12 | `pages/dashboard/dashboard.css:325` | `max-width: 768px` | KPI 3 → 2; bar rows put progress on row 2 | **KEEP** at 768 |
| 13 | `pages/dashboard/dashboard.css:342` | `max-width: 420px` | KPI 2 → 1 column | **MAP → 480px** (off-grid) |
| 14 | `pages/gallery/capture.css:421` | `max-width: 900px` | Camera stage above rail; stage height clamp; frames auto-fill 76px | **MAP → 1024px** (off-grid; rail is already a drawer there) |
| 15 | `pages/gallery/capture.css:441` | `max-width: 480px` | Panel padding 8px; shutter 56px | **KEEP** — matches `phone` |
| 16 | `pages/auth/auth.css:671` | `max-height: 820px` **and** `min-width: 921px` | Compact desktop paddings, 36px inputs/selects, smaller promo | **KEEP as height query**, but replace `921` with `1024` |
| 17 | `pages/auth/auth.css:752` | `min-width: 921px` | Register form pairs fields in 2 columns | **MAP → `min-width: 1024px`** (off-grid) |
| 18 | `pages/auth/auth.css:768` | `max-width: 920px` | Auth card 1 column; promo becomes strip; copy/art reposition; tagline hidden | **MAP → 1024px** (off-grid; boundary pairs with #17) |
| 19 | `pages/auth/auth.css:845` | `max-width: 560px` | Full-bleed card, 44px controls, 46px submit, promo shrink | **MAP → 480px** (off-grid) |
| 20 | `pages/auth/auth.css:932` | `max-width: 380px` | Panel padding 24/16/18; title 22px; promo/art widths | **MAP → 480px** (merge with #19; off-grid) |
| 21 | `pages/auth/auth.css:951` | `prefers-reduced-motion: reduce` | Stops promo slide animation | **KEEP** (non-width) |
| 22 | `pages/sessions/session-detail.css:679` | `max-width: 640px` | Member-add modal padding, 44px close, status pill 120px | **MAP → 480px or `(hover:none)`** (touch target should not depend on width) |
| 23 | `pages/sessions/session-detail.css:708` | `max-width: 1100px` | `.kv-session-body` → 1 column | **MAP → 880px container** (off-grid) |
| 24 | `pages/sessions/session-detail.css:714` | `max-width: 900px` | `.kv-session-facts` → 2 columns | **MAP → 768px** (off-grid) |
| 25 | `pages/sessions/session-detail.css:720` | `max-width: 640px` | Facts → 1 column; session actions full width; group-card head stacks; **icons `display:none`**; member actions indent 38px | **MAP → 480px**; review icon hiding against §2.3 (off-grid) |

### Breakpoint drift summary

| Observed width | Occurrences | Intended mapping |
|----------------|-------------|------------------|
| 380 | 2 (`index.css:1446`, `auth.css:932`) | 480 |
| 420 | 1 (`dashboard.css:342`) | 480 |
| 480 | 2 (`capture.css:441`, plus plan token) | keep |
| 560 | 1 (`auth.css:845`) | 480 |
| 640 | 2 (`session-detail.css:679,720`) | 480 / coarse pointer |
| 768 | 6 (`index.css:1322,1389,1478`; `page-skeleton.css:60`; `dashboard.css:325`) | keep — **consolidate 3 index.css blocks into 1** |
| 900 | 2 (`capture.css:421`; `session-detail.css:714`) | 1024 / 768 |
| 920 / 921 | 2 (`auth.css:671,752,768`) | 1024 |
| 1024 | 1 (`index.css:1347`) | keep |
| 1100 | 2 (`session-detail.css:708`; `dashboard.css:318`) | 880 container |
| 1279 | 1 (`dashboard.css:311`) | container / 1024 |
| `max-height: 820` | 1 (`auth.css:671`) | keep (height, not width) |

**Files with no responsive rules at all:** `data-table.css`, `row-actions.css` (motion only),
`empty-state.css`, `gallery.css`, `sessions.css`, `admin.css`, `PhotoEditorModal.css`,
`report.css` (print only — exempt). This confirms plan §1.6: dashboard, batch-send and reset-token
tables have no mobile presentation.

---

## 2. Hard-coded values bypassing tokens

### 2.1 Scale of the problem (declarations with raw px, excluding token references)

| File | Raw px spacing/size declarations | `var(--kv-*)` references | Raw hex/rgba declarations (outside `:root`) |
|------|----------------------------------|--------------------------|--------------------------------------------|
| `index.css` | 83 | 183 | 8 |
| `pages/auth/auth.css` | 101 | 47 | 36 |
| `pages/sessions/session-detail.css` | 74 | 84 | 2 |
| `pages/gallery/capture.css` | 19 | 50 | 15 |
| `pages/dashboard/dashboard.css` | 15 | 42 | 1 |
| `components/row-actions.css` | 7 | 10 | 2 |
| `components/profile/PhotoEditorModal.css` | 7 | 0 | 9 |
| `components/data-table.css` | 4 | 23 | 3 |
| `pages/sessions/sessions.css` | 8 | 13 | 0 |
| `components/empty-state.css` | 4 | 8 | 0 |
| `components/page-skeleton.css` | 2 | 13 | 1 |
| `report/report.css` | 34 | 0 | 35 (A4 fixture — exempt per §2.5) |

### 2.2 Representative raw values (full greps reproduce the counts above)

- **Shell/rail:** `index.css:182` `padding: 20px 14px 16px`; `:211` `width:76px`; `:217` `gap:10px`;
  `:344` `margin-top:26px`; `:350` `padding:16px 16px 6px`; `:388` `gap:12px`; `:510`
  `padding:2px 0 4px 38px`; `:692` `padding:30px 36px 40px`; `:696` `border-top-left-radius:28px`.
  These are layout invariants of the desktop rail; acceptable as legacy, but must not be copied into
  new responsive CSS.
- **Global chrome:** `index.css:967` `.ant-table th/td { padding:10px 12px }`; `:973` shadow
  `rgba(32,32,30,.03)` duplicates `page-skeleton.css:26` and `dashboard.css:263`; `:1191`
  `padding: … 10px`; `:1360` mobile bar `height:56px`; `:1380` `min-height:calc(100vh - 57px)` —
  57 hard-codes bar + 1px hairline and will drift if safe-area padding is added (see §5.3).
- **Components:** `data-table.css:149-159` skeleton `gap:12px`, `padding:10px 12px`,
  `8px 12px`; `row-actions.css:6-12` `gap:2px`, `margin:0 5px`, `height:16px`;
  `page-skeleton.css:55-56` `max-width:820px`, `min-height:320px`.
- **Auth/pages:** `auth.css:100` `padding:42px 42px 26px`; `:113` `margin:-4px -6px 18px`;
  `:247-277` 38px controls; `:345-346` pure black `#000000`; `:423/433` 20px/12px shadows;
  `:520-521` `#f4eefb / #ebe2f5` (new violet tints); `session-detail.css:240,360,483`
  `border-radius:6px`; `:756` `margin-left:38px`; `capture.css:31,224` `clamp(320px, calc(100dvh - 272px), 760px)`.
- **PhotoEditorModal.css** is fully off-token: `:13` `#d9d9d9`, `:20/:106/:112` `#8140dc`,
  `:36` `#f5f5f5`, `:37/:74/:75/:82` black rgba, `:14` `8px`, `:10/:88/:96` raw gaps.

### 2.3 Font sizes outside a token

No `--kv-font-*` tokens exist; 155 raw `font-size` declarations range 8–32px
(`report.css` 8–18 fixed; app 9–20; `auth.css:154` 24; `dashboard.css:53` 24;
`capture.css:202` 32; `PhotoEditorModal.css:19` 28). Off-grid examples that should step into a
compact scale: `auth.css:224,380,398` `10.5px`; `index.css:363` `0.6875rem`; `auth.css:811` `15px`;
`index.css:338/421` `17px`; `session-detail.css:173` and `sessions.css:62` `13px`.
Plan §2.6 allows mobile body 12/16px and at most one heading step down — tokenize rather than
invent more intermediate values.

### 2.4 Radii bypassing `--kv-radius-*`

Raw radii appear at `index.css:167,200,292,323,333,393,477,565,622,671,755,980,1383`;
`row-actions.css:27` (`6px`); `session-detail.css:240,360,483` (`6px`);
`PhotoEditorModal.css:14` (`8px`); `capture.css:121,180` (`999px`);
`sessions.css:44` / `session-detail.css:436` / `capture.css:376` (`50%` for circular dots —
acceptable as geometry, not a token); `auth.css:40,50,60,89,115,129,178,186,241,321,351,413,475,481,522,632,789,860,870`
(decorative geometry — legacy). `index.css:1463` uses an undefined `--kv-radius` (§4).

### 2.5 `!important` usages

| File:line | Declaration | Assessment |
|-----------|-------------|------------|
| `index.css:1328` | `.kv-filter-field { width: 100% !important }` | **P0 hack.** Needed only to beat the inline `style={{ width }}` from `FilterBar.tsx:55`. Plan T1.9 explicitly requires removal. |
| `index.css:1338-1341` | reduced-motion reset | Justified — global opt-out must beat antd/utility rules. Keep. |
| `data-table.css:73,83` | sticky scroll-bar `height: var(--kv-scrollbar-size) !important` | Justified — documented antd specificity clash (`data-table.css:69-71`). Keep, but comment already plans removal once the bar is rebuilt. |
| `data-table.css:86` | `border-radius: var(--kv-radius-pill) !important` | Same antd override context. Justified for now. |
| `row-actions.css:21` | comment only ("without `!important`") | Not a usage; no action. |

---

## 3. Dead, overridden and duplicated rules

| ID | Finding | Evidence | Impact |
|----|---------|----------|--------|
| D1 | `.kv-list-error` is defined twice with different values at equal specificity: `index.css:920-922` (`--kv-space-3` = 12px) and `admin.css:7-9` (`--kv-space-4` = 16px). `admin.css` is imported after `index.css` by `ProfilePage.tsx:33`, `UsersPage.tsx:44`, `ResetTokensPanel.tsx:22`, `SchoolsPage.tsx:31`, so the index rule is dead on those routes and live elsewhere. | `index.css:920`, `admin.css:7`, import grep | Inconsistent list-error spacing; delete one definition. |
| D2 | Global 44px touch rule is defeated for row actions: `.kv-row-actions .kv-row-action.ant-btn` (specificity 0,3,0) fixes `width/min-width:26px`, `height:26px`, `border-radius:6px`, `font-size:14px` (`row-actions.css:22-30`); the global rule is only `.ant-btn` (0,1,0) at `index.css:1425-1433`. Plan §1.2 records the 26×26 targets as the observed result. | `row-actions.css:22-30`, `index.css:1425`, plan §1.2 | WCAG 2.5.8 failure; fix in W2 by raising the hit area, not by adding more `!important`. |
| D3 | `.kv-rail` is `display:none` at ≤1024 (`index.css:1348`), so every base `.kv-rail` rule (`index.css:173-188`) and every `.kv-rail.is-collapsed` rule (`:210-315`) is dead for the compact shell. The drawer only reuses `.kv-rail-nav` and its descendants (`AppLayout.tsx:609-625`), never `.kv-rail` itself. | `index.css:1348`, `AppLayout.tsx:531,609-625` | Do not add mobile rules to `.kv-rail`; target `.kv-drawer` (`index.css:843-865`) instead. |
| D4 | Subjects hidden inside width queries still receive style declarations below that width: `.kv-auth__promo-copy > p, .kv-auth__tagline { display:none }` at `auth.css:815-818` (their typography at `:582,598` is dead ≤920); `.kv-group-card__actions .anticon { display:none }` at `session-detail.css:749-752` (any icon styling ≤640 is dead). | `auth.css:815`, `session-detail.css:749` | Remove or gate the paired rules; icons-below-label conflict with plan §2.3. |
| D5 | Four separate `max-width: 768px` blocks in `index.css` (`:1322`, `:1389`, `:1478`) plus the `:1347` 1024 block repeat the same content-padding override (`:1380-1384` then `:1390-1393`). | `index.css:1322-1330,1347-1385,1389-1442,1478-1487` | Cascade order is load-order dependent; consolidate. |
| D6 | Auth CSS re-declares the same selectors in four width blocks (e.g. `.kv-auth__panel` at `:93,672,780,862,933`; `.kv-auth__art img` at `:656,743,836,896`; `.kv-auth .ant-input` at `:244,703,912`). Some declarations are overwritten by later blocks (e.g. title `20px` at `:737` then `22px` at `:938`). | `auth.css` duplicate-selector scan | Intended overrides, but 101 raw px declarations make them impossible to audit; fold into 1024/480 blocks. |
| D7 | Report preview is hand-rolled twice with duplicated fixed-A4 + `ResizeObserver` wrappers (`ReportsPage.tsx:306`, `ReportPage.tsx:146`). Not a CSS-file duplicate, but a duplicate presentation contract owned by W4. | `reports/ReportsPage.tsx:306`, `view/ReportPage.tsx:146` | Extract `ReportPreview`; keep `report.css` geometry untouched. |
| D8 | `index.css:690` `.kv-shell .kv-content` and `index.css:760` `.kv-content` both set padding/min-height; the higher-specificity shell rule wins, so the base `:760` values are dead inside the shell (still live on public pages). | `index.css:690-697,759-763` | Document or merge; do not "fix" by raising specificity. |

---

## 4. CSS custom properties referenced but never defined

A full `:root` vs `var()` scan of all 14 CSS files found:

| Variable | Referenced | Defined? | Proposal |
|----------|------------|----------|----------|
| `--kv-accent` | `index.css:1462,1464` | No — falls back to **new** colour `#d97706` | Add to `:root` as `var(--kv-olive-deep)` (`#e22f80`) or `var(--kv-violet)` (`#8140dc`). No new palette entry. |
| `--kv-radius` | `index.css:1463` | No — falls back to `10px` | Add as alias `var(--kv-radius-card)`; better, change the declaration to `var(--kv-radius-card)` and delete the alias. |
| `--kv-text` fallback `#1f2937` | `index.css:1465` | `--kv-text` **is** defined (`:19`), so fallback is inert but drifted | Remove the fallback; keep `var(--kv-text)`. |
| `--kv-surface` fallback `#fff` | `index.css:1464` | `--kv-surface` defined (`:16`); fallback inert | Remove fallback. |
| `--kv-mirror-x`, `--kv-mirror-y` | `capture.css:67` | Not in `:root`, set inline at runtime by `CameraStudio.tsx:584-585` | Legitimate runtime vars; add defaults `1` in `:root` or on `.kv-camera__video` to avoid first-paint flip. |

Existing tokens defined at `index.css:14-56`: palette `--kv-canvas/surface/border/border-strong/text/text-2/olive/olive-deep/coral/coral-soft/violet`; shell `--kv-rail-*`; spacing `--kv-space-1/2/3/4/5/6/8` (4/8/12/16/20/24/32px); radii `--kv-radius-card/control/pill` (10/8/999px); `--kv-hover:150ms`; scrollbar tokens.

---

## 5. Consolidation plan

### 5.1 Media queries: keep / merge / delete

| Action | Queries | Result |
|--------|---------|--------|
| **Keep as-is** | `index.css:1334` reduced motion; `row-actions.css:66` reduced motion; `auth.css:951` reduced motion; `report.css:367` print; `index.css:1347` 1024 (rail→drawer); `index.css:1389` 768; `capture.css:441` 480; `page-skeleton.css:60` 768 | Non-width rules untouched; A4 print untouched. |
| **Merge into one 768 block in `index.css`** | `:1322` + `:1389` + `:1478` | A single `@media (max-width:768px)` owning filter tray, content padding, settings stack, breadcrumb targets, global 44px targets, impersonation stack. |
| **Map to 480 (`phone`)** | `index.css:1446`; `dashboard.css:342`; `auth.css:845` + `:932`; `capture.css` already 480; `session-detail.css:679,720` (modal/facts/actions) | One phone block per owning file; add skeleton 1-column at 480 (`page-skeleton.css:61` currently stops at 2). |
| **Map to 1024 (`compact`)** | `capture.css:421`; `auth.css:671,752,768` (920/921 → 1024) | Auth switches to single column at ≤1024; camera drops the rail at ≤1024 where the shell rail is already a drawer. Keep `max-height:820` as a second, orthogonal query (change `921` → `1024`). |
| **Map to 768 (`mobile`)** | `session-detail.css:714` (900) | Facts 2-column at ≤768, 1-column at ≤480. |
| **Replace with container queries** | `dashboard.css:311,318`; `session-detail.css:708` | KPI grid and dash split / session body switch on their own container width (880px threshold), not on 1100/1279 viewport widths. |
| **Delete** | `index.css:1328` (`!important` hack, replaced in §5.2) and the redundant auth/session re-declarations that are fully overwritten by later blocks | No behaviour loss. |
| **Add (new, not a viewport breakpoint)** | `@media (hover:none), (pointer:coarse)` for touch targets; `@supports`/`env()` safe-area block; `@container kv-table (width < 880px)` for record cards | See §5.3–5.4. |

End state: **exactly** `480`, `768`, `1024` viewport queries (plus height/preference/print queries),
one `880px` container threshold for tables, and no other numeric widths in new CSS.

### 5.2 Tokens to add to `:root` (`index.css:14-56`)

```css
:root {
  /* aliases for the only undefined vars (§4); keep the one palette */
  --kv-accent: var(--kv-olive-deep);  /* #e22f80 — replaces #d97706 at :1462/:1464 */
  --kv-radius: var(--kv-radius-card); /* 10px — replaces fallback at :1463 */

  /* single sources of truth shared with TS */
  --kv-touch-target: 44px;            /* index.css:1407/1414/1432/1436-1437 */
  --kv-mobilebar-height: 56px;        /* index.css:1360 + DataTable.tsx:32 */
  --kv-content-top: calc(var(--kv-mobilebar-height) + 1px); /* :1380's 57px */

  /* runtime defaults for camera mirror vars (set inline at CameraStudio.tsx:584-585) */
  --kv-mirror-x: 1;
  --kv-mirror-y: 1;

  /* safe-area inputs (§5.3) */
  --kv-safe-top: env(safe-area-inset-top, 0px);
  --kv-safe-bottom: env(safe-area-inset-bottom, 0px);
  --kv-safe-left: env(safe-area-inset-left, 0px);
  --kv-safe-right: env(safe-area-inset-right, 0px);

  /* compact type scale — currently 155 raw font-size declarations */
  --kv-type-meta: 9px;
  --kv-type-caption: 10px;
  --kv-type-small: 11px;
  --kv-type-body: 12px;
  --kv-type-card: 13px;
  --kv-type-nav: 14px;
  --kv-type-title: 20px;
  --kv-type-kpi: 24px;
}
```

Do **not** add new colours, gradients or shadows. Collapse the duplicated `rgba(32,32,30,.03)`
shadow (`index.css:973`, `page-skeleton.css:26`, `dashboard.css:263`) into one `--kv-shadow-card`
only if W2 accepts keeping a shadow at all; plan §2.6 says no new shadows, so the safer sweep is to
delete the duplicates and keep the existing single instance until a design decision is made.
Map recurring raw spacing to the nearest existing `--kv-space-*` token (10px → 12 or 8, 18px → 20,
28px → 32) rather than extending the scale with more half-steps. `report.css` raw values stay
exempt (fixed A4 fixture, §2.5).

**Filter-bar fix (F2):** change `FilterField` (`FilterBar.tsx:53-55`) from `style={{ width }}` to
`style={{ '--kv-filter-width': \`${width}px\` } as CSSProperties}`; in `index.css:1211-1216` set
`width: var(--kv-filter-width, 220px); max-width: 100%`, then in the 768 block set
`width: 100%` with no `!important`. This removes the inline-style/specificity fight and keeps the
existing `width` prop API.

### 5.3 Safe-area + `(hover:none)` strategy

```css
/* safe-area: shell chrome only; never applied to #report-a4 */
@media (max-width: 1024px) {
  .kv-mobilebar {
    height: calc(var(--kv-mobilebar-height) + var(--kv-safe-top));
    padding-top: var(--kv-safe-top);
    padding-left: calc(var(--kv-space-4) + var(--kv-safe-left));
    padding-right: calc(var(--kv-space-3) + var(--kv-safe-right));
  }
  .kv-shell .kv-content {
    min-height: calc(100vh - var(--kv-content-top) - var(--kv-safe-top));
    padding-bottom: calc(var(--kv-space-8) + var(--kv-safe-bottom));
  }
  .kv-drawer .ant-drawer-body { padding-bottom: calc(20px + var(--kv-safe-bottom)); }
}
@media (max-width: 480px) {
  .kv-auth { padding: var(--kv-safe-top) var(--kv-safe-right) var(--kv-safe-bottom) var(--kv-safe-left); }
}
@media (hover: none), (pointer: coarse) {
  .kv-row-actions .kv-row-action.ant-btn,
  .kv-burger, .kv-rail-icon-btn, .kv-wa, .ant-pagination-item {
    min-width: var(--kv-touch-target);
    min-height: var(--kv-touch-target);
  }
  /* icon may paint 26px; its hit area owns 44px via padding/pseudo-element */
  .kv-row-actions .kv-row-action.ant-btn::after {
    content: ''; position: absolute; inset: 0; min-width: var(--kv-touch-target);
  }
}
```

Notes: keep the 768 block's `min-height:44px` as the viewport half of the rule; `(hover:none)`
makes the same guarantee apply to touch laptops/tablets ≥769px. `:focus-visible` already exists at
`index.css:79-82`. No `title`-only affordance may satisfy the touch rules (plan §2.4); that is W2's
`Hint`/`InfoPopover` work. `.kv-content`'s `calc(100vh - 57px)` (`index.css:1380`) must change with
the bar height or the sheet will be 1+safe-top px short in landscape.

### 5.4 Introducing the 880px table container query without breaking sticky offset

Current state:

- `DataTable.tsx:31-47` — `COMPACT_QUERY = '(max-width: 1024px)'`, `MOBILE_BAR_HEIGHT = 56`,
  `useStickyOffset()` returns 56 or 0; `DataTable.tsx:115,132` passes it to antd `sticky.offsetHeader`.
- `index.css:1347-1384` — the same 1024 viewport query creates the 56px mobile bar.
- `data-table.css:12-16` — `.ant-table-container` has `overflow:hidden` and a hairline/radius;
  sticky chrome is at `:27-34`; the antd scrollbar rebuild is at `:64-104`.

Safe sequence:

1. **Keep 880 completely out of `useStickyOffset()`.** It is a *container* threshold; the sticky
   offset is a *viewport* concern (is the 56px mobile bar on screen?). Merging them would give a
   wrong offset on split-screen/portrait tablet where the viewport is >1024 but the table container
   is <880.
2. Let W1 add a `ResizeObserver` on the `.kv-table` host (`data-table.css:3-5`) to decide
   `isRecordMode = width < 880` (jsdom fallback `window.innerWidth` per plan §2.1). When in record
   mode, **do not render `<Table>`** (plan §2.2: no duplicate interactive elements); the sticky
   holder simply does not exist, so `offsetHeader` is irrelevant. At ≥880 render today's `<Table>`
   and today's `offsetHeader` unchanged.
3. If a CSS container query is also wanted for card styling, name the containment context on the
   host and keep it `inline-size` (not `size`/`paint`):
   `.kv-table { container-type: inline-size; container-name: kv-table; }` followed by
   `@container kv-table (width < 880px) { …record-card styles… }`. `inline-size` containment must be
   verified in a real browser at viewport 1024 with the desktop rail hidden and at split-screen:
   it must not clip the sticky holder or change its scrollport. If it does, move the containment to
   an inner `.kv-table__frame` that wraps only the record-card/list branch, leaving the `<Table>`
   branch outside the containment context.
4. Replace the hardcoded `MOBILE_BAR_HEIGHT = 56` (`DataTable.tsx:32`) with a read of
   `--kv-mobilebar-height` from §5.2 (fallback 56 for jsdom), so the safe-area-adjusted bar height
   and the sticky offset stay in lockstep. Keep the `(max-width:1024px)` `matchMedia` listener as
   the only trigger for recomputing it; observe safe-area changes only via orientation/resize.
5. Drop or ignore page-level `scroll={{ x: … }}` (values 640–1038 at `SessionsPage.tsx:261`,
   `ChildrenPage.tsx:606`, `ProgramsPage.tsx:476`, `UsersPage.tsx:410`, `SchoolsPage.tsx:255`,
   `MissionsPage.tsx:459`, `GalleryPage.tsx:181`, `ConsentListPage.tsx:332`,
   `ActivitiesPage.tsx:466`, `TopicsPage.tsx:535`, `FramesPage.tsx:425`, `BatchSendPanel.tsx:386,426`,
   `ResetTokensPanel.tsx:153`, `SchoolSummaryTable.tsx:103`, `SessionPickTable.tsx:98`) when
   `isRecordMode` is true — otherwise a horizontal scroller remains around the record list.
6. Note the existing `container-type: size` at `capture.css:32,42` is a camera-stage aspect-ratio
   mechanism, **not** the table threshold; leave it alone.

### 5.5 Suggested verification after implementation

```bash
cd frontend
npm run typecheck
npm run lint
npx vitest run
# grep gates
rg -n '@media[^{]*(380|420|480|560|640|900|920|921|1100|1279)' src   # expect only 480
rg -n '!important' src/**/*.css                                      # expect only reduced-motion/scrollbar
rg -n 'var\(--kv-accent|var\(--kv-radius\)|hover:\s*none|safe-area' src
rg -n 'scroll=\{\{\s*x:' src                                         # expect gated by record mode
```

Manual matrix from plan T4.6: 320 / 375 / 414 / 768 / 820 / 1024 / 1440, plus split-screen with a
<880px table container at a >1024px viewport to prove the sticky header offset stays 56px.
