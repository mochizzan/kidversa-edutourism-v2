/**
 * ReportView (spec F-12 / F-12.1): renders the canonical ReportData inside
 * the `#report-a4` A4 root — sections, em-dash placeholders, incomplete
 * banner, hidden null badges, and the report.css A4 contract (no visual
 * testing, class hooks + stylesheet assertions only). Report content stays
 * Indonesian regardless of UI language.
 */
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '../lib/i18n'
import { reportData } from '../test/handlers'
import ReportView from './ReportView'

// App tsconfig has no Node globals; load the stylesheet reader dynamically
// (same pattern as ReportPreview.test.tsx) to guard the header grid contract.
// @ts-expect-error -- node:fs is a runtime builtin, absent from the app types
const { readFileSync } = await import('node:fs')
function loadCss(): string {
  for (const candidate of ['src/report/report.css', 'frontend/src/report/report.css']) {
    try {
      return (readFileSync as (path: string, encoding: string) => string)(candidate, 'utf8')
    } catch {
      // try the next working-directory layout
    }
  }
  throw new Error('report.css not found')
}
const reportCss = loadCss()

describe('report view sections', () => {
  it('renders every contract section from the ReportData fixture', () => {
    const { container } = render(<ReportView data={reportData()} />)

    const root = container.querySelector('#report-a4')
    expect(root).not.toBeNull()
    expect(root?.classList.contains('report-a4')).toBe(true)

    expect(screen.getByText('Kidversa EduTourism')).toBeInTheDocument()
    expect(screen.getByText('Rapor Kegiatan')).toBeInTheDocument()
    expect(screen.getByText('Kelas Batik')).toBeInTheDocument()
    expect(screen.getByText('Batik Nusantara')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Profil Anak' })).toBeInTheDocument()
    // The child's school appears in the header meta AND in the data card.
    expect(screen.getAllByText('SD Cendekia')).toHaveLength(2)
    expect(
      screen.getByText(
        'Aisyah aktif menjelajah motif batik dan sangan antusias berbagi temuan.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Kumpulkan 5 motif')).toBeInTheDocument()
    expect(screen.getByText('Mengamati motif')).toBeInTheDocument()
    expect(screen.getByText('Mandiri')).toBeInTheDocument() // level 3
    expect(screen.getByText('Sangat percaya diri')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Badge' })).toBeInTheDocument()
    expect(screen.getByAltText('Badge Badge Batik')).toBeInTheDocument()
    expect(screen.getByAltText('Foto utama Aisyah Putri')).toBeInTheDocument()
    expect(screen.getByText('Dewi Lestari')).toBeInTheDocument()
    expect(screen.getByText('Fasilitator')).toBeInTheDocument()
    expect(screen.getByText('Kelompok Merah')).toBeInTheDocument()
    // No incomplete banner on a complete report.
    expect(screen.queryByText(/Rapor belum lengkap/)).toBeNull()
  })

  it('shows a designed empty state for a null narrative (report works without AI)', () => {
    const { container } = render(
      <ReportView data={reportData({ narrative: { text: null, generated_at: null } })} />,
    )
    expect(container.querySelector('.ra-narrative')).toBeNull()
    expect(screen.getByText('Belum ada narasi')).toBeInTheDocument()
    expect(screen.getByText('Cerita kegiatan akan muncul setelah disusun.')).toBeInTheDocument()
  })

  it('shows the incomplete banner with the missing activity names', () => {
    render(
      <ReportView
        data={reportData({
          complete: false,
          missing: [
            { said: 1, name: 'Mengamati motif' },
            { said: 2, name: 'Menggambar motif' },
          ],
        })}
      />,
    )
    expect(
      screen.getByText('Rapor belum lengkap — 2 kegiatan belum dinilai: Mengamati motif, Menggambar motif'),
    ).toBeInTheDocument()
  })

  it('hides badge/candidate/group sections when they are null', () => {
    const { rerender } = render(
      <ReportView
        data={reportData({ badges: { topic: null, program: null }, candidate_photo: null, group: null })}
      />,
    )
    expect(screen.queryByRole('heading', { name: 'Badge' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Foto Utama' })).toBeNull()
    expect(screen.queryByText('Kelompok Merah')).toBeNull()

    rerender(<ReportView data={reportData()} />)
    expect(screen.getByRole('heading', { name: 'Badge' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Foto Utama' })).toBeInTheDocument()
    expect(screen.getByText('Kelompok Merah')).toBeInTheDocument()
  })

  it('renders level 0 as Belum, out-of-range levels as an em dash, and mission names without a description tail', () => {
    const { container } = render(
      <ReportView
        data={reportData({
          outcomes: [
            { said: 10, activity_name: 'Mengamati motif', indicator: 'X', level: 0, note: '' },
            { said: 11, activity_name: 'Menggambar motif', indicator: 'Y', level: 5, note: '' },
          ],
          missions: [{ mission_id: 1, name: 'Kumpulkan 5 motif' }],
        })}
      />,
    )
    const cells = container.querySelectorAll('tbody .ra-table__level')
    expect(cells).toHaveLength(2)
    // 0 is a stored, valid level — it renders the Belum chip, never a blank.
    expect(cells[0].querySelector('.ra-level')).toHaveAttribute('data-level', '0')
    expect(cells[0]).toHaveTextContent('Belum')
    // Out of range (5) falls back to the em dash only for that cell.
    expect(cells[1].querySelector('.ra-level')).toBeNull()
    expect(cells[1]).toHaveTextContent('—')
    // The mission line carries exactly the name; the report has no body slot.
    expect(screen.getByText('Kumpulkan 5 motif').closest('li')).toHaveTextContent(
      /^Kumpulkan 5 motif$/,
    )
  })

  it('renders every level chip with its label and data-level value', () => {
    const labels = ['Belum', 'Mulai', 'Bisa', 'Mandiri']
    const { container } = render(
      <ReportView
        data={reportData({
          outcomes: [0, 1, 2, 3].map((level, index) => ({
            said: index + 1,
            activity_name: `Kegiatan ${index + 1}`,
            indicator: '',
            level,
            note: '',
          })),
        })}
      />,
    )
    const chips = container.querySelectorAll('.ra-level')
    expect(chips).toHaveLength(4)
    chips.forEach((chip, index) => {
      expect(chip).toHaveAttribute('data-level', String(index))
      expect(chip.querySelector('.ra-level__text')).toHaveTextContent(labels[index])
      expect(chip.querySelector('.ra-level__swatch')).not.toBeNull()
    })
    expect(container.querySelectorAll('.ra-level__swatch[aria-hidden="true"]')).toHaveLength(4)
  })

  it('only renders a chip for integer levels within 0–3', () => {
    const { container } = render(
      <ReportView
        data={reportData({
          outcomes: [-1, 3.5, 5].map((level, index) => ({
            said: index + 1,
            activity_name: `Kegiatan ${index + 1}`,
            indicator: '',
            level,
            note: '',
          })),
        })}
      />,
    )
    expect(container.querySelectorAll('.ra-level')).toHaveLength(0)
    const cells = container.querySelectorAll('tbody .ra-table__level')
    expect(Array.from(cells).map((cell) => cell.textContent)).toEqual(['—', '—', '—'])
  })

  it('labels the assessment column and empty hint with tingkat, not nilai', () => {
    const { container } = render(
      <ReportView data={reportData({ outcomes: [], missions: [] })} />,
    )
    expect(screen.getByRole('columnheader', { name: 'Tingkat' })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Nilai' })).toBeNull()
    expect(container.querySelector('.ra-table caption')).toHaveTextContent(
      'Nama kegiatan dan tingkat pencapaian',
    )
    expect(screen.getByText('Tingkat kegiatan tampil setelah dinilai fasilitator.')).toBeInTheDocument()
  })

  it('the incomplete banner without missing rows ends with a bare period', () => {
    render(<ReportView data={reportData({ complete: false, missing: [] })} />)
    expect(
      screen.getByText('Rapor belum lengkap — 0 kegiatan belum dinilai.'),
    ).toBeInTheDocument()
  })

  it('an empty mission list renders a designed empty state', () => {
    const { container } = render(<ReportView data={reportData({ missions: [] })} />)
    // The <ol> is replaced by an illustrated empty state — never an empty list.
    expect(container.querySelector('.ra-missions')).toBeNull()
    expect(screen.getByText('Belum ada misi')).toBeInTheDocument()
    expect(screen.getByText('Misi kegiatan akan tampil di sini.')).toBeInTheDocument()
  })

  it('badge plates show only the artwork, never a name', () => {
    const { container } = render(
      <ReportView
        data={reportData({
          badges: {
            topic: { name: 'Badge Batik', image_url: '/uploads/badges/batik.png' },
            // badge present but no picture yet → the image guard skips it
            program: { name: 'Program Nusantara', image_url: '' },
          },
        })}
      />,
    )
    expect(container.querySelectorAll('.ra-badge')).toHaveLength(2)
    // Only the topic badge contributes an <img>; the picture-less one still
    // keeps its medallion, and no badge name is rendered anywhere.
    expect(container.querySelectorAll('.ra-badge img')).toHaveLength(1)
    expect(screen.getByAltText('Badge Badge Batik')).toBeInTheDocument()
    expect(screen.queryByAltText('Badge Program Nusantara')).toBeNull()
    expect(screen.queryByText('Badge Batik')).toBeNull()
    expect(screen.queryByText('Program Nusantara')).toBeNull()
  })

  it('scales tall content but keeps every UI warning out of the export node', () => {
    // jsdom heights are 0; force the sheet/content measures the layout effect
    // reads so the fixed-A4 fit computation takes the overflow branch.
    const sheet = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
    const content = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 400 })
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 1600 })
    const onOverflowChange = vi.fn()
    try {
      const { container } = render(
        <ReportView data={reportData()} onOverflowChange={onOverflowChange} />,
      )
      // The sheet content carries the scale transform (400/1123 ≈ 0.36).
      const contentDiv = container.querySelector('.report-a4__content') as HTMLElement
      expect(contentDiv.style.transform).toMatch(/^scale\(0\./)
      // #report-a4 is the exact node export.ts captures: it must contain the
      // report only — never a warning pill, badge or any other UI chrome.
      expect(container.querySelector('#report-a4')?.textContent).not.toContain('melebihi')
      expect(container.querySelector('.report-a4__overflow')).toBeNull()
      expect(screen.queryByText(/Konten melebihi satu halaman/)).toBeNull()
      // The condition is reported upward so the preview can show it OUTSIDE.
      expect(onOverflowChange).toHaveBeenCalledWith(true)
    } finally {
      if (sheet) Object.defineProperty(HTMLElement.prototype, 'clientHeight', sheet)
      if (content) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', content)
    }
  })
})

describe('report branding and credits', () => {
  it('draws no yellow footer dot and no sparkle beside the title', () => {
    const { container } = render(<ReportView data={reportData()} />)
    expect(container.querySelector('.ra-sign__dot')).toBeNull()
    expect(container.querySelector('.ra-title-row')).toBeNull()
    expect(container.querySelector('.ra-title__spark')).toBeNull()
    expect(container.querySelector('.ra-title')?.querySelector('svg')).toBeNull()
  })

  it('pins the header slots so a missing logo cannot shift the title into column 1', () => {
    expect(reportCss).toMatch(/\.ra-school-seal\s*\{[^}]*grid-column:\s*1/)
    expect(reportCss).toMatch(/\.ra-head__main\s*\{[^}]*grid-column:\s*2/)
    expect(reportCss).toMatch(/\.ra-brand\s*\{[^}]*grid-column:\s*3/)
  })

  it('draws nothing in the top-left slot when the session has no logo', () => {
    const { container } = render(<ReportView data={reportData()} />)
    expect(container.querySelector('.ra-head')).not.toBeNull()
    expect(container.querySelector('.ra-school-seal')).toBeNull()
    // The Kidversa brand seal on the right is unchanged.
    expect(container.querySelector('.ra-brand img')).toHaveAttribute('src', '/logo.png')
  })

  it('renders the uploaded per-session logo in the top-left slot', () => {
    const base = reportData()
    const { container } = render(
      <ReportView
        data={reportData({
          session: { ...base.session, logo_url: '/uploads/1/session-logos/logo.png' },
        })}
      />,
    )
    expect(container.querySelector('.ra-head .ra-school-seal img')).toHaveAttribute(
      'src',
      '/uploads/1/session-logos/logo.png',
    )
    expect(screen.getByAltText('Logo sesi')).toBeInTheDocument()
  })

  it('shows one school field with the school registered for the child', () => {
    const base = reportData()
    const { container } = render(
      <ReportView
        data={reportData({ session: { ...base.session, school_name: 'Sekolah Tuan Rumah' } })}
      />,
    )
    const profile = container.querySelector('.ra-profile-card') as HTMLElement
    const rows = Array.from(profile.querySelectorAll('.ra-profile__row'))
    expect(rows.map((row) => row.querySelector('dt')?.textContent)).toEqual([
      'Nama',
      'Kelompok',
      'Usia',
      'Sekolah',
    ])
    // The child's registered school is shown; the host school is not a field.
    expect(rows[3].querySelector('dd')).toHaveTextContent('SD Cendekia')
    expect(profile).not.toHaveTextContent('Sekolah Tuan Rumah')
  })

  it('credits Kidversa and the active tenant, never the child\'s school', () => {
    const base = reportData()
    const { container } = render(
      <ReportView
        data={reportData({ session: { ...base.session, school_name: 'Sekolah Tuan Rumah' } })}
      />,
    )
    const credits = container.querySelector('.ra-sign__copyright') as HTMLElement
    expect(Array.from(credits.querySelectorAll('span')).map((node) => node.textContent)).toEqual([
      '© 2026 Kidversa',
      '© 2026 Sekolah Tuan Rumah',
    ])
    expect(credits).not.toHaveTextContent('SD Cendekia')
  })

  it('uses the session year and dedupes a tenant named Kidversa', () => {
    const base = reportData()
    const { container } = render(
      <ReportView data={reportData({ session: { ...base.session, date: '2025-03-14' } })} />,
    )
    const credits = container.querySelector('.ra-sign__copyright') as HTMLElement
    expect(Array.from(credits.querySelectorAll('span')).map((node) => node.textContent)).toEqual([
      '© 2025 Kidversa',
    ])
  })
})

describe('report level chip CSS contract', () => {
  it('uses highlighter level chips instead of the old star rating', () => {
    expect(reportCss).not.toMatch(/\.ra-star\b/)
    expect(reportCss).not.toMatch(/\.ra-table__star\b/)
    expect(reportCss).toMatch(/\.ra-table \.ra-table__level\s*\{[^}]*width:\s*24mm/)
    expect(reportCss).toMatch(/\.ra-level\s*\{[^}]*print-color-adjust:\s*exact/)
    expect(reportCss).toMatch(/\.ra-level\s*\{[^}]*-webkit-print-color-adjust:\s*exact/)
    expect(reportCss).toMatch(/\.ra-level__swatch\s*\{[^}]*transform:\s*rotate\(/)
    expect(reportCss).toMatch(/\.ra-level\s*\{[^}]*font-size:\s*8px/)

    for (const level of [0, 1, 2, 3]) {
      expect(reportCss).toMatch(new RegExp(`--ra-level-${level}-bg:\\s*#[0-9A-Fa-f]{6};`))
      expect(reportCss).toMatch(new RegExp(`--ra-level-${level}-ink:\\s*#[0-9A-Fa-f]{6};`))
      expect(reportCss).toMatch(new RegExp(`--ra-level-${level}-accent:\\s*#[0-9A-Fa-f]{6};`))
      expect(reportCss).toMatch(new RegExp(`\\.ra-level\\[data-level='${level}'\\]\\s*\\{`))
      expect(reportCss).toMatch(
        new RegExp(
          `linear-gradient\\(transparent 45%,\\s*var\\(--ra-level-${level}-bg\\) 45%\\)`,
        ),
      )
    }
  })
})

describe('report A4 layout contract', () => {
  it('uses the fixed-A4 class hooks on the rendered root (css:false: no stylesheet read)', () => {
    // report.css anchors #report-a4 to 210×297mm with 10mm margins; the test
    // surface asserts the structural hooks the stylesheet and export depend on.
    const { container } = render(<ReportView data={reportData()} />)
    const root = container.querySelector('#report-a4')
    expect(root?.classList.contains('report-a4')).toBe(true)
    expect(container.querySelector('.report-a4__sheet')).not.toBeNull()
    expect(container.querySelector('.report-a4__content')).not.toBeNull()
    // jsdom reports zero heights → no scale-down → no overflow notice.
    expect(screen.queryByText(/Konten melebihi satu halaman/)).toBeNull()
  })
})

describe('report image gate', () => {
  it('an image error swaps the placeholder to a retry that cache-busts the URL', async () => {
    const { container } = render(<ReportView data={reportData()} />)
    // The wireframe puts the portrait above the badge plate, so target the
    // badge image explicitly rather than the first `.ra-img img` on the page.
    const img = container.querySelector('.ra-badge img') as HTMLImageElement

    fireEvent.error(img)

    const retry = await screen.findByRole('button', { name: 'Coba lagi' })
    await userEvent.setup().click(retry)

    // The retry re-requests the same URL with a cache-buster (no query yet).
    await waitFor(() =>
      expect(container.querySelector('.ra-badge img')).toHaveAttribute(
        'src',
        '/uploads/badges/batik.png?r=1',
      ),
    )
  })

  it('a retry on a URL that already carries a query appends with &r=', async () => {
    const { container } = render(
      <ReportView
        data={reportData({
          badges: { topic: { name: 'Badge Batik', image_url: '/uploads/badges/batik.png?v=9' }, program: null },
        })}
      />,
    )
    const img = container.querySelector('.ra-badge img') as HTMLImageElement

    fireEvent.error(img)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Coba lagi' }))

    await waitFor(() =>
      expect(container.querySelector('.ra-badge img')).toHaveAttribute(
        'src',
        '/uploads/badges/batik.png?v=9&r=1',
      ),
    )
  })

  it('the 10s load gate flips a silent image to the retry affordance', () => {
    vi.useFakeTimers()
    const { container } = render(<ReportView data={reportData()} />)
    // No load/error ever fires (slow bytes) — the timeout still flips BOTH
    // gated images (badge + candidate photo) to their retry affordance.
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(screen.getAllByRole('button', { name: 'Coba lagi' })).toHaveLength(2)
    // The candidate photo keeps its box (placeholder → retry, not gone).
    expect(container.querySelector('.ra-img img')).not.toBeNull()
  })

  it('a loaded image clears the placeholder', async () => {
    const { container } = render(<ReportView data={reportData()} />)
    // Two gated images render (badge + candidate photo) — load them both.
    for (const img of container.querySelectorAll<HTMLImageElement>('.ra-img img')) {
      fireEvent.load(img)
    }

    await waitFor(() =>
      expect(container.querySelectorAll('.ra-img.is-ready')).toHaveLength(2),
    )
    expect(screen.queryByText('Memuat…')).toBeNull()
  })
})

describe('report language', () => {
  it('stays Indonesian while the UI language is EN (spec F-14)', async () => {
    await i18n.changeLanguage('en')
    render(<ReportView data={reportData()} />)
    expect(screen.getByText('Rapor Kegiatan')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Profil Anak' })).toBeInTheDocument()
    await i18n.changeLanguage('id')
  })
})
