/**
 * The one short-hint primitive.
 *
 * `Hint` owns the hover/focus vocabulary for icon-only controls: an antd
 * Tooltip with the shared 0.2s/0.1s delays, `rootClassName="kv-hint"` for
 * theming, and — unlike a raw Tooltip — a keyboard-reachable explanation when
 * the control is disabled.
 *
 * The accessible name always stays on the child (`aria-label` is untouched).
 * A `disabledReason` is exposed separately as an sr-only description on the
 * inner wrapper. Because rc-tooltip overwrites `aria-describedby` on its
 * *direct* child while the overlay is open, the description lives one level
 * deeper so it survives both the open and closed states.
 */
import { isValidElement, useId, type ReactNode } from 'react'
import { Tooltip } from 'antd'
import type { TooltipProps } from 'antd'
import './hint.css'

export interface HintProps {
  /** The short label shown in the tooltip (verb for icon actions, noun for icons). */
  label: ReactNode
  /** Gating reason, announced as a description without replacing the child's name. */
  disabledReason?: ReactNode
  children: ReactNode
  placement?: TooltipProps['placement']
  /** Controlled visibility; used to step aside while a dropdown menu is open. */
  open?: boolean
  /** Extra class on the inner wrapper (keeps existing call-site class names). */
  className?: string
}

function isNativelyDisabled(children: ReactNode): boolean {
  if (!isValidElement<{ disabled?: boolean; 'aria-disabled'?: boolean | 'true' }>(children)) {
    return false
  }
  const { disabled, 'aria-disabled': ariaDisabled } = children.props
  return Boolean(disabled || ariaDisabled === true || ariaDisabled === 'true')
}

export default function Hint({
  label,
  disabledReason,
  children,
  placement = 'top',
  open,
  className,
}: HintProps) {
  const reasonId = useId()
  const hasReason = disabledReason != null && disabledReason !== false
  // A natively disabled button cannot be focused; its wrapper must be, so a
  // keyboard user can reach the sr-only reason (and trigger the hint).
  const focusable = hasReason && isNativelyDisabled(children)
  const targetClass = className ? `kv-hint__target ${className}` : 'kv-hint__target'

  return (
    <Tooltip
      title={label}
      trigger={['hover', 'focus']}
      mouseEnterDelay={0.2}
      mouseLeaveDelay={0.1}
      placement={placement}
      rootClassName="kv-hint"
      open={open}
    >
      <span className="kv-hint__trigger">
        <span
          className={targetClass}
          tabIndex={focusable ? 0 : undefined}
          aria-describedby={hasReason ? reasonId : undefined}
        >
          {children}
          {hasReason ? (
            <span id={reasonId} className="kv-sr-only">
              {disabledReason}
            </span>
          ) : null}
        </span>
      </span>
    </Tooltip>
  )
}
