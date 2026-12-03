/** Hint: one short label, hover + focus, and a keyboard-reachable disabled reason. */
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import Hint from './Hint'

describe('Hint', () => {
  it('keeps the child accessible name and reveals the label on hover', async () => {
    render(
      <Hint label="Edit child">
        <button type="button" aria-label="Edit">E</button>
      </Hint>,
    )
    const button = screen.getByRole('button', { name: 'Edit' })
    expect(button).toHaveAttribute('aria-label', 'Edit')

    fireEvent.mouseEnter(button.closest('.kv-hint__trigger') as HTMLElement)
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('Edit child')
    expect(document.querySelector('.ant-tooltip.kv-hint')).toBeInTheDocument()
  })

  it('opens on focus as well as hover', async () => {
    render(
      <Hint label="Open settings">
        <button type="button" aria-label="Settings">S</button>
      </Hint>,
    )
    fireEvent.focus(screen.getByRole('button', { name: 'Settings' }).closest('.kv-hint__trigger') as HTMLElement)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Open settings')
  })

  it('exposes a disabled reason and makes the wrapper focusable', async () => {
    render(
      <Hint label="Edit child" disabledReason="Only the owner may edit">
        <button type="button" aria-label="Edit child" disabled>E</button>
      </Hint>,
    )
    const button = screen.getByRole('button', { name: 'Edit child' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-label', 'Edit child')

    const wrapper = button.closest('.kv-hint__target') as HTMLElement
    expect(wrapper).toHaveAttribute('tabindex', '0')
    const reasonId = wrapper.getAttribute('aria-describedby')
    expect(reasonId).toBeTruthy()
    expect(document.getElementById(reasonId as string)).toHaveTextContent('Only the owner may edit')

    // Focusing the wrapper reveals the hint, so the reason is keyboard-reachable.
    fireEvent.focus(wrapper)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Edit child')
  })

  it('describes but does not add a focus stop for an enabled child', () => {
    render(
      <Hint label="Details" disabledReason="Context for this control">
        <button type="button" aria-label="Details">D</button>
      </Hint>,
    )
    const wrapper = screen.getByRole('button', { name: 'Details' }).closest('.kv-hint__target') as HTMLElement
    expect(wrapper).not.toHaveAttribute('tabindex')
    const reasonId = wrapper.getAttribute('aria-describedby')
    expect(document.getElementById(reasonId as string)).toHaveTextContent('Context for this control')
  })

  it('keeps a caller-supplied class on the wrapper for page selectors', () => {
    render(
      <Hint label="More" className="kv-row-action__target">
        <button type="button" aria-label="More">M</button>
      </Hint>,
    )
    expect(document.querySelector('.kv-hint__target.kv-row-action__target')).toBeInTheDocument()
  })
})
