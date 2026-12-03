/**
 * Mission picker (F-12 / FL-13): the picks list + empty state, the lazy
 * picker modal loading the topic bank, the ≤4 client pre-block (5th
 * checkbox disabled), the replace-set PUT contract, the MISSION_LIMIT
 * server refusal inline, and picked missions missing from the bank staying
 * selectable.
 */
import { describe, expect, it } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import MissionPanel from './MissionPanel'
import { emitSignal } from '../../lib/stream'
import { renderApp } from '../../test/render'
import { server } from '../../test/setup'
import { fail, ok, paged } from '../../test/handlers'

const P = '/api/sessions/1/topics/3/children/2'

const BANK = [
  { id: 1, name: 'Misi Satu' },
  { id: 2, name: 'Misi Dua' },
  { id: 3, name: 'Misi Tiga' },
  { id: 4, name: 'Misi Empat' },
  { id: 5, name: 'Misi Lima' },
]

function bankHandler(rows = BANK) {
  return http.get('/api/missions', ({ request }) => {
    const url = new URL(request.url)
    expect(url.searchParams.get('topic_id')).toBe('9')
    return paged(rows, { page: 1, per_page: 1000, total: rows.length })
  })
}

/** Frozen `POST P/missions/suggest` success envelope (backend auto-saves). */
const SUGGEST_RESULT = {
  missions: [
    { mission_id: 51, name: 'Misi AI Satu', probability: 85 },
    { mission_id: 52, name: 'Misi AI Dua', probability: 60 },
  ],
  model: 'gemini-3.5-flash',
  generated_at: '2026-11-29T10:00:00Z',
}

function suggestHandler(
  result: unknown = SUGGEST_RESULT,
  seen?: { path?: string; body?: unknown },
) {
  return http.post(`${P}/missions/suggest`, async ({ request }) => {
    if (seen) {
      seen.path = new URL(request.url).pathname
      seen.body = await request.json()
    }
    return ok(result)
  })
}

