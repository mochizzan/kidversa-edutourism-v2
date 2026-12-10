# 03 — Report card (A4) audit

**Date:** 2026-11-26 · **Scope:** read-only audit of `frontend/src/report/*`, `frontend/src/pages/reports/ReportsPage.tsx`, `frontend/src/pages/view/ReportPage.tsx` and `docs/ui/2026-11-26-responsive-redesign-plan.md §2.5` (W4 / T2.4–T2.5).
**Hard constraint respected throughout:** `#report-a4` stays a non-responsive, fixed 210 × 297 mm (1:1.414) page with fixed type scale and 1:1 print/export. Only the on-screen preview wrapper may scale uniformly. Nothing in this document proposes reflow, responsive typography, or mobile media queries inside `report.css`.

---

## 0. Executive summary (prioritised)

| # | Severity | Finding | Evidence |
|---|----------|---------|----------|
| F1 | **P1** | Browser **print is broken today**: the preview wrapper's inline `width`/`height`/`overflow:hidden` + inner `transform: scale()` survive `@media print`, while `.report-a4` is switched to `width:auto;height:auto;padding:0`. Printing the page yields a scaled, clipped sheet instead of 1:1 A4. `report.css` has no override for the wrapper because it has no class. | `ReportPage.tsx:139-153`, `ReportsPage.tsx:299-319`, `report.css:15-18,367-374` |
| F2 | **P1** | Two byte-for-byte duplicate scale-to-fit wrappers (`MM`/`PAGE_W`/`PAGE_H`, `ResizeObserver` effect, three nested divs). They must be extracted into one `ReportPreview` before W4 can add print/overflow/touch fixes once. | `ReportPage.tsx:21-24,71-80,139-153`; `ReportsPage.tsx:39-42,141-149,299-319` |
| F3 | **P2** | Export is coupled to a **global ID** (`document.getElementById('report-a4')`). A shared wrapper must keep exactly one `#report-a4` per page, keep the ID on the same root node, and never move the preview transform onto that node or its descendants (the internal content-fit transform is a deliberate exception and is part of the export). | `export.ts:26-28`; `ReportView.tsx:96,104`; `ReportPage.tsx:149-150` |
| F4 | **P2** | No minimum scale and no small-screen affordance: at 320 px the sheet scales to ≈0.30–0.36, so 8–11 px type renders at ~3–4 px. The whole sheet *is* visible and correctly proportioned (no horizontal overflow), but unreadable. Only uniform scaling is allowed, so any remedy must be a non-exported full-screen zoom/lightbox — not reflow. | `ReportPage.tsx:75,139-153`; `ReportsPage.tsx:144,299-319`; `index.css:41,1389-1393` |
| F5 | **P2** | Export chrome has drifted (small vs default buttons, Card vs PageHeader placement, toast vs inline error, loading state only on the public page). Unify via `ReportPreview` props while keeping the existing i18n keys and accessible names so tests stay green. | `ReportsPage.tsx:272-289,191-197`; `ReportPage.tsx:125-138,82-99` |
| F6 | **P3** | jsdom installs a **no-op** `ResizeObserver` and reports `clientWidth === 0`; both effects compute `scale = 0`, so tests render a zero-size sheet. The shared component must guard zero width and fall back (`window.innerWidth`), and must still call `update()` once on mount for stub observers that never fire. | `test/setup.ts:41-47`; `ReportPage.tsx:75`; `ReportsPage.tsx:144` |
| F7 | **P3** | PNG resolution is device-dependent: `toPng` is called without `pixelRatio`, so html-to-image uses `window.devicePixelRatio` (e.g. DPR 3 → ~2381 × 3368 px on a phone). Geometry/aspect stays 1:1 A4; only bytes/resolution vary. Setting `pixelRatio: 1` is a product decision, not an automatic fix. | `export.ts:28` |
| F8 | **P3** | Gated images are `opacity: 0` until `onLoad` with a 10 s timeout → "Coba lagi" retry. Export clicked during that window captures invisible images or the retry button. Independent of the wrapper; note for T2.5. | `ReportView.tsx:38-69`; `report.css:298-305` |
| F9 | **P3** | Plan §1 claims the two wrappers "drift (borders, max widths, …)". **Borders do not drift** — both use `1px solid var(--kv-border)`. Real drift is in surrounding chrome (§3). Correct the plan wording if it is used as an acceptance source. | `ReportPage.tsx:146`; `ReportsPage.tsx:306`; plan `:38-41` |

