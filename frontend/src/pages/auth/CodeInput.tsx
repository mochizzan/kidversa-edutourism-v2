/**
 * Segmented reset-code input (FL-03): one focusable box per character.
 *
 * Works as an antd Form field — `Form.Item` injects `value`, `onChange`, `id`
 * and the a11y attributes, which are forwarded to the first box so the field
 * label still focuses it. The rest of the behaviour is plain DOM events:
 * typing advances, Backspace/Delete clear, arrows/Home/End move, and a paste
 * distributes the code across the boxes. Whitespace is ignored (copying a
 * code from an email often carries a stray space or line break).
 */
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type AriaAttributes,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react'
import { MAX_RESET_CODE } from '../../lib/validation'

export interface CodeInputProps {
  value?: string
  onChange?: (value: string) => void
  length?: number
  /** Accessible name for the group, e.g. "Kode reset". */
  label: string
  /** Accessible name for each box, e.g. "Karakter ke-1 dari 8". */
  characterLabel: (position: number, total: number) => string
  id?: string
  'aria-describedby'?: AriaAttributes['aria-describedby']
  'aria-invalid'?: AriaAttributes['aria-invalid']
  /** Id of a server-error alert, appended to antd's own described-by list. */
  errorId?: string
  autoFocus?: boolean
}

export interface CodeInputHandle {
  focus: () => void
}

const stripWhitespace = (raw: string) => raw.replace(/\s+/g, '')

const CodeInput = forwardRef<CodeInputHandle, CodeInputProps>(function CodeInput(
  {
    value = '',
    onChange,
    length = MAX_RESET_CODE,
    label,
    characterLabel,
    id,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
    errorId,
    autoFocus = false,
  },
  ref,
) {
  const boxes = useRef<(HTMLInputElement | null)[]>([])
  // A space is the internal placeholder for an empty slot: clearing a middle
  // box must leave a gap, not pull the remaining characters left. Callers
  // strip whitespace before sending the code to the server.
  const text = value.slice(0, length)
  const slots = Array.from({ length }, (_, index) => text[index] ?? ' ')
  const describedBy = [ariaDescribedBy, errorId].filter(Boolean).join(' ') || undefined
  const invalid = ariaInvalid === true || ariaInvalid === 'true' || Boolean(errorId)

  useEffect(() => {
    if (autoFocus) boxes.current[0]?.focus()
  }, [autoFocus])

  useImperativeHandle(ref, () => ({ focus: () => boxes.current[0]?.focus() }), [])

  const emit = (next: string[]) => onChange?.(next.join('').slice(0, length))

  const write = (index: number, raw: string) => {
    const incoming = stripWhitespace(raw)
    const next = [...slots]
    if (incoming === '') {
      next[index] = ' '
    } else {
      // A full code may arrive in one box (autofill, or typing into a filled
      // box); spread it from there and land on the next empty box.
      for (let offset = 0; offset < incoming.length && index + offset < length; offset++) {
        next[index + offset] = incoming[offset]
      }
    }
    emit(next)
    boxes.current[Math.min(index + incoming.length, length - 1)]?.focus()
  }

  const clear = (index: number) => {
    const next = [...slots]
    next[index] = ' '
    emit(next)
  }

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'Backspace':
        event.preventDefault()
        if (slots[index] !== ' ') clear(index)
        else if (index > 0) {
          clear(index - 1)
          boxes.current[index - 1]?.focus()
        }
        break
      case 'Delete':
        event.preventDefault()
        clear(index)
        break
      case 'ArrowLeft':
        event.preventDefault()
        boxes.current[Math.max(0, index - 1)]?.focus()
        break
      case 'ArrowRight':
        event.preventDefault()
        boxes.current[Math.min(length - 1, index + 1)]?.focus()
        break
      case 'Home':
        event.preventDefault()
        boxes.current[0]?.focus()
        break
      case 'End':
        event.preventDefault()
        boxes.current[length - 1]?.focus()
        break
      default:
        break
    }
  }

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault()
    const pasted = stripWhitespace(event.clipboardData.getData('text')).slice(0, length)
    if (!pasted) return
    emit(Array.from({ length }, (_, index) => pasted[index] ?? ' '))
    boxes.current[Math.min(pasted.length, length) - 1]?.focus()
  }

  return (
    <div className="kv-code" role="group" aria-label={label} aria-describedby={describedBy}>
      {slots.map((slot, index) => {
        const character = slot === ' ' ? '' : slot
        return (
          <input
            key={index}
            ref={(element) => {
              boxes.current[index] = element
            }}
            id={index === 0 ? id : undefined}
            className={`kv-code__box${character ? ' is-filled' : ''}`}
            type="text"
            inputMode="text"
            maxLength={1}
            value={character}
            onChange={(event) => write(index, event.target.value)}
            onKeyDown={(event) => handleKeyDown(index, event)}
            onPaste={handlePaste}
            onFocus={(event) => event.target.select()}
            aria-label={characterLabel(index + 1, length)}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        )
      })}
    </div>
  )
})

export default CodeInput
