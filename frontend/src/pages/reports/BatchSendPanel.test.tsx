/**
 * Session report matrix + batch actions (F-12 / FL-13): one Actions menu holds
 * Send, AI and Revoke Link. The matrix renders, sends still chunk ≤10 per
 * request with per-item SENT/FAILED merge + copy fallbacks, whole-chunk
 * failures keep their original idem key for a later re-selection, AI batch
 * endpoints receive every selected row, and revoke gates on EVERY selected row
 * carrying the link kind before firing parallel per-token POSTs.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useLocation } from 'react-router'
import BatchSendPanel from './BatchSendPanel'
import { renderApp } from '../../test/render'
import { server } from '../../test/setup'
import { ok } from '../../test/handlers'
import { expectNotification, findAlert } from '../../test/toast'
import { chooseOption, detailFixture, openDropdown, reportsRow, stubClipboard } from '../../test/helpers.cov-session'
import type { ReportsRow } from '../../lib/session-contracts'

type User = ReturnType<typeof userEvent.setup>
type BatchItem = { child_id: number; session_topic_id: number }

interface BatchCapture {
  chunkSizes: number[]
  idemKeys: string[]
  bodies: Array<BatchItem[]>
}

function batchHandler(capture: BatchCapture, respond: (chunk: BatchItem[], call: number) => Response) {
  return http.post('/api/sessions/1/batch-send', async ({ request }) => {
    const body = (await request.json()) as { items: BatchItem[] }
    capture.chunkSizes.push(body.items.length)
    capture.bodies.push(body.items)
    capture.idemKeys.push(request.headers.get('X-Idempotency-Key') ?? '')
    return respond(body.items, capture.chunkSizes.length)
  })
}

function newCapture(): BatchCapture {
  return { chunkSizes: [], idemKeys: [], bodies: [] }
}

function matrixHandler(rows: ReportsRow[]) {
  // BatchSendPanel now loads the session detail for the group filter (REQ7).
  return [
    http.get('/api/sessions/1', () => ok(detailFixture())),
    http.get('/api/sessions/1/reports', () => ok(rows)),
  ]
}

function manyRows(count: number): ReportsRow[] {
  return Array.from({ length: count }, (_unused, index) =>
    reportsRow(index + 1, `Anak ${index + 1}`, 3, {
      report_url: index % 2 === 0 ? `/view/report?token=t${index + 1}` : null,
    }),
  )
}

/** SENT for even child ids, FAILED(WA_FAILED) for odds. */
function alternatingRespond(chunk: BatchItem[]) {
  return ok({
    items: chunk.map((item) => ({
      child_id: item.child_id,
      session_topic_id: item.session_topic_id,
      status: item.child_id % 2 === 0 ? 'SENT' : 'FAILED',
      ...(item.child_id % 2 === 0 ? {} : { code: 'WA_FAILED' }),
    })),
  })
}

/* ---------- Actions-menu interaction helpers ---------- */

const LABEL = {
  actions: 'Aksi',
  send: 'Kirim',
  ai: 'AI',
  narrative: 'Buat Narasi (AI)',
  mission: 'Pilih Misi (AI)',
  revoke: 'Cabut Tautan',
  revokeGallery: 'Cabut Tautan Galeri',
  revokeReport: 'Cabut Tautan Rapor',
  noSelection: 'Pilih minimal satu siswa terlebih dahulu',
  noReport: 'Setiap siswa terpilih harus memiliki tautan rapor',
  noGallery: 'Setiap siswa terpilih harus memiliki tautan galeri',
}

function actionsTrigger(): HTMLElement {
  return screen.getByRole('button', { name: LABEL.actions })
}

/** Disabled items add an sr-only reason to their label — exclude it when matching. */
function menuItemText(node: HTMLElement): string {
  const content = node.querySelector('.ant-dropdown-menu-title-content') ?? node
  if (content.querySelector('.kv-sr-only') === null) return (content.textContent ?? '').trim()
  const clean = content.cloneNode(true) as HTMLElement
  clean.querySelectorAll('.kv-sr-only').forEach((reason) => reason.remove())
  return (clean.textContent ?? '').trim()
}