---

## 1. How A4 fixed geometry works today

### 1.1 The card itself (`frontend/src/report/report.css`, `ReportView.tsx`)

* `@page { size: A4 portrait; margin: 10mm; }` — browser-print page box (`report.css:15-18`).
* `.report-a4` is the export target: `width:210mm; height:297mm; padding:10mm; overflow:hidden; box-sizing:border-box; background:#fff; font-size:11px/15px; print-color-adjust:exact` (`report.css:20-35`). 210/297 = 0.70707 → exact 1:1.414 aspect. Content area = 190 × 277 mm.
* `.report-a4__sheet { position:relative; height:100% }` (`report.css:37-40`) is the measuring box for the **single-page content fit**.
* `.report-a4__content { display:flow-root; transform-origin: top center }` (`report.css:42-45`).
* **Internal content fit (different from preview fit):** `ReportView` measures `sheet.clientHeight` vs `content.offsetHeight` in a `useLayoutEffect`, and when natural content exceeds one page sets `transform: scale(fit)` on `.report-a4__content` (`ReportView.tsx:76-91,100-105`), plus an overflow pill inside the page (`ReportView.tsx:97-99`, CSS `report.css:47-59`). Because `transform` does not change layout size, `ResizeObserver` on `content` (`ReportView.tsx:88-90`) cannot loop. No auto-pagination. This transform **is part of the export** by design (acceptance).
* All internal type/spacing is fixed px/mm; `report.css` contains **no responsive media query** — only `@media print` (`report.css:367-374`). Verified by grep: no `max-width`, `clamp()`, or breakpoint rule in that file.
* Print rule: `.report-a4 { width:auto; height:auto; padding:0; overflow:visible }` (`report.css:367-374`) lets `@page` supply the 10 mm margins instead of the on-screen inner padding.
* Assessment cells use a 0–3 **level** scale — `0=Belum`, `1=Mulai`, `2=Bisa`, `3=Mandiri` — replacing the old 1–4 star rating (BB/MB/BSH/BSB). Each level renders a `.ra-level` highlighter chip inside the fixed-width `Tingkat` column: a small rotated solid swatch (`.ra-level__swatch`) beside a label (`.ra-level__text`) sitting on a translucent swipe (`linear-gradient(transparent 45%, var(--ra-level-N-bg) 45%)`). Level 0 is a valid stored value and shows `Belum`; only non-integer or out-of-range values (< 0 or > 3) fall back to `—`. Colour is always paired with the label text, and `.ra-level` sets `print-color-adjust: exact` so the swipes survive PNG/PDF and browser print. This is a fixed, compact mm-based treatment: no responsive rules or type-scale change inside `report.css`, and no change to the A4 geometry/export invariants above.

### 1.2 Preview scale on screen (both consumers)

Constants are duplicated with identical values:

```ts
/** CSS 1mm = 96/25.4px — matches the fixed 210×297mm page box exactly. */
const MM = 96 / 25.4            // 3.779527559…
const PAGE_W = 210 * MM         // 793.7008 px
const PAGE_H = 297 * MM         // 1122.5197 px
```
`ReportPage.tsx:21-24`, `ReportsPage.tsx:39-42`.

`ResizeObserver` is used in **three** places in the report flow:
1. `ReportView.tsx:88` — observes `.report-a4__content` for the internal single-page fit (vertical).
2. `ReportPage.tsx:77` — observes the preview box for width fit.
3. `ReportsPage.tsx:146` — same, duplicate.

Both preview effects are identical apart from the dependency (`[data]` vs `[report]`):

```ts
const update = () => setScale(Math.min(1, box.clientWidth / PAGE_W))
update()
const observer = new ResizeObserver(update)
observer.observe(box)
return () => observer.disconnect()
```
`ReportPage.tsx:71-80`, `ReportsPage.tsx:141-149`.

Preview DOM (identical structure, `ReportPage.tsx:139-153`, `ReportsPage.tsx:299-319`):

