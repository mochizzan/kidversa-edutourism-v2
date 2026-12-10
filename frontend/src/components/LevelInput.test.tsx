/**
 * LevelInput (0 = Belum, 1 = Mulai, 2 = Bisa, 3 = Mandiri): a native-button
 * radiogroup where 0 is a real value. Each option keeps its `N — LABEL`
 * accessible name, selection is exposed via aria-checked, roving tabindex
 * leaves one tab stop, arrows move focus + report, and Space/Enter select.
 */
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LevelInput from './LevelInput'

const NAMES = ['0 — Belum', '1 — Mulai', '2 — Bisa', '3 — Mandiri'] as const

describe('LevelInput interaction', () => {
  it('renders a labelled radiogroup with all four levels and their numbers/labels', () => {
    render(<LevelInput value={2} />)

    const group = screen.getByRole('radiogroup', { name: 'Tingkat pencapaian 0–3' })
    expect(group).toBeInTheDocument()
    NAMES.forEach((name, level) => {
      const radio = screen.getByRole('radio', { name })
      expect(radio).toHaveAttribute('data-level', String(level))
      expect(within(radio).getByText(String(level))).toBeInTheDocument()
      expect(within(radio).getByText(NAMES[level].slice(4))).toBeInTheDocument()
    })
    expect(screen.getByRole('radio', { name: '2 — Bisa' })).toBeChecked()
    expect(screen.getByRole('radio', { name: '3 — Mandiri' })).not.toBeChecked()
    // Roving tabindex: the selected option is the only tab stop.
    expect(screen.getByRole('radio', { name: '2 — Bisa' })).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('radio', { name: '0 — Belum' })).toHaveAttribute('tabindex', '-1')
    // Selection also carries a non-colour check indicator.
    expect(screen.getByRole('radio', { name: '2 — Bisa' }).querySelector('.kv-levels__check')).not.toBeNull()
  })

  it('reports the clicked level, including 0, and re-reports on re-click', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<LevelInput value={null} onChange={onChange} />)

    await user.click(screen.getByRole('radio', { name: '0 — Belum' }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith(0)

    await user.click(screen.getByRole('radio', { name: '3 — Mandiri' }))
    expect(onChange).toHaveBeenLastCalledWith(3)
  })

  it('arrow keys, Home and End move focus and report the new level', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<LevelInput value={null} onChange={onChange} />)

    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '0 — Belum' }))

    await user.keyboard('{ArrowRight}')
    expect(onChange).toHaveBeenLastCalledWith(1)
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '1 — Mulai' }))

    await user.keyboard('{End}')
    expect(onChange).toHaveBeenLastCalledWith(3)
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '3 — Mandiri' }))

    await user.keyboard('{ArrowLeft}')
    expect(onChange).toHaveBeenLastCalledWith(2)
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '2 — Bisa' }))

    await user.keyboard('{Home}')
    expect(onChange).toHaveBeenLastCalledWith(0)
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '0 — Belum' }))
  })

  it('Space and Enter select the focused button exactly once', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<LevelInput value={1} onChange={onChange} />)

    screen.getByRole('radio', { name: '2 — Bisa' }).focus()
    await user.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith(2)

    await user.keyboard('{Space}')
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith(2)
  })

  it('disabled exposes aria-disabled and ignores clicks and keys', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<LevelInput value={1} onChange={onChange} disabled />)

    const mandiri = screen.getByRole('radio', { name: '3 — Mandiri' })
    expect(mandiri).toBeDisabled()
    expect(mandiri).toHaveAttribute('aria-disabled', 'true')
    expect(mandiri).toHaveAttribute('tabindex', '-1')
    await user.click(mandiri)
    mandiri.focus()
    await user.keyboard('{ArrowLeft}')
    expect(onChange).not.toHaveBeenCalled()
  })
})
