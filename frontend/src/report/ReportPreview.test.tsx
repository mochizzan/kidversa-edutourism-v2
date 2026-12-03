/**
 * Shared A4 preview: export-target uniqueness, uniform fit-to-width scaling
 * (including the jsdom zero-width fallback), the ancestor-only transform,
 * controlled/uncontrolled export controls, and the print/touch CSS contract.
 * No visual testing — the fixed card geometry is frozen in report.css.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { reportData } from '../test/handlers'
import ReportPreview from './ReportPreview'

// The app tsconfig only includes vite/client types, so load Node's file reader
// dynamically rather than pulling Node globals into the whole program.
// @ts-expect-error -- node:fs is a runtime builtin, absent from the app's types
const { readFileSync } = await import('node:fs')

function loadCss(): string {
  for (const candidate of ['src/report/report-preview.css', 'frontend/src/report/report-preview.css']) {
    try {
      return (readFileSync as (path: string, encoding: string) => string)(candidate, 'utf8')
    } catch {
      // try the next working-directory layout
    }
  }
  throw new Error('report-preview.css not found')
}
const previewCss = loadCss()

const mocks = vi.hoisted(() => ({ exportReport: vi.fn(async () => undefined) }))
vi.mock('./export', () => ({ exportReport: mocks.exportReport }))

const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')

function setClientWidth(value: number): void {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => value,
  })
}

afterEach(() => {
  if (originalClientWidth) {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth)
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
  }
})

beforeEach(() => {
  mocks.exportReport.mockReset()
  mocks.exportReport.mockResolvedValue(undefined)
})

const META = { childName: 'Aisyah Putri', topicName: 'Batik Nusantara', sessionDate: '2026-10-09' }

describe('report preview geometry', () => {
  it('renders exactly one #report-a4 export target', () => {
    const { container } = render(<ReportPreview data={reportData()} />)
    expect(container.querySelectorAll('#report-a4')).toHaveLength(1)
    expect(container.querySelector('#report-a4')?.classList.contains('report-a4')).toBe(true)
  })

  it('renders the scale-to-fit notice outside the exported A4 node', () => {
    // Force ReportView's internal fit to take the overflow branch (jsdom is 0).
    const sheet = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
    const content = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 400 })
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 1600 })
    try {
      const { container } = render(<ReportPreview data={reportData()} />)
      const notice = screen.getByText(/Konten melebihi satu halaman A4/)
      const report = container.querySelector('#report-a4') as HTMLElement
      const preview = container.querySelector('.rp-preview') as HTMLElement
      expect(preview.contains(notice)).toBe(true)
      // export.ts captures #report-a4 only: the warning must not be inside it.
      expect(report.contains(notice)).toBe(false)
      expect(report.textContent).not.toContain('melebihi')
    } finally {
      if (sheet) Object.defineProperty(HTMLElement.prototype, 'clientHeight', sheet)
      if (content) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', content)
    }
  })

  it('fits a narrow box uniformly and keeps the transform on an ANCESTOR', () => {
    setClientWidth(288)
    const { container } = render(<ReportPreview data={reportData()} />)
    const stage = container.querySelector('.rp-preview__stage') as HTMLElement
    const scaler = container.querySelector('.rp-preview__scaler') as HTMLElement
    const report = container.querySelector('#report-a4') as HTMLElement

    // 210:297 aspect preserved, no minimum scale, stage never exceeds the box.
    expect(parseFloat(stage.style.width)).toBeCloseTo(288, 1)
    expect(parseFloat(stage.style.height)).toBeCloseTo(407.31, 1)
    expect(stage.style.minWidth).toBe('')
    expect(scaler.style.transform).toMatch(/^scale\(0\.36/)
    expect(scaler.style.transformOrigin).toBe('top left')

    // The export node is untouched and is a DESCENDANT of the scaled wrapper.
    expect(report.style.transform).toBe('')
    expect(report.parentElement).toBe(scaler)
  })

  it('never upscales past the fixed A4 width', () => {
    setClientWidth(1200)
    const { container } = render(<ReportPreview data={reportData()} />)
    const stage = container.querySelector('.rp-preview__stage') as HTMLElement
    expect(parseFloat(stage.style.width)).toBeCloseTo(210 * (96 / 25.4), 1)
    expect((container.querySelector('.rp-preview__scaler') as HTMLElement).style.transform).toBe(
      'scale(1)',
    )
  })

  it('has no scale floor — a tiny box still shows the whole sheet', () => {
    setClientWidth(120)
    const { container } = render(<ReportPreview data={reportData()} />)
    const stage = container.querySelector('.rp-preview__stage') as HTMLElement
    expect(parseFloat(stage.style.width)).toBeCloseTo(120, 1)
    expect(parseFloat(stage.style.height)).toBeCloseTo(120 * (297 / 210), 1)
    expect(stage.style.minWidth).toBe('')
  })

  it('falls back to window.innerWidth when jsdom reports clientWidth 0', () => {
    // setup.ts installs a no-op ResizeObserver that never calls back; the only
    // measurement available is the window fallback.
    vi.stubGlobal('innerWidth', 400)
    const { container } = render(<ReportPreview data={reportData()} />)
    const stage = container.querySelector('.rp-preview__stage') as HTMLElement
    // A no-op observer must not leave a zero-size or unscaled 794px sheet.
    expect(parseFloat(stage.style.width)).toBeCloseTo(400, 1)
  })

  it('measures once on mount even with the setup no-op ResizeObserver', () => {
    // setup.ts installs a stub that never calls back; window.innerWidth is the
    // jsdom fallback (1024), so the initial measure must still apply.
    const { container } = render(<ReportPreview data={reportData()} />)
    const stage = container.querySelector('.rp-preview__stage') as HTMLElement
    expect(parseFloat(stage.style.width)).toBeGreaterThan(0)
  })

  it('observes the frame, recomputes on resize and disconnects on unmount', () => {
    class FakeRO {
      static instances: FakeRO[] = []
      cb: ResizeObserverCallback
      targets: Element[] = []
      disconnected = false
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb
        FakeRO.instances.push(this)
      }
      observe(target: Element): void {
        this.targets.push(target)
      }
      unobserve(): void {}
      disconnect(): void {
        this.disconnected = true
      }
    }
    vi.stubGlobal('ResizeObserver', FakeRO)
    setClientWidth(288)

    const { container, unmount } = render(<ReportPreview data={reportData()} />)
    // ReportView installs its own observer first (child effects run first);
    // find the one this wrapper attached to its frame.
    const observer = FakeRO.instances.find((entry) =>
      entry.targets.some((target) => target.classList.contains('rp-preview__frame')),
    )!
    expect(observer.targets).toHaveLength(1)
    expect(observer.targets[0].classList.contains('rp-preview__frame')).toBe(true)

    const stage = container.querySelector('.rp-preview__stage') as HTMLElement
    expect(parseFloat(stage.style.width)).toBeCloseTo(288, 1)
    setClientWidth(600)
    act(() => observer.cb([], observer as unknown as ResizeObserver))
    expect(parseFloat(stage.style.width)).toBeCloseTo(600, 1)

    unmount()
    expect(observer.disconnected).toBe(true)
  })
})

describe('report preview export controls', () => {
  it('calls exportReport with the supplied metadata and labels', async () => {
    const user = userEvent.setup()
    render(
      <ReportPreview
        data={reportData()}
        exportMeta={META}
        labels={{ png: 'Unduh PNG!', pdf: 'Unduh PDF!' }}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Unduh PNG!' }))
    await waitFor(() => expect(mocks.exportReport).toHaveBeenCalledWith('png', META))
    await user.click(screen.getByRole('button', { name: 'Unduh PDF!' }))
    await waitFor(() => expect(mocks.exportReport).toHaveBeenCalledWith('pdf', META))
  })

  it('a controlled busy state disables both buttons and loads only the active one', () => {
    render(
      <ReportPreview
        data={reportData()}
        exporting="pdf"
        labels={{ png: 'Unduh PNG', pdf: 'Unduh PDF' }}
      />,
    )
    const png = screen.getByRole('button', { name: 'Unduh PNG' })
    const pdf = screen.getByRole('button', { name: 'Unduh PDF' })
    expect(png).toBeDisabled()
    expect(pdf).toBeDisabled()
    expect(pdf.className).toContain('ant-btn-loading')
    expect(png.className).not.toContain('ant-btn-loading')
    expect(mocks.exportReport).not.toHaveBeenCalled()
  })

  it('forwards a rejection to onExportError exactly once', async () => {
    const failure = new Error('canvas exploded')
    mocks.exportReport.mockRejectedValueOnce(failure)
    const onExportError = vi.fn()
    const user = userEvent.setup()
    render(
      <ReportPreview
        data={reportData()}
        exportMeta={META}
        labels={{ png: 'Unduh PNG', pdf: 'Unduh PDF' }}
        onExportError={onExportError}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Unduh PNG' }))
    await waitFor(() => expect(onExportError).toHaveBeenCalledTimes(1))
    expect(onExportError).toHaveBeenCalledWith(failure)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unduh PNG' })).toBeEnabled())
  })

  it('showExport={false} removes both buttons but keeps the single report node', () => {
    const { container } = render(<ReportPreview data={reportData()} showExport={false} />)
    expect(screen.queryByRole('button', { name: /Unduh/ })).toBeNull()
    expect(container.querySelectorAll('#report-a4')).toHaveLength(1)
  })
})

describe('report preview CSS contract', () => {
  it('resets print transforms/overflow/border and hides only preview chrome', () => {
    const css = previewCss
    const printBlock = css.slice(css.indexOf('@media print'))
    for (const token of [
      '.rp-preview__stage',
      '.rp-preview__scaler',
      'width: auto !important',
      'height: auto !important',
      'transform: none !important',
      'overflow: visible !important',
      'border: 0 !important',
      '.rp-preview__actions',
      '.rp-preview__notice',
      'display: none !important',
    ]) {
      expect(printBlock).toContain(token)
    }
    // Never remove the export target from the printed DOM: the only hidden
    // elements in the print block are preview chrome (controls + notice).
    expect(printBlock.match(/display: none/g)).toHaveLength(1)
    expect(printBlock).not.toContain('.rp-preview__frame')
  })

  it('stacks full-width 44px export controls on phones and coarse pointers', () => {
    const css = previewCss
    const phone = css.slice(
      css.indexOf('@media (max-width: 480px)'),
      css.indexOf('@media (hover: none)'),
    )
    expect(phone).toContain('flex-direction: column')
    expect(phone).toContain('min-height: 44px')
    expect(phone).toContain('width: 100%')
    expect(css).toContain('(pointer: coarse)')
  })
})