```
<div ref={boxRef}>                         ← observer target, block, parent-driven width
  <div style={{ width: PAGE_W*scale,       ← aspect-preserving stage
                height: PAGE_H*scale,
                margin: '0 auto',
                overflow: 'hidden',
                border: '1px solid var(--kv-border)' }}>
    <div style={{ width: PAGE_W,           ← unscaled layout size (793.7 px)
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left' }}>
      <ReportView data={…} />              ← renders #report-a4 (210×297 mm)
    </div>
  </div>
</div>
```

Key properties:
* `scale = min(1, boxWidth / PAGE_W)` — never upscales; no floor.
* Stage width/height scale together → aspect stays exactly 210:297; `margin:0 auto` centres; `overflow:hidden` clips the unscaled inner box to the scaled stage.
* The outer box width is parent-driven and the stage width is ≤ box width, so `ResizeObserver` cannot feed back into itself.
* The transform is on an **ancestor** of `#report-a4`, not on the node html-to-image captures (§3).

---

## 2. Duplicated wrappers — line-by-line comparison

| Aspect | `ReportPage.tsx` (public) | `ReportsPage.tsx` (admin) | Drift? |
|---|---|---|---|
| mm constants | `21-24` | `39-42` | **Identical text** |
| ref + state | `37-38` (`boxRef`, `scale`) | `139-140` | Identical |
| layout effect | `71-80`, deps `[data]` | `141-149`, deps `[report]` | Identical except dep name |
| formula | `Math.min(1, box.clientWidth / PAGE_W)` (`:75`) | same (`:144`) | Identical |
| observer | `new ResizeObserver(update)` (`:77-79`) | same (`:146-148`) | Identical |
| stage width/height | `PAGE_W * scale`, `PAGE_H * scale` (`:142-143`) | same (`:302-303`) | Identical |
| centring / clipping | `margin:'0 auto'`, `overflow:'hidden'` (`:144-145`) | same (`:304-305`) | Identical |
| border | `1px solid var(--kv-border)` (`:146`) | same (`:306`) | **Identical** (plan §1 overstates drift) |
| scaler | `width:PAGE_W, transform:scale(scale), transformOrigin:'top left'` (`:149`) | same (`:311-314`) | Identical |
| `ReportView` child | `<ReportView data={data} />` (`:150`) | `<ReportView data={report} />` (`:316`) | Only prop variable |
| Page container | `<div className="kv-content" style={{maxWidth:960, margin:'0 auto'}}>` (`:121`) | no wrapper; preview inside antd `<Card>` (`:261`) | **Real drift** — admin preview is narrower on phones due to Card body padding |
| Preview title | `PageHeader` title (`:122-135`) | `Typography.Title level={2}.kv-card-title` inside Card (`:269-271`) | Real drift |
| Export buttons | 2 default `<Button>` in `PageHeader.actions` (`:125-134`), `disabled={exporting !== null}`, `loading={exporting===kind}` | 2 `size="small"` buttons in `<Flex wrap><Space wrap>` (`:272-289`), `disabled={report===null}`, no loading | Real drift |
| Export error | inline `<Alert>` (`:136-138`), state `exportError` (`:35,92-95`) | `useErrorToast()` → toast (`:47,191-197`) | Real drift |
| Overflow notice | only inside `ReportView` (`:97-99`) — none in wrapper | same | No wrapper drift |
| Print override for wrapper | none | none | Same defect (F1) |

**Conclusion:** the *scale wrapper* is already consistent; the drift is entirely in preview chrome and page containers. Extracting the wrapper alone fixes F2/F1/F6; the chrome should be unified through props (§5) to stop future drift.

---

## 3. Export paths — what a shared wrapper must preserve

### 3.1 Current paths (`frontend/src/report/export.ts`)

```ts
const node = document.getElementById('report-a4')       // :26
if (!node) throw new Error('report node #report-a4 not found')  // :27
const png = await toPng(node, { cacheBust: true })       // :28
```
* **PNG:** `toPng(node, {cacheBust:true})` clones `#report-a4` into an SVG `foreignObject`, embeds styles/images/fonts, rasterises at `devicePixelRatio`. Downloaded via a temporary anchor (`:40-45`).
* **PDF:** `new jsPDF({orientation:'p', unit:'mm', format:'a4'})` + `doc.addImage(png,'PNG',0,0,210,297)` + `doc.save(name)` (`:32-37`). No `doc.html()`. The PNG is already 210 × 297 mm, so it is full-bleed; the visual 10 mm margin is baked into the node's `padding:10mm`.
* Filename sanitisation is centralised here (`:12-20,29-30`) and covered by `export.test.ts:50-109`.

