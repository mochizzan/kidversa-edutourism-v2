/**
 * 0–3 achievement level input (Belum / Mulai / Bisa / Mandiri).
 *
 * A native-button radiogroup, not antd Rate: level 0 is a real, selectable
 * value (an explicit "not started yet" assessment), never a cleared/empty
 * star. Every option keeps its `N — LABEL` accessible name so the value is
 * never carried by colour alone. Roving tabindex keeps one tab stop; arrows
 * move focus and report the new level, Space/Enter re-report the focused one.
 */
import { useRef, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

export interface LevelInputProps {
  /** 0–3, or null/undefined when unassessed. */
  value?: number | null
  onChange?: (value: number) => void
  disabled?: boolean
}

const LEVELS = [0, 1, 2, 3] as const

export default function LevelInput({ value, onChange, disabled = false }: LevelInputProps) {
  const { t } = useTranslation('assessment')
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([])
  // Only the selected option is in the tab order; with nothing selected the
  // first option (0) is the entry point.
  const tabbable = value ?? 0

  const select = (level: number) => {
    if (disabled) return
    onChange?.(level)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const current = buttonsRef.current.findIndex((button) => button === document.activeElement)
    const from = current >= 0 ? current : tabbable
    let next: number

    switch (event.key) {
      case 'ArrowLeft':
        next = Math.max(0, from - 1)
        break
      case 'ArrowRight':
        next = Math.min(LEVELS.length - 1, from + 1)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = LEVELS.length - 1
        break
      case ' ':
      case 'Space': // user-event / some AT report the descriptor instead of ' '
      case 'Enter':
        if (current >= 0) {
          // Suppress the button's native click so the level is reported once.
          event.preventDefault()
          select(current)
        }
        return
      default:
        return
    }

    event.preventDefault()
    buttonsRef.current[next]?.focus()
    select(next)
  }

  return (
    <div
      className="kv-levels"
      role="radiogroup"
      aria-label={t('levels.groupLabel')}
      onKeyDown={onKeyDown}
    >
      {LEVELS.map((level) => {
        const label = t(`levels.${level}`)
        const selected = value === level
        return (
          <button
            key={level}
            ref={(button) => {
              buttonsRef.current[level] = button
            }}
            type="button"
            role="radio"
            className={`kv-levels__option${selected ? ' is-selected' : ''}`}
            data-level={level}
            aria-checked={selected}
            aria-label={`${level} — ${label}`}
            aria-disabled={disabled || undefined}
            disabled={disabled}
            tabIndex={tabbable === level ? 0 : -1}
            onClick={() => select(level)}
          >
            <span className="kv-levels__num">{level}</span>
            <span className="kv-levels__label">
              {/* Decorative marker swipe; the number + label carry the value. */}
              <span className="kv-levels__band" aria-hidden="true" />
              <span className="kv-levels__label-text">{label}</span>
            </span>
            {selected ? (
              <span className="kv-levels__check" aria-hidden="true">
                ✓
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
