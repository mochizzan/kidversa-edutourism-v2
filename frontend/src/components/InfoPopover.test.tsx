/** InfoPopover: rich detail on hover + focus, with the side effect left at the call site. */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import InfoPopover from './InfoPopover'

describe('InfoPopover', () => {
  it('renders structured content and reports opening on hover', async () => {
    const onOpen = vi.fn()
    render(
      <InfoPopover content={<div className="kv-wa-detail">Connected at 10:24</div>} onOpen={onOpen}>
        <button type="button" aria-label="Status WhatsApp">Status</button>
      </InfoPopover>,
    )

    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Status WhatsApp' }))
    expect(await screen.findByText('Connected at 10:24')).toBeInTheDocument()
    expect(document.querySelector('.ant-popover.kv-info-popover')).toBeInTheDocument()
    // antd forwards a second (event) argument; the primitive's contract is the
    // boolean first argument, which stays at the call site.
    await waitFor(() => expect(onOpen.mock.calls.map(([open]) => open)).toContain(true))
  })

  it('opens on focus and reports closing', async () => {
    const onOpen = vi.fn()
    render(
      <InfoPopover content={<span>Detail line</span>} onOpen={onOpen}>
        <button type="button" aria-label="Detail">Detail</button>
      </InfoPopover>,
    )

    const trigger = screen.getByRole('button', { name: 'Detail' })
    fireEvent.focus(trigger)
    expect(await screen.findByText('Detail line')).toBeInTheDocument()
    fireEvent.mouseLeave(trigger)
    await waitFor(() => expect(onOpen.mock.calls.map(([open]) => open)).toContain(false))
  })
})