### 3.2 Invariants a shared `ReportPreview` must keep

1. **Exactly one `#report-a4` per page, on the same root node** (`ReportView.tsx:96`). Never render a second hidden/print copy (duplicate ID would make `getElementById` pick the wrong node). Never move the ID to a wrapper.
2. **Preview transform must stay on a wrapper ancestor**, not on `#report-a4` nor on `.report-a4__sheet`/`__content`. html-to-image copies the captured node's own and descendant computed styles; ancestor transforms are *not* inherited into the clone, which is why current exports are 1:1 despite the on-screen scale (`ReportPage.tsx:149-150` vs `export.ts:26-28`). Moving `transform:scale(scale)` onto `#report-a4` would bake the preview scale into the PNG and break PDF.
3. **The internal `ReportView` fit transform on `.report-a4__content` must remain** (`ReportView.tsx:104`) — it is intentionally part of the export (overflow notice included).
4. **Keep the node's fixed CSS box**: `210×297mm`, `padding:10mm`, `overflow:hidden` (`report.css:20-35`). Do not let the wrapper set `width:100%`, `aspect-ratio`, or any size on `#report-a4`.
5. **Keep `cacheBust:true`** (`export.ts:28`) so gated `/uploads/...` images re-fetch rather than resolving to a stale cached placeholder.
6. **Keep the jsPDF call shape** `{orientation:'p',unit:'mm',format:'a4'}` + `addImage(png,'PNG',0,0,210,297)` (`export.ts:34-35`) — asserted verbatim by `export.test.ts:106-108`, `ReportPage.test.tsx:109-114`, `report.integration.test.tsx:101-105`.
7. **Do not add a print `display:none` to the preview wrapper without an unwrapped replacement** — that would remove the export target from the printed DOM. Use style resets instead (F1 fix).
8. **Do not add `pixelRatio`, `backgroundColor`, `skipFonts`, or `filter` options without an explicit decision** — they change output bytes even though geometry stays 1:1.

### 3.3 Pitfalls to record for T2.5

* `@page { size:A4; margin:10mm }` (`report.css:15-18`) applies **only to browser print**. jsPDF ignores CSS `@page`; its 10 mm visual margin comes from the node's `padding:10mm`. Changing print padding without changing the node makes the two paths diverge.
* F1 above: inline wrapper styles beat the print rule. The shared component should add a class-based `@media print` override in a **new** `report-preview.css` (not `report.css`) with `!important` on `width/height/transform/overflow/border` for the stage and scaler, and hide only the export controls. This restores 1:1 print without touching the card CSS.
* `devicePixelRatio` (F7): PNG resolution varies by device; aspect and physical size do not.
* Gated images (F8): `opacity:0` until `onLoad`; a 10 s timeout swaps to a "Coba lagi" button which is then captured if the user exports late. Consider disabling export until images are ready (separate change, outside wrapper scope).
* `toPng` waits on `document.fonts.ready` by default; no web font is loaded here (`report.css:29-30` uses system-ui), so this is a no-op.

---

## 4. Small-screen behaviour (320 / 375 px)

Geometry maths (CSS px, `PAGE_W = 793.7008`, `PAGE_H = 1122.5197`):

| Viewport | Available box (public page) | scale | Stage W × H | Sheet visible? |
|---|---|---|---|---|
| 320 px | `320 − 2×16 = 288` (`index.css:1389-1393`, `--kv-space-4 = 16px` at `:41`) | `288/793.7 ≈ 0.3629` | 288 × 407.4 | Yes, aspect 1:1.414 |
| 320 px (admin, inside antd Card) | ~240–256 after Card body padding | ≈0.30–0.32 | 240–256 × 339–362 | Yes, narrower |
| 375 px | `375 − 32 = 343` | ≈0.4321 | 343 × 485.1 | Yes |
| ≥794 px content width | clamp to 1 | 1 | 793.7 × 1122.5 | Yes |

