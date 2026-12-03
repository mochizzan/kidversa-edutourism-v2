/**
 * One compact "more actions" trigger for places where a row of icon buttons
 * would turn into a wall of controls.
 *
 * - The icon button stays 26px like `RowAction`, but `Hint` gives it a hover
 *   AND focus tooltip, so icon-only never means unlabelled. While the menu is
 *   open the hint steps aside so it cannot cover the item names.
 * - `children` becomes a real antd submenu (one nesting level), so the menu is
 *   navigated with the same arrow keys as every other antd menu.
 * - antd disabled items are removed from the tab order. `Hint` therefore wraps
 *   their label: hovering shows WHY, and an sr-only description carries the
 *   same reason into the accessibility tree. No modal, no Popconfirm.
 * - Icons are decoration — the item's words are its accessible name, so an
 *   icon's own title must never be read before them.
 */
import { cloneElement, isValidElement, useState, type ReactElement, type ReactNode } from 'react'
import { Button, Dropdown } from 'antd'
import type { MenuProps } from 'antd'
import { MoreOutlined } from '@ant-design/icons'
import Hint from '../Hint'
import './actions-menu.css'

export interface ActionsMenuItem {
  key: string
  label: string
  icon?: ReactNode
  danger?: boolean
  disabled?: boolean
  /** Shown instead of `label` in the hint when the item is disabled. */
  disabledReason?: string
  onClick?: () => void
  /** Presence (with at least one entry) turns the item into an antd submenu. */
  children?: ActionsMenuItem[]
}

export interface ActionsMenuProps {
  /** Accessible name for the trigger and the text of its hover tooltip. */
  label: string
  items: ActionsMenuItem[]
  /** Disables the trigger while a longer action is running. */
  loading?: boolean
  triggerIcon?: ReactNode
}

function decorative(icon: ReactNode): ReactNode {
  if (!isValidElement(icon)) return icon
  return cloneElement(icon as ReactElement<{ 'aria-hidden'?: boolean }>, { 'aria-hidden': true })
}

/** Gated items stay focusable so the reason is reachable by keyboard too. */
function itemLabel(item: ActionsMenuItem): ReactNode {
  if (!item.disabled) return item.label
  const reason = item.disabledReason ?? item.label
  return (
    <Hint label={reason} disabledReason={reason}>
      <span aria-disabled="true" className="kv-actions-menu__disabled-label">
        {item.label}
      </span>
    </Hint>
  )
}

type MenuItems = NonNullable<MenuProps['items']>

function toMenuItems(items: ActionsMenuItem[]): MenuItems {
  return items.map((item) => {
    const shared = {
      key: item.key,
      label: itemLabel(item),
      icon: decorative(item.icon),
      // antd's `disabled` drops the item from the tab order. Keep it focusable
      // (the hint explains why) and make the click a no-op in onClick below.
      className: item.disabled ? 'kv-actions-menu__item--disabled' : undefined,
    }
    if (item.children?.length) {
      // The title is itself an item; its children open as a nested antd menu.
      return { ...shared, type: 'submenu' as const, children: toMenuItems(item.children) }
    }
    return { ...shared, danger: item.danger }
  })
}

/** One flat lookup keeps the single menu onClick handler free of closures. */
function indexItems(items: ActionsMenuItem[], map: Map<string, ActionsMenuItem>): void {
  for (const item of items) {
    map.set(item.key, item)
    if (item.children?.length) indexItems(item.children, map)
  }
}

export default function ActionsMenu({
  label,
  items,
  loading = false,
  triggerIcon = <MoreOutlined />,
}: ActionsMenuProps) {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null

  const byKey = new Map<string, ActionsMenuItem>()
  indexItems(items, byKey)

  return (
    <span className="kv-actions-menu">
      <Hint className="kv-actions-menu__target" label={label} open={open ? false : undefined}>
        <Dropdown
          trigger={['click']}
          open={open}
          onOpenChange={(next) => setOpen(loading ? false : next)}
          placement="bottomRight"
          menu={{
            items: toMenuItems(items),
            onClick: ({ key }) => {
              setOpen(false)
              const item = byKey.get(key)
              if (item && !item.disabled) item.onClick?.()
            },
          }}
        >
          <Button
            type="text"
            size="small"
            className="kv-actions-menu__trigger"
            aria-label={label}
            aria-haspopup="menu"
            aria-busy={loading || undefined}
            disabled={loading}
            loading={loading}
            icon={decorative(triggerIcon)}
          />
        </Dropdown>
      </Hint>
    </span>
  )
}
