/** ActionsMenu: labelled trigger, hover/focus hint, nested menu, gated items. */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '../../test/render'
import ActionsMenu, { type ActionsMenuItem } from './ActionsMenu'

const BASIC: ActionsMenuItem[] = [
  { key: 'edit', label: 'Edit' },
  { key: 'duplicate', label: 'Duplicate' },
  { key: 'delete', label: 'Delete', danger: true },
]

function trigger(): HTMLElement {
  return screen.getByRole('button', { name: 'More actions' })
}

describe('ActionsMenu', () => {
  it('labels the trigger and reveals the label on hover and focus', async () => {
    renderApp(<ActionsMenu label="More actions" items={BASIC} />)
    const button = trigger()
    expect(button).toHaveAttribute('aria-label', 'More actions')
    expect(button).toHaveAttribute('aria-haspopup', 'menu')
    expect(button).not.toHaveAttribute('aria-busy')

    fireEvent.mouseEnter(button.closest('.kv-hint__trigger') as HTMLElement)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('More actions')
  })

  it('opens on click with the top-level items in order', async () => {
    const user = userEvent.setup()
    renderApp(<ActionsMenu label="More actions" items={BASIC} />)

    await user.click(trigger())
    const menu = await screen.findByRole('menu')
    const labels = within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent)
    expect(labels).toEqual(['Edit', 'Duplicate', 'Delete'])
  })

  it('opens a submenu and fires the child item onClick', async () => {
    const childClick = vi.fn()
    const items: ActionsMenuItem[] = [
      { key: 'edit', label: 'Edit' },
      {
        key: 'share',
        label: 'Share',
        children: [
          { key: 'link', label: 'Copy link', onClick: childClick },
          { key: 'email', label: 'Send email' },
        ],
      },
    ]
    const user = userEvent.setup()
    renderApp(<ActionsMenu label="More actions" items={items} />)

    await user.click(trigger())
    // antd appends its own "right" arrow icon to the submenu's accessible name.
    fireEvent.mouseEnter(await screen.findByRole('menuitem', { name: /Share/ }))
    const child = await screen.findByRole('menuitem', { name: 'Copy link' })
    fireEvent.click(child)
    expect(childClick).toHaveBeenCalledTimes(1)
  })

  it('keeps a disabled item inert and explains why in a tooltip', async () => {
    const onClick = vi.fn()
    const items: ActionsMenuItem[] = [
      { key: 'edit', label: 'Edit' },
      {
        key: 'delete',
        label: 'Delete',
        disabled: true,
        disabledReason: 'Only the owner may delete',
        onClick,
      },
    ]
    const user = userEvent.setup()
    renderApp(<ActionsMenu label="More actions" items={items} />)

    await user.click(trigger())
    const menu = await screen.findByRole('menu')
    const disabled = within(menu).getByRole('menuitem', { name: /Delete/ })
    expect(disabled.querySelector('.kv-actions-menu__disabled-label')).toHaveAttribute(
      'aria-disabled',
      'true',
    )

    // The reason is mirrored as an sr-only description one level below the label.
    const target = disabled.querySelector('.kv-hint__target') as HTMLElement
    expect(target).toHaveAttribute('tabindex', '0')
    const reasonId = target.getAttribute('aria-describedby')
    expect(reasonId).toBeTruthy()
    expect(document.getElementById(reasonId as string)).toHaveTextContent(
      'Only the owner may delete',
    )

    fireEvent.click(disabled)
    expect(onClick).not.toHaveBeenCalled()

    // Hovering the label surfaces the reason. The trigger's tooltip stays in
    // the DOM (hidden) while the menu is open, so scope by content instead of
    // assuming there is only one role="tooltip" on the page.
    fireEvent.mouseEnter(target.closest('.kv-hint__trigger') as HTMLElement)
    await waitFor(() => {
      expect(
        screen.getAllByRole('tooltip').some((tip) => tip.textContent === 'Only the owner may delete'),
      ).toBe(true)
    })
  })

  it('disables the trigger while loading so no menu opens', () => {
    renderApp(<ActionsMenu label="More actions" items={BASIC} loading />)
    const button = trigger()
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')

    fireEvent.click(button)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('renders nothing when there are no items', () => {
    renderApp(<ActionsMenu label="More actions" items={[]} />)
    // renderApp always mounts antd's <App> wrapper; the component itself must
    // contribute no trigger, menu, or wrapper of its own.
    expect(document.querySelector('.kv-actions-menu')).toBeNull()
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('is keyboard reachable and Enter opens the menu', async () => {
    const user = userEvent.setup()
    renderApp(<ActionsMenu label="More actions" items={BASIC} />)

    const button = trigger()
    button.focus()
    expect(button).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('menu')).toBeInTheDocument()
  })
})