* **Whole sheet visible / proportioned:** yes. `stage.width = PAGE_W*scale`, `stage.height = PAGE_H*scale`, `overflow:hidden`, inner `transform-origin: top left` (`ReportPage.tsx:139-153`). No horizontal overflow originates from the preview; the stage is never wider than its box and is centred with `margin:0 auto`.
* **Minimum scale:** none. `Math.min(1, …)` has no floor (`:75`, `:144`). This is correct for the hard constraint (a floor would clip the sheet), but at 320 px the 8–11 px report type is rendered at ~3–4 px — effectively unreadable. If legibility is required, add a **full-screen/lightbox zoom that reuses the same uniform transform and is excluded from export**; do not reflow or clamp fonts in `report.css`.
* **Export controls reachable:** yes. Both pages' buttons remain in the DOM at all widths. Global CSS sets `.ant-btn { min-height:44px }` at ≤768 px (`index.css:1424-1433`), which overrides antd's small-button `height:24px` because `min-height` wins over `height`. So even `size="small"` admin buttons are 44 px tall on phones (but still small-looking); widths of "Unduh PNG"/"Unduh PDF" exceed 44 px.
* **Stacking below the title at ≤480:** not implemented explicitly. `PageHeader` is `Flex wrap` (`PageHeader.tsx:14`, CSS `index.css:869-916`) and the admin preview header is another `Flex wrap` (`ReportsPage.tsx:262-290`), so buttons wrap incidentally; there is no column stacking rule. Global CSS at ≤768 has no `.kv-page-header` stacking block (that is T1.6, still open). Plan §2.5 requires an explicit stacked layout — add it in `report-preview.css` via the component's actions class, not in `report.css`.
* **jsdom note:** `clientWidth` is 0 → `scale = 0` in tests (F6), so existing tests never exercise real preview geometry; they assert only `#report-a4` presence and export calls (`ReportPage.test.tsx:63-66,90-95`; `ReportsPage.test.tsx:223-259`).

---

## 5. Proposed shared `ReportPreview` (W4 / T2.4)

### 5.1 Location and files

* New `frontend/src/report/ReportPreview.tsx` (+ `ReportPreview.test.tsx`).
* New `frontend/src/report/report-preview.css` — wrapper-only styles, print override, ≤480 actions stacking, 44 px targets. **`report.css` untouched** except no changes at all; the card CSS contract stays frozen.

### 5.2 API

```ts
export interface ExportMeta {
  childName: string
  topicName: string
  sessionDate: string
}

export interface ReportPreviewProps {
  data: ReportData
  /** Filename inputs. Omit only when showExport={false}. */
  exportMeta?: ExportMeta
  /** Built-in PNG/PDF controls. Default true. */
  showExport?: boolean
  /** Accessible labels so each page keeps its i18n keys. Defaults: 'Unduh PNG' / 'Unduh PDF' in ID context. */
  labels?: { png: string; pdf: string }
  /** Controlled busy state for the built-in controls (public page keeps its loading spinners). */
  exporting?: 'png' | 'pdf' | null
  /** Page decides toast vs inline Alert; component owns the exportReport call. */
  onExportError?: (error: unknown) => void
  /** Optional slot above the sheet (title / extra controls). */
  header?: ReactNode
  className?: string
}
```

Rationale: the component owns the only duplicated logic (constants, observer, transform, aspect box, border) **and** the two export buttons so their placement/hit-area cannot drift again. Pages keep their own i18n keys, error presentation, and loading state via props.

### 5.3 DOM structure

```tsx
<div className={`rp-preview ${className ?? ''}`} data-report-preview>
  {header}
  {showExport && (
    <div className="rp-preview__actions">
      <Button icon={<DownloadOutlined />} disabled={busy}
              loading={exporting === 'png'} onClick={() => void run('png')}>{labels.png}</Button>
      <Button icon={<DownloadOutlined />} disabled={busy}
              loading={exporting === 'pdf'} onClick={() => void run('pdf')}>{labels.pdf}</Button>
    </div>
  )}
  <div className="rp-preview__frame" ref={boxRef}>
    <div className="rp-preview__stage">
      <div className="rp-preview__scaler"
           style={{ width: PAGE_W, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        <ReportView data={data} />
      </div>
    </div>
  </div>
</div>
```