/** Menu items keep their portal in the DOM after close — take the newest. */
function menuItemByText(label: string, exact = false): HTMLElement | undefined {
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>(
      '.ant-dropdown-menu-item, .ant-dropdown-menu-submenu-title',
    ),
  )
  return nodes.findLast((node) => {
    const text = menuItemText(node)
    return exact ? text === label : text.startsWith(label)
  })
}

async function findMenuItem(label: string, exact = false): Promise<HTMLElement> {
  return waitFor(() => {
    const item = menuItemByText(label, exact)
    expect(item, `menu item "${label}"`).toBeTruthy()
    return item as HTMLElement
  })
}

async function openActions(user: User): Promise<void> {
  await user.click(actionsTrigger())
  await findMenuItem(LABEL.send, true)
}

async function openSubmenu(user: User, title: string, childLabel: string): Promise<void> {
  await user.hover(await findMenuItem(title, true))
  await findMenuItem(childLabel)
}

async function clickMenuItem(user: User, label: string, exact = false): Promise<void> {
  await user.click(await findMenuItem(label, exact))
}

function expectDisabled(label: string, reason: string): void {
  const item = menuItemByText(label)
  expect(item, `disabled item "${label}"`).toBeTruthy()
  // Gated items stay focusable (aria-disabled) so the reason is keyboard
  // reachable; visual inertness is owned by the component's own class.
  expect(item).toHaveClass('kv-actions-menu__item--disabled')
  expect(item?.querySelector('[aria-disabled="true"]')).toBeTruthy()
  expect(within(item as HTMLElement).getByText(reason)).toBeInTheDocument()
}

function expectEnabled(label: string): void {
  const item = menuItemByText(label)
  expect(item, `enabled item "${label}"`).toBeTruthy()
  expect(item).not.toHaveClass('kv-actions-menu__item--disabled')
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}</div>
}