describe('mission panel', () => {
  it('shows the empty state until missions are picked', async () => {
    server.use(http.get(`${P}/missions`, () => ok([])))
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await screen.findByText('Belum ada misi terpilih.')
  })

  it('lists picked missions by name only', async () => {
    server.use(
      http.get(`${P}/missions`, () => ok([{ mission_id: 21, name: 'Misi Alpha' }])),
    )
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await screen.findByText('Misi Alpha')
    expect(screen.queryByText(/Body alpha/)).toBeNull()
  })

  it('summarises the selected count and numbers picks in report order', async () => {
    server.use(
      http.get(`${P}/missions`, () =>
        ok([
          { mission_id: 21, name: 'Misi Alpha' },
          { mission_id: 22, name: 'Misi Beta' },
        ]),
      ),
    )
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    const count = await screen.findByText('2/4')
    expect(count).toHaveAttribute('aria-live', 'polite')
    const list = screen.getByRole('list', { name: 'Misi' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getAllByText(/^\d+$/).map((node) => node.textContent)).toEqual(['1', '2'])
  })

  it('ties the empty state to the edit action for assistive tech', async () => {
    server.use(http.get(`${P}/missions`, () => ok([])))
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await screen.findByText('Belum ada misi terpilih.')
    expect(screen.getByRole('button', { name: 'Ubah pilihan' })).toHaveAttribute(
      'aria-describedby',
      'kv-mission-empty',
    )
  })

  it('saves a ≤4 selection via the replace-set PUT and refetches', async () => {
    let picks = [{ mission_id: 21, name: 'Misi Alpha' }]
    let putBody: unknown = null
    server.use(
      http.get(`${P}/missions`, () => ok(picks)),
      bankHandler(),
      http.put(`${P}/missions`, async ({ request }) => {
        putBody = await request.json()
        picks = [
          { mission_id: 1, name: 'Misi Satu' },
          { mission_id: 2, name: 'Misi Dua' },
        ]
        return ok({})
      }),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await screen.findByText('Misi Alpha')
    await user.click(screen.getByRole('button', { name: 'Ubah pilihan' }))

    const modal = await screen.findByRole('dialog')
    // Pre-picked mission still present (from the picks list append) and
    // counts toward the cap.
    const checkboxes = within(modal).getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(BANK.length + 1)
    expect(within(modal).getByRole('checkbox', { name: /Misi Alpha/ })).toBeChecked()
    expect(within(modal).getByText('1/4')).toBeInTheDocument()

    await user.click(within(modal).getByRole('checkbox', { name: /Misi Satu/ }))
    expect(within(modal).getByText('2/4')).toBeInTheDocument()

    // Pick two more, then the fifth must be client-blocked.
    await user.click(within(modal).getByRole('checkbox', { name: /Misi Dua/ }))
    await user.click(within(modal).getByRole('checkbox', { name: /Misi Tiga/ }))
    expect(within(modal).getByText('4/4')).toBeInTheDocument()
    const fifth = within(modal).getByRole('checkbox', { name: /Misi Empat/ })
    expect(fifth).toBeDisabled()
    // Already-checked boxes stay togglable.
    expect(within(modal).getByRole('checkbox', { name: /Misi Satu/ })).toBeEnabled()

    await user.click(within(modal).getByRole('button', { name: 'Simpan' }))

    await screen.findByText('Misi disimpan.')
    await waitFor(() =>
      expect(putBody).toEqual({ mission_ids: [21, 1, 2, 3] }),
    )
    // Own-200 refetch renders the new picks. Scoped to the card: the closed
    // antd modal keeps its children mounted (hidden) for the diff.
    const card = screen.getByText('Misi').closest('.ant-card') as HTMLElement
    await waitFor(() => {
      expect(within(card).getAllByText(/Misi Satu/)).toHaveLength(1)
    })
    expect(within(card).queryByText(/Misi Alpha/)).toBeNull()
  })

  it('opening the picker before the picks load seeds an empty selection', async () => {
    const gate = Promise.withResolvers<void>()
    let putBody: unknown = null
    server.use(
      http.get(`${P}/missions`, async () => {
        await gate.promise
        return ok([{ mission_id: 1, name: 'Misi Satu' }])
      }),
      bankHandler(),
      http.put(`${P}/missions`, async ({ request }) => {
        putBody = await request.json()
        return ok({})
      }),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    // Picks still in flight (panel shows the spinner) → open the bank anyway.
    await user.click(screen.getByRole('button', { name: 'Ubah pilihan' }))
    const modal = await screen.findByRole('dialog')
    await within(modal).findByText('Misi Satu')
    expect(within(modal).getByRole('checkbox', { name: /Misi Satu/ })).not.toBeChecked()

    await user.click(within(modal).getByRole('checkbox', { name: /Misi Satu/ }))
    await user.click(within(modal).getByRole('button', { name: 'Simpan' }))
    gate.resolve()
    await waitFor(() => expect(putBody).toEqual({ mission_ids: [1] }))
  })

  it('a deselected mission drops out of the replace-set payload', async () => {
    let putBody: unknown = null
    server.use(
      http.get(`${P}/missions`, () =>
        ok([
          { mission_id: 1, name: 'Misi Satu' },
          { mission_id: 2, name: 'Misi Dua' },
        ]),
      ),
      bankHandler(),
      http.put(`${P}/missions`, async ({ request }) => {
        putBody = await request.json()
        return ok({})
      }),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await screen.findByText('Misi Satu')
    await user.click(screen.getByRole('button', { name: 'Ubah pilihan' }))
    const modal = await screen.findByRole('dialog')
    expect(within(modal).getByRole('checkbox', { name: /Misi Satu/ })).toBeChecked()

    // Un-check an already-picked mission → it leaves the set (toggle-off path).
    await user.click(within(modal).getByRole('checkbox', { name: /Misi Satu/ }))
    expect(within(modal).getByRole('checkbox', { name: /Misi Satu/ })).not.toBeChecked()

    await user.click(within(modal).getByRole('button', { name: 'Simpan' }))
    await screen.findByText('Misi disimpan.')
    expect(putBody).toEqual({ mission_ids: [2] })
  })

  it('MISSION_LIMIT from the server renders inline in the modal', async () => {
    server.use(
      http.get(`${P}/missions`, () => ok([])),
      bankHandler(),
      http.put(`${P}/missions`, () =>
        HttpResponse.json({ error: { code: 'MISSION_LIMIT', message: 'too many' } }),
      ),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await screen.findByText('Belum ada misi terpilih.')
    await user.click(screen.getByRole('button', { name: 'Ubah pilihan' }))
    const modal = await screen.findByRole('dialog')
    await within(modal).findByText('Misi Satu')
    await user.click(within(modal).getByRole('checkbox', { name: /Misi Satu/ }))
    await user.click(within(modal).getByRole('button', { name: 'Simpan' }))

    await within(modal).findByText('Maksimal 4 misi per anak per topik.')
  })

  it('a failed picks read renders the translated alert under the list', async () => {
    server.use(
      http.get(`${P}/missions`, () =>
        HttpResponse.json({ error: { code: 'DB_UNAVAILABLE', message: 'down' } }),
      ),
    )
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    // No crash: the alert carries the code while the list shows nothing.
    await screen.findByText('Layanan sedang sibuk. Coba lagi.')
  })

  it('a failed bank read renders the alert inside the modal', async () => {
    server.use(
      http.get(`${P}/missions`, () => ok([])),
      http.get('/api/missions', () =>
        HttpResponse.json({ error: { code: 'DB_UNAVAILABLE', message: 'down' } }),
      ),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await screen.findByText('Belum ada misi terpilih.')
    await user.click(screen.getByRole('button', { name: 'Ubah pilihan' }))

    const modal = await screen.findByRole('dialog')
    await within(modal).findByText('Layanan sedang sibuk. Coba lagi.')
  })

  it('mission-pick.changed refetches the picks list', async () => {
    let picksCalls = 0
    server.use(
      http.get(`${P}/missions`, () => {
        picksCalls += 1
        return ok([])
      }),
    )
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await waitFor(() => expect(picksCalls).toBe(1))
    act(() => emitSignal('mission-pick.changed', { rev: 1 }))
    await waitFor(() => expect(picksCalls).toBeGreaterThan(1))
  })

  it('mission.changed refetches the OPEN bank (selection kept); a closed picker stays lazy', async () => {
    const rowsRef = { rows: [BANK[0]] }
    let bankCalls = 0
    server.use(
      http.get(`${P}/missions`, () => ok([])),
      http.get('/api/missions', ({ request }) => {
        bankCalls += 1
        const url = new URL(request.url)
        expect(url.searchParams.get('topic_id')).toBe('9')
        return paged(rowsRef.rows, { page: 1, per_page: 1000, total: rowsRef.rows.length })
      }),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await screen.findByText('Belum ada misi terpilih.')
    // Picker closed → the bank is lazy: the signal must not fetch it.
    act(() => emitSignal('mission.changed', { rev: 1 }))
    await act(async () => Promise.resolve())
    expect(bankCalls).toBe(0)

    await user.click(screen.getByRole('button', { name: 'Ubah pilihan' }))
    const modal = await screen.findByRole('dialog')
    await within(modal).findByText('Misi Satu')
    expect(bankCalls).toBe(1)
    await user.click(within(modal).getByRole('checkbox', { name: /Misi Satu/ }))

    // A master edit elsewhere → the OPEN picker refetches; the in-progress
    // selection must survive the refresh.
    rowsRef.rows = [BANK[0], BANK[1]]
    act(() => emitSignal('mission.changed', { rev: 2 }))
    await waitFor(() => expect(bankCalls).toBe(2))
    expect(within(modal).getByRole('checkbox', { name: /Misi Dua/ })).toBeInTheDocument()
    expect(within(modal).getByRole('checkbox', { name: /Misi Satu/ })).toBeChecked()

    // Picker closed again → the next signal fetches nothing until reopened.
    await user.click(within(modal).getByRole('button', { name: 'Batal' }))
    act(() => emitSignal('mission.changed', { rev: 3 }))
    await act(async () => Promise.resolve())
    expect(bankCalls).toBe(2)
  })

  it('suggest posts {} to /missions/suggest, shows names + percentages and refetches saved picks', async () => {
    const seen: { path?: string; body?: unknown } = {}
    let picks = [{ mission_id: 1, name: 'Misi Satu' }]
    let picksCalls = 0
    let putCalls = 0
    server.use(
      http.get(`${P}/missions`, () => {
        picksCalls += 1
        return ok(picks)
      }),
      http.post(`${P}/missions/suggest`, async ({ request }) => {
        seen.path = new URL(request.url).pathname
        seen.body = await request.json()
        // The backend has already saved the suggestions before answering.
        picks = [
          { mission_id: 51, name: 'Misi AI Satu' },
          { mission_id: 52, name: 'Misi AI Dua' },
        ]
        return ok(SUGGEST_RESULT)
      }),
      http.put(`${P}/missions`, () => {
        putCalls += 1
        return ok({})
      }),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)

    await screen.findByText('Misi Satu')
    expect(picksCalls).toBe(1)
    await user.click(screen.getByRole('button', { name: 'Pilih dengan AI' }))

    const modal = await screen.findByRole('dialog')
    expect(seen.path).toBe(`${P}/missions/suggest`)
    expect(seen.body).toEqual({})
    expect(within(modal).getByText('Misi AI Satu')).toBeInTheDocument()
    expect(within(modal).getByText('Misi AI Dua')).toBeInTheDocument()
    expect(within(modal).getByText('85%')).toBeInTheDocument()
    expect(within(modal).getByText('60%')).toBeInTheDocument()

    // Own-200 refetch updates the card; no client-side replace-set PUT.
    await waitFor(() => expect(picksCalls).toBe(2))
    const card = screen.getByRole('heading', { name: 'Misi' }).closest('.ant-card') as HTMLElement
    expect(within(card).getByText('Misi AI Satu')).toBeInTheDocument()
    expect(within(card).getByText('Misi AI Dua')).toBeInTheDocument()
    expect(putCalls).toBe(0)
  })

  it('disables the AI action and announces loading while the call is in flight', async () => {
    const gate = Promise.withResolvers<Response>()
    server.use(
      http.get(`${P}/missions`, () => ok([])),
      http.post(`${P}/missions/suggest`, () => gate.promise),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)
    await screen.findByText('Belum ada misi terpilih.')

    const aiButton = screen.getByRole('button', { name: 'Pilih dengan AI' })
    await user.click(aiButton)
    await waitFor(() => expect(aiButton).toBeDisabled())
    expect(screen.getByText('Menyusun rekomendasi…')).toBeInTheDocument()

    gate.resolve(ok(SUGGEST_RESULT))
    await waitFor(() => expect(aiButton).toBeEnabled())
    await screen.findByRole('dialog')
  })

  it('AI_FAILED renders a translated error alert and no results dialog', async () => {
    server.use(
      http.get(`${P}/missions`, () => ok([])),
      http.post(`${P}/missions/suggest`, () => fail('AI_FAILED')),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)
    await screen.findByText('Belum ada misi terpilih.')

    await user.click(screen.getByRole('button', { name: 'Pilih dengan AI' }))
    await screen.findByText('AI gagal membuat narasi. Coba lagi.')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('branches on the error envelope code even when the HTTP status is not 200', async () => {
    server.use(
      http.get(`${P}/missions`, () => ok([])),
      http.post(`${P}/missions/suggest`, () =>
        HttpResponse.json(
          { error: { code: 'SESSION_LOCKED', message: 'locked' } },
          { status: 403 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)
    await screen.findByText('Belum ada misi terpilih.')

    await user.click(screen.getByRole('button', { name: 'Pilih dengan AI' }))
    await screen.findByText('Sesi terkunci untuk perubahan ini.')
  })

  it('an empty AI result shows the empty message instead of a list', async () => {
    server.use(
      http.get(`${P}/missions`, () => ok([])),
      suggestHandler({ missions: [], model: null, generated_at: '2026-11-29T10:00:00Z' }),
    )
    const user = userEvent.setup()
    renderApp(<MissionPanel prefix={P} masterTopicId={9} />)
    await screen.findByText('Belum ada misi terpilih.')

    await user.click(screen.getByRole('button', { name: 'Pilih dengan AI' }))
    const modal = await screen.findByRole('dialog')
    expect(within(modal).getByText('AI tidak merekomendasikan misi.')).toBeInTheDocument()
    expect(within(modal).queryByRole('list')).toBeNull()
  })
})