* `boxRef` → observer target, width from parent only.
* `stage` → aspect-preserving, bordered, `margin:0 auto`, `overflow:hidden`, inline width/height `PAGE_W*scale` / `PAGE_H*scale` (same as today).
* `scaler` → the **only** preview transform, on an ancestor of `#report-a4`.
* `ReportView` itself is unchanged and still renders the sole `#report-a4`.

### 5.4 Scale algorithm + jsdom fallback

```ts
const MM = 96 / 25.4
const PAGE_W = 210 * MM
const PAGE_H = 297 * MM

const measure = () => {
  const box = boxRef.current
  if (!box) return
  // jsdom: clientWidth is 0; use the plan's window fallback (§2.1) so we never
  // render a zero-size sheet. Keep 1 when neither measurement is available.
  const width = box.clientWidth > 0
    ? box.clientWidth
    : (typeof window !== 'undefined' ? window.innerWidth : PAGE_W)
  if (width <= 0) return
  const next = Math.min(1, width / PAGE_W)   // NO floor: whole sheet must fit
  setScale(next)
}

useLayoutEffect(() => {
  measure()                                  // handles no-op/stub observers
  if (typeof ResizeObserver === 'undefined' || globalThis.ResizeObserver === NOOP_STUB) {
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }
  const ro = new ResizeObserver(measure)
  if (boxRef.current) ro.observe(boxRef.current)
  return () => ro.disconnect()
}, [/* measure is stable via useCallback; no data dep needed — box size is parent-driven */])
```

* No minimum scale (hard constraint).
* `window.innerWidth` fallback matches plan §2.1 (`ResizeObserver` source of truth; jsdom falls back to `window.innerWidth`).
* `measure()` on mount covers the global no-op stub in `test/setup.ts:41-47` which never invokes the callback.
* Detect the stub defensively (e.g. `typeof ResizeObserver === 'function'` plus a one-shot `resize` listener always attached as a cheap safety net) rather than trying to identify a no-op class.
* `useLayoutEffect` keeps the first paint scaled (no 793 px flash).

### 5.5 CSS contract (`report-preview.css`, new file)

```css
.rp-preview__frame { width: 100%; }
.rp-preview__stage {
  position: relative; margin: 0 auto; overflow: hidden;
  border: 1px solid var(--kv-border); background: var(--kv-canvas);
}
.rp-preview__scaler { transform-origin: top left; }
.rp-preview__actions { display: flex; flex-wrap: wrap; gap: var(--kv-space-2); }

@media (max-width: 480px) {
  .rp-preview__actions { flex-direction: column; align-items: stretch; }
  .rp-preview__actions .ant-btn { min-height: 44px; width: 100%; }
}
@media (hover: none), (pointer: coarse) {
  .rp-preview__actions .ant-btn { min-height: 44px; }
}
@media print {
  /* inline styles today; !important is required to restore 1:1 print (F1) */
  .rp-preview__stage, .rp-preview__scaler {
    width: auto !important; height: auto !important;
    transform: none !important; overflow: visible !important; border: 0 !important;
  }
  .rp-preview__actions { display: none !important; }
}
```

No `font-size`, `clamp()`, grid change, or breakpoint rule touches `report.css`.

### 5.6 Migration of the two pages

**`ReportsPage.tsx`**
* Delete `:39-42` constants, `:139-140` ref/state, `:141-149` effect, and `:299-319` wrapper JSX.
* Keep the `<Card>` and its `kv-card-title` heading (`:261-271`); replace the `<Space>` of buttons at `:272-289` and the `runExport` helper at `:191-197` with:
  ```tsx
  <ReportPreview
    data={report}
    exportMeta={{ childName, topicName: topic.name, sessionDate: detail.session.date }}
    labels={{ png: t('reports.exportPng'), pdf: t('reports.exportPdf') }}
    onExportError={toast}
  />
  ```
* `useErrorToast()` stays on the page (`:47`) and is passed down; the existing test that mocks `../../report/export` (`ReportsPage.test.tsx:23-24`) still intercepts the call because the mock is module-level.

**`ReportPage.tsx`**
* Delete `:21-24` constants, `:37-38` `boxRef`/`scale`, `:71-80` effect, and `:139-153` wrapper JSX.
* Keep `PageHeader` title/description and inline error `<Alert>` (`:121-138`), but move the buttons from `PageHeader.actions` (`:125-134`) into `ReportPreview`:
  ```tsx
  <ReportPreview
    data={data}
    exportMeta={{ childName: data.child.name, topicName: data.topic.name, sessionDate: data.session.date }}
    labels={{ png: t('report:export.png'), pdf: t('report:export.pdf') }}
    exporting={exporting}
    onExportError={(e) => setExportError(/* same translation logic as :92-95 */)}
  />
  ```