describe('batch send panel', () => {
  beforeEach(() => {
    // The pending per-chunk idem map persists per session (06§3) — start clean.
    sessionStorage.clear()
  })

  it('stid scopes the matrix to one topic; the row action opens that child report', async () => {
    server.use(
      http.get('/api/sessions/1', () => ok(detailFixture())),
      http.get('/api/sessions/1/reports', () =>
        ok([
          reportsRow(2, 'Aisyah Putri', 3),
          reportsRow(3, 'Budi Santoso', 4, { topic_name: 'Tenun Nusantara' }),
        ]),
      ),
    )
    const user = userEvent.setup()
    renderApp(
      <>
        <BatchSendPanel sid="1" stid={3} />
        <LocationProbe />
      </>,
    )

    await screen.findByText('Aisyah Putri')
    expect(screen.queryByText('Budi Santoso')).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Topik' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Buka rapor' }))
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/reports/1/topics/3/children/2',
    )
  })

  it('the group filter narrows the matrix to the selected group’s members', async () => {
    const detail = detailFixture()
    detail.groups[0].members = [
      { child_id: 2, name: 'Aisyah Putri', age: 8, school: 'SD Cendekia', consent: 'SETUJU' },
    ]
    server.use(
      http.get('/api/sessions/1', () => ok(detail)),
      http.get('/api/sessions/1/reports', () =>
        ok([reportsRow(2, 'Aisyah Putri'), reportsRow(3, 'Budi Santoso')]),
      ),
    )
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    screen.getByText('Budi Santoso')

    await openDropdown(screen.getByRole('combobox'))
    await chooseOption('Kelompok Merah')
    await waitFor(() => expect(screen.queryByText('Budi Santoso')).toBeNull())
    screen.getByText('Aisyah Putri')
  })

  it('renders the matrix rows and gates every action until a row is selected', async () => {
    server.use(...matrixHandler([reportsRow(2, 'Aisyah Putri'), reportsRow(3, 'Budi Santoso')]))
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    screen.getByText('Budi Santoso')
    expect(screen.getAllByText('Penilaian lengkap')).toHaveLength(2)
    screen.getByText('Pilih minimal satu baris.')

    await openActions(user)
    expectDisabled(LABEL.send, LABEL.noSelection)
  })

  it('replaces the standalone Send / Retry buttons with one Actions trigger', async () => {
    server.use(...matrixHandler([reportsRow(2, 'Aisyah Putri')]))
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    expect(screen.getByRole('button', { name: LABEL.actions })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Kirim$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ulangi yang gagal' })).toBeNull()
  })

  it('the menu exposes Send, AI → [narrative, missions], Revoke Link → [gallery, report] with gating reasons', async () => {
    server.use(...matrixHandler([reportsRow(2, 'Aisyah Putri', 3, { report_url: '/view/report?token=rt' })]))
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    await openActions(user)

    expect(await findMenuItem(LABEL.send, true)).toBeInTheDocument()
    expect(await findMenuItem(LABEL.ai, true)).toHaveAttribute('aria-haspopup')
    expect(await findMenuItem(LABEL.revoke, true)).toHaveAttribute('aria-haspopup')

    await openSubmenu(user, LABEL.ai, LABEL.narrative)
    expect(await findMenuItem(LABEL.mission)).toBeInTheDocument()
    expectDisabled(LABEL.narrative, LABEL.noSelection)
    expectDisabled(LABEL.mission, LABEL.noSelection)

    await openSubmenu(user, LABEL.revoke, LABEL.revokeGallery)
    expect(await findMenuItem(LABEL.revokeReport)).toBeInTheDocument()
    // One row has a report link but no gallery link.
    expectDisabled(LABEL.revokeReport, LABEL.noReport)
    expectDisabled(LABEL.revokeGallery, LABEL.noGallery)
  })

  it('an empty matrix response renders the house empty state, never a stuck loading state', async () => {
    // Zero report records (e.g. a session with no members): the empty array
    // settles the panel into the shared DataTable empty state.
    server.use(...matrixHandler([]))
    renderApp(<BatchSendPanel sid="1" />)

    expect(await screen.findByText('Belum ada peserta')).toBeInTheDocument()
    expect(screen.getByText('Kirim massal')).toBeInTheDocument()
  })

  it('a null data payload normalizes to an empty list instead of loading forever', async () => {
    // Defensive: a `{"data":null}` envelope (Go nil-slice serialization) must
    // not pin the Table in `loading` — normalize to [] and render empty.
    server.use(
      http.get('/api/sessions/1', () => ok(detailFixture())),
      http.get('/api/sessions/1/reports', () => HttpResponse.json({ data: null })),
    )
    renderApp(<BatchSendPanel sid="1" />)

    expect(await screen.findByText('Belum ada peserta')).toBeInTheDocument()
    expect(screen.getByText('Kirim massal')).toBeInTheDocument()
  })

  it('chunks ≤10 per request, merges per-item results, and keeps copy fallbacks', async () => {
    const capture = newCapture()
    const rows = manyRows(23)
    server.use(
      ...matrixHandler(rows),
      batchHandler(capture, alternatingRespond),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Anak 1')
    // Select all 23 via the header checkbox (fireEvent: antd hides the input
    // under pointer-events:none and forwards label clicks itself).
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await screen.findByText('23 baris dipilih')

    await openActions(user)
    await clickMenuItem(user, LABEL.send, true)
    await findAlert(/terkirim, \d+ gagal\./)

    // Chunk contract: 10 + 10 + 3, sequential.
    expect(capture.chunkSizes).toEqual([10, 10, 3])
    expect(capture.idemKeys.every((key) => /^[0-9a-f-]{36}$/.test(key))).toBe(true)
    expect(new Set(capture.idemKeys).size).toBe(3)

    // Per-item results: 11 SENT (even ids 2..22), 12 FAILED (odds).
    const done = await findAlert('11 terkirim, 12 gagal.')
    expect(done).toBeInTheDocument()
    // Heavy action → one result card, not a transient toast.
    await expectNotification('Pengiriman batch selesai', '11 terkirim, 12 gagal.')
    // The result table shows the translated failure code + copy fallback.
    screen.getAllByText('WhatsApp gagal mengirim. Coba lagi atau salin URL manual.')
    const fallback = screen.getAllByRole('button', { name: 'Salin URL rapor' })[0]
    const clipboard = stubClipboard()
    await user.click(fallback)
    await screen.findByText('Tersalin')
    expect(clipboard.writes[0]).toMatch(/\/view\/report\?token=t/)
  })

  it('a whole-chunk envelope failure keeps its key for a later re-selection + Send', async () => {
    const capture = newCapture()
    const rows = manyRows(12)
    server.use(
      ...matrixHandler(rows),
      batchHandler(capture, (chunk, call) =>
        // Only the FIRST run's second chunk is refused; the same-key retry succeeds.
        call === 2
          ? HttpResponse.json({ error: { code: 'RATE_LIMITED', message: 'slow' } })
          : ok({
              items: chunk.map((item) => ({
                child_id: item.child_id,
                session_topic_id: item.session_topic_id,
                status: 'SENT',
              })),
            }),
      ),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Anak 1')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await screen.findByText('12 baris dipilih')
    await openActions(user)
    await clickMenuItem(user, LABEL.send, true)

    // Second chunk refused: its items FAILED, chunk alert shown, loop stops.
    await screen.findAllByText('Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.')
    await findAlert('10 terkirim, 2 gagal.')
    expect(capture.chunkSizes).toEqual([10, 2])

    // The failed set got NO per-item response → its key stays pending in
    // sessionStorage (06§3 crash survival) under the original chunk key.
    const pending = JSON.parse(sessionStorage.getItem('kv-batch-idem:1') ?? '[]') as Array<
      [string, string]
    >
    expect(pending).toHaveLength(1)
    expect(pending[0][1]).toBe(capture.idemKeys[1])

    // Re-open the menu and send the same selection again: the settled chunk
    // mints a fresh key, the never-settled chunk replays under the SAME key.
    await waitFor(() => expect(actionsTrigger()).toBeEnabled())
    await openActions(user)
    await clickMenuItem(user, LABEL.send, true)
    await findAlert('12 terkirim, 0 gagal.')
    expect(capture.chunkSizes).toEqual([10, 2, 10, 2])
    expect(capture.idemKeys[3]).toBe(capture.idemKeys[1])
    // Settled → the pending map is empty again.
    expect(JSON.parse(sessionStorage.getItem('kv-batch-idem:1') ?? '[]')).toHaveLength(0)
  })

  it('renders the matrix cell variants: incomplete, no-narrative, photo-less', async () => {
    // Cell renderers: readiness tag both ways, narrative yes/no, candidate
    // photo null → em dash (and false → no).
    const rows = [
      reportsRow(2, 'Aisyah Putri', 3, { complete: false, narrative: false, candidate_photo: null }),
      reportsRow(3, 'Budi Santoso', 3, { complete: true, narrative: true, candidate_photo: false }),
    ]
    server.use(...matrixHandler(rows))
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    const aisyah = screen.getByText('Aisyah Putri').closest('tr') as HTMLElement
    expect(within(aisyah).getAllByText('Belum')).toHaveLength(2) // not ready + no narrative
    const budi = screen.getByText('Budi Santoso').closest('tr') as HTMLElement
    within(budi).getByText('Penilaian lengkap')
    within(budi).getByText('Ya')
    // candidate_photo null → em dash (the row's link cell also has none).
    expect(within(aisyah).getAllByText('—').length).toBeGreaterThanOrEqual(1)
  })

  it('sends two selected rows in one chunk and keeps the success banner', async () => {
    const capture = newCapture()
    const rows = [reportsRow(2, 'Aisyah Putri'), reportsRow(3, 'Budi Santoso')]
    server.use(
      ...matrixHandler(rows),
      batchHandler(capture, (chunk) =>
        ok({
          items: chunk.map((item) => ({
            child_id: item.child_id,
            session_topic_id: item.session_topic_id,
            status: 'SENT' as const,
          })),
        }),
      ),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await screen.findByText('2 baris dipilih')
    await openActions(user)
    await clickMenuItem(user, LABEL.send, true)

    expect(capture.chunkSizes).toEqual([2])
    expect(capture.bodies[0]).toEqual(
      expect.arrayContaining([
        { child_id: 2, session_topic_id: 3 },
        { child_id: 3, session_topic_id: 3 },
      ]),
    )
    // failedCount === 0 → the green success banner (not the warning one).
    const done = await findAlert('2 terkirim, 0 gagal.')
    expect(done.closest('.ant-alert')?.className).toContain('ant-alert-success')
    expect(screen.queryByText(/gagal mengirim/)).toBeNull()
  })

  it('a FAILED item without a code falls back to WA_FAILED', async () => {
    const capture = newCapture()
    const rows = [reportsRow(2, 'Aisyah Putri')]
    server.use(
      ...matrixHandler(rows),
      batchHandler(capture, (chunk) =>
        ok({
          items: chunk.map((item) => ({
            child_id: item.child_id,
            session_topic_id: item.session_topic_id,
            status: 'FAILED' as const,
            // no `code` → the renderer must default to WA_FAILED
          })),
        }),
      ),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await screen.findByText('1 baris dipilih')
    await openActions(user)
    await clickMenuItem(user, LABEL.send, true)

    await screen.findByText('WhatsApp gagal mengirim. Coba lagi atau salin URL manual.')
  })

  it('a denied clipboard copy toasts INTERNAL', async () => {
    const rows = [reportsRow(2, 'Aisyah Putri', 3, { report_url: '/view/report?token=rt' })]
    server.use(
      ...matrixHandler(rows),
      batchHandler(newCapture(), (chunk) =>
        ok({
          items: chunk.map((item) => ({
            child_id: item.child_id,
            session_topic_id: item.session_topic_id,
            status: 'FAILED' as const,
            code: 'WA_FAILED',
          })),
        }),
      ),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await openActions(user)
    await clickMenuItem(user, LABEL.send, true)
    await screen.findByText('WhatsApp gagal mengirim. Coba lagi atau salin URL manual.')

    stubClipboard([false]) // navigator.clipboard.writeText rejects
    await user.click(screen.getByRole('button', { name: 'Salin URL rapor' }))
    await screen.findByText('Terjadi kesalahan tak terduga. Coba lagi.')
  })

  it('a FAILED row offers the gallery fallback copy beside the report one', async () => {
    // One failure row carries BOTH urls → both fallback buttons render and
    // the G button copies the gallery link (the report one is covered above).
    const rows = [reportsRow(2, 'Aisyah Putri', 3, { report_url: '/view/report?token=rt', gallery_url: '/view/gallery?token=gt' })]
    server.use(
      ...matrixHandler(rows),
      batchHandler(newCapture(), (chunk) =>
        ok({
          items: chunk.map((item) => ({
            child_id: item.child_id,
            session_topic_id: item.session_topic_id,
            status: 'FAILED' as const,
            code: 'WA_FAILED',
          })),
        }),
      ),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await screen.findByText('1 baris dipilih')
    await openActions(user)
    await clickMenuItem(user, LABEL.send, true)

    await screen.findByText('WhatsApp gagal mengirim. Coba lagi atau salin URL manual.')
    const clipboard = stubClipboard()
    await user.click(screen.getByRole('button', { name: 'Salin URL galeri' }))
    await screen.findByText('Tersalin')
    expect(clipboard.writes[0]).toBe('/view/gallery?token=gt')
  })

  it('AI → Generate Narrative posts every selected row and renders GENERATED results', async () => {
    const bodies: BatchItem[][] = []
    const rows = [reportsRow(2, 'Aisyah Putri'), reportsRow(3, 'Budi Santoso')]
    server.use(
      ...matrixHandler(rows),
      http.post('/api/sessions/1/batch-narrative', async ({ request }) => {
        const body = (await request.json()) as { items: BatchItem[] }
        bodies.push(body.items)
        return ok({
          items: body.items.map((item) => ({ ...item, status: 'GENERATED', model: 'gemini' })),
        })
      }),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await screen.findByText('2 baris dipilih')
    await openActions(user)
    await openSubmenu(user, LABEL.ai, LABEL.narrative)
    await clickMenuItem(user, LABEL.narrative)

    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toHaveLength(2)
    expect(bodies[0]).toEqual(
      expect.arrayContaining([
        { child_id: 2, session_topic_id: 3 },
        { child_id: 3, session_topic_id: 3 },
      ]),
    )
    expect(await screen.findAllByText('Narasi dibuat')).toHaveLength(2)
    await expectNotification('AI', 'AI selesai: 2 berhasil, 0 gagal.')
  })

  it('AI → Select Mission posts every selected row and renders SUGGESTED results', async () => {
    const bodies: BatchItem[][] = []
    const rows = [reportsRow(2, 'Aisyah Putri'), reportsRow(3, 'Budi Santoso')]
    server.use(
      ...matrixHandler(rows),
      http.post('/api/sessions/1/batch-missions/suggest', async ({ request }) => {
        const body = (await request.json()) as { items: BatchItem[] }
        bodies.push(body.items)
        return ok({
          items: body.items.map((item) => ({
            ...item,
            status: 'SUGGESTED',
            missions: [{ mission_id: 11, name: 'Bat motif', probability: 0.9 }],
          })),
        })
      }),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await screen.findByText('2 baris dipilih')
    await openActions(user)
    await openSubmenu(user, LABEL.ai, LABEL.mission)
    await clickMenuItem(user, LABEL.mission)

    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual(
      expect.arrayContaining([
        { child_id: 2, session_topic_id: 3 },
        { child_id: 3, session_topic_id: 3 },
      ]),
    )
    expect(await screen.findAllByText('Misi direkomendasikan')).toHaveLength(2)
    await expectNotification('AI', 'AI selesai: 2 berhasil, 0 gagal.')
  })

  it('revoke sub-options are enabled only when EVERY selected row has that link kind', async () => {
    const rows = [
      reportsRow(2, 'Aisyah Putri', 3, { report_url: '/view/report?token=r2' }),
      reportsRow(3, 'Budi Santoso', 3, { gallery_url: '/view/gallery?token=g3' }),
    ]
    server.use(...matrixHandler(rows))
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Aisyah Putri')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await screen.findByText('2 baris dipilih')
    await openActions(user)
    await openSubmenu(user, LABEL.revoke, LABEL.revokeGallery)

    // Neither kind is universal across the two selected rows.
    expectDisabled(LABEL.revokeReport, LABEL.noReport)
    expectDisabled(LABEL.revokeGallery, LABEL.noGallery)
  })

  it('revokes report links in parallel for all selected rows and marks them REVOKED', async () => {
    const tokens: string[] = []
    const rows = Array.from({ length: 5 }, (_unused, index) =>
      reportsRow(index + 2, `Anak ${index + 2}`, 3, {
        report_url: `/view/report?token=r${index + 1}`,
      }),
    )
    server.use(
      ...matrixHandler(rows),
      http.post('/api/public-links/:token/revoke', async ({ params }) => {
        tokens.push(String(params.token))
        return ok({})
      }),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Anak 2')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    await screen.findByText('5 baris dipilih')
    await openActions(user)
    await openSubmenu(user, LABEL.revoke, LABEL.revokeReport)

    expectEnabled(LABEL.revokeReport)
    expectDisabled(LABEL.revokeGallery, LABEL.noGallery)
    await clickMenuItem(user, LABEL.revokeReport)

    await waitFor(() => expect(tokens).toHaveLength(5))
    expect(tokens).toEqual(expect.arrayContaining(['r1', 'r2', 'r3', 'r4', 'r5']))
    expect(await screen.findAllByText('Tautan dicabut')).toHaveLength(5)
    await expectNotification('Cabut Tautan', 'Tautan dicabut: 5 berhasil, 0 gagal.')
  })

  it('renders the matrix error translated with a retry', async () => {
    let calls = 0
    server.use(
      http.get('/api/sessions/1', () => ok(detailFixture())),
      http.get('/api/sessions/1/reports', () => {
        calls += 1
        if (calls === 1) {
          return HttpResponse.json({ error: { code: 'DB_UNAVAILABLE', message: 'down' } })
        }
        return ok([reportsRow(2, 'Aisyah Putri')])
      }),
    )
    const user = userEvent.setup()
    renderApp(<BatchSendPanel sid="1" />)

    await screen.findByText('Layanan sedang sibuk. Coba lagi.')
    await user.click(screen.getByRole('button', { name: 'Coba lagi' }))
    await screen.findByText('Aisyah Putri')
    expect(calls).toBe(2)
  })
})
