/**
 * The one rich-detail hint primitive — the WA status badge's former raw
 * Popover, now sharing the same trigger set and delays as `Hint`.
 *
 * Side effects (e.g. fetching detail on first open) stay at the call site via
 * `onOpen`; the primitive only reports visibility changes. Use it for
 * structured, multi-line detail, never for a one-word icon label (use Hint).
 */
import type { ReactNode } from 'react'
import { Popover } from 'antd'
import type { PopoverProps } from 'antd'
import './info-popover.css'

export interface InfoPopoverProps {
  /** Rich body: state line, secondary facts, timestamp, … */
  content: ReactNode
  /** Called with the next visibility; the caller owns any fetch/analytics. */
  onOpen?: (open: boolean) => void
  children: ReactNode
  placement?: PopoverProps['placement']
}

export default function InfoPopover({
  content,
  onOpen,
  children,
  placement = 'top',
}: InfoPopoverProps) {
  return (
    <Popover
      content={content}
      trigger={['hover', 'focus']}
      mouseEnterDelay={0.2}
      mouseLeaveDelay={0.1}
      placement={placement}
      rootClassName="kv-info-popover"
      onOpenChange={(nextOpen) => onOpen?.(nextOpen)}
    >
      {children}
    </Popover>
  )
}