* Keep the `exporting` state and `download` logic gate in the page, or move the `exportReport` call into `ReportPreview` and let `onExport`+`exporting` be controlled — either way `toPng` must still receive `document.getElementById('report-a4')`. Because accessible names are supplied via `labels`, `ReportPage.test.tsx:88,107` and `report.integration.test.tsx:80,99` keep working unchanged.
* The `kv-content` maxWidth 960 wrapper (`:121`) stays; it is page chrome, not preview logic.

### 5.7 Tests to keep and add

**Keep unchanged (regression net for export geometry):**
* `report/ReportView.test.tsx` — all sections, em-dash, incomplete banner, image gate, language, and especially `:145-162` (internal content fit `scale(0.x)` + overflow notice) and `:165-177` (A4 class hooks).
* `report/export.test.ts:50-117` — filenames, anchor download, `cacheBust:true`, jsPDF args `addImage(…,0,0,210,297)`.
* `pages/view/ReportPage.test.tsx:49-114` and `pages/view/report.integration.test.tsx:41-106` — no-auth fetch, `#report-a4` presence, `toPng(node, {cacheBust:true})`, PDF A4 args, invalid-link/stream cases.
* `pages/reports/ReportsPage.test.tsx:223-259` — PNG/PDF export calls and toast-on-error. (These mock `exportReport`, so moving the call into `ReportPreview` is safe.)

**Add `report/ReportPreview.test.tsx`:**
1. Renders **exactly one** `#report-a4.report-a4`; `document.querySelectorAll('#report-a4')` length 1 (export target uniqueness).
2. Narrow box: mock `clientWidth = 288` → stage width ≈288, height ≈407.4, scaler `transform: scale(0.3628…)`, `transformOrigin: 'top left'`; assert `#report-a4` itself has **no** inline transform and its parent is `.rp-preview__scaler`.
3. Wide box: `clientWidth = 1200` → scale 1 (no transform or `scale(1)`), stage width `793.70…`.
4. No floor: very narrow box (e.g. 120 px) → scale ≈0.151, stage still ≤ box width, no horizontal overflow (assert no `min-width` on stage).
5. jsdom fallback: with `ResizeObserver` deleted from `globalThis`, render → scale computed from `window.innerWidth`, not 0; with the no-op stub from `setup.ts`, render → initial `measure()` still applies.
6. Observer lifecycle: fake `ResizeObserver` capturing `observe`/`disconnect`; assert one observation of `.rp-preview__frame` and disconnect on unmount; assert a resize callback recomputes scale.
7. Built-in controls: clicking calls `exportReport` with `*exportMeta`; `exporting='pdf'` disables both buttons and shows loading on PDF; a rejection is forwarded to `onExportError` exactly once; buttons expose the supplied labels as accessible names.
8. `showExport={false}` renders no buttons (public page option if kept).
9. Print-CSS contract (css:false style, like `ReportView.test.tsx:165-177`): read `report-preview.css` text and assert a `@media print` block resets `transform`, `overflow`, `width` on `.rp-preview__stage`/`__scaler` — guards F1 against regression without needing a browser.
10. Manual viewport matrix (plan T4.6) at 320/375/414: record full sheet visible, no document-level horizontal scroll, both export buttons ≥44 px. jsdom cannot evaluate media queries, so this must be a real-browser check or an assertion of the class hooks + stylesheet.

**Verification commands after implementation (plan §5):**
```bash
cd frontend
npm run typecheck
npm run lint
npx vitest run
npx vitest run --config vitest.integration.config.ts
```

---

## 6. Non-goals / guardrails (restated)

* No change to `#report-a4` size, padding, type scale, or `overflow:hidden`.
* No responsive media query, `clamp()`, card mode, or reflow inside `report.css`.
* No second `#report-a4`, no transform on the exported node, no change to `toPng`/jsPDF options.
* No backend/API changes; no business-logic rewrite; i18n keys and accessible button names stay stable.
