// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The one multi-line field of the prompt and comment dialogs (#530 slice 6,
 * QG F11; decided Form controls card; design frames #dialog-ask,
 * #dialog-error, #dialog-send-error):
 *
 * - label, then the `.erf-textarea`, then the error – a `circle-x` icon and
 *   the message directly under the field, tied to it by `aria-describedby`,
 *   the field's edge red through `aria-invalid` – then the foot: the optional
 *   helper line ("Saves into README.md.") and the counter ("41 / 4,000").
 * - The counter is always shown. From the warning line (3,600) it takes the
 *   warning glyph and colour; at the limit (4,000), where typing stops
 *   (`maxLength`), the error glyph and colour. A screen reader hears it once
 *   as it reaches 3,600 and once at the limit, in a polite region that stays
 *   mounted.
 * - A send error (`errorAlert`) is read out as an alert; a field error (a
 *   blank send) is not – focus moves to the field and its description is read.
 *
 * Controlled only: it knows nothing about drafts or sending.
 */
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react'
import { renderIcon } from '../../utils/iconRegistry'
import { TEXT_INPUT_LIMITS } from '../../../../shared/constants'
import { charactersLeft, counterText, limitReached } from './dialogWords'
import '../../styles/form.css'
import './DialogField.css'

/** Where the count stands against the limit. */
export type CounterLevel = 'ok' | 'near' | 'limit'

/**
 * The counter's level: `near` from the warning line, `limit` at the limit and past it.
 *
 * @param count - Characters typed
 * @param max - The limit, where typing stops
 * @param warnAt - The warning line (it starts here, not one past it)
 */
export function counterLevel(count: number, max: number, warnAt: number): CounterLevel {
  if (count >= max) return 'limit'
  if (count >= warnAt) return 'near'
  return 'ok'
}

const RANK: Readonly<Record<CounterLevel, number>> = { ok: 0, near: 1, limit: 2 }

/**
 * What the polite region says: the words of the last level reached going up,
 * nothing after a step down. State from the previous render, no effect.
 */
function useCounterSpoken(level: CounterLevel, count: number, max: number): string {
  const [last, setLast] = useState<CounterLevel>(level)
  const [said, setSaid] = useState('')
  if (level !== last) {
    setLast(level)
    const up = RANK[level] > RANK[last]
    setSaid(!up ? '' : level === 'limit' ? limitReached(max) : charactersLeft(max - count))
  }
  return said
}

/** Props for {@link DialogField}. */
export interface DialogFieldProps {
  /** The textarea's id; the error, helper and counter ids derive from it. */
  readonly id: string
  readonly label: string
  /** "(optional)" after the label. */
  readonly optional?: boolean
  readonly value: string
  readonly onChange: (value: string) => void
  /** The error under the field, or `null`. */
  readonly error?: string | null
  /** The error is a send's answer: it is an alert, read out as it appears. */
  readonly errorAlert?: boolean
  /** The helper line in the foot, beside the counter. */
  readonly helper?: string
  /** Where typing stops. Default: the one prompt and comment limit, 4,000. */
  readonly maxLength?: number
  /** Where the counter starts warning. Default 3,600. */
  readonly warnAt?: number
  readonly placeholder?: string
  readonly readOnly?: boolean
  readonly rows?: number
  readonly textareaRef?: Ref<HTMLTextAreaElement>
  readonly onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  readonly onKeyDownCapture?: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  readonly onContextMenu?: (event: MouseEvent<HTMLTextAreaElement>) => void
  readonly onSelect?: () => void
  /** ARIA the host adds to the textarea (the clipboard menu's `aria-haspopup`). */
  readonly textareaAria?: Pick<TextareaHTMLAttributes<HTMLTextAreaElement>, 'aria-haspopup'>
  readonly testId?: string
  /** Rendered after the field (a hidden region the host needs beside it). */
  readonly children?: ReactNode
}

/**
 * Renders the field.
 *
 * @param props - {@link DialogFieldProps}
 * @returns The label, field, error, foot and the counter's polite region
 */
export function DialogField({
  id,
  label,
  optional = false,
  value,
  onChange,
  error = null,
  errorAlert = false,
  helper,
  maxLength = TEXT_INPUT_LIMITS.MAX_LENGTH,
  warnAt = TEXT_INPUT_LIMITS.WARNING_THRESHOLD,
  placeholder,
  readOnly = false,
  rows = 4,
  textareaRef,
  onKeyDown,
  onKeyDownCapture,
  onContextMenu,
  onSelect,
  textareaAria,
  testId,
  children
}: DialogFieldProps): JSX.Element {
  const count = value.length
  const level = counterLevel(count, maxLength, warnAt)
  const spoken = useCounterSpoken(level, count, maxLength)
  const errorId = `${id}-error`
  const helperId = `${id}-helper`
  const counterId = `${id}-counter`
  const hasError = error !== null && error !== ''
  // The Form card's order: the error first, then the hint, then the counter.
  const describedBy = [hasError ? errorId : null, helper !== undefined ? helperId : null, counterId].filter(Boolean).join(' ')
  return (
    <div className="erf-field">
      <label className="erf-field__label" htmlFor={id}>
        {label}
        {optional && <span className="erf-field__optional"> (optional)</span>}
      </label>
      <textarea
        ref={textareaRef}
        id={id}
        className="erf-textarea"
        value={value}
        readOnly={readOnly}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        dir="auto"
        aria-invalid={hasError ? true : undefined}
        aria-describedby={describedBy}
        {...textareaAria}
        onChange={event => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onKeyDownCapture={onKeyDownCapture}
        onContextMenu={onContextMenu}
        onSelect={onSelect}
        data-testid={testId}
      />
      {hasError && (
        <p id={errorId} className="erf-field__error" role={errorAlert ? 'alert' : undefined}>
          {renderIcon('circle-x', { 'aria-hidden': true })}
          <span>{error}</span>
        </p>
      )}
      <div className="erf-field__foot">
        {helper !== undefined && (
          <p id={helperId} className="erf-field__hint">
            {helper}
          </p>
        )}
        <span id={counterId} className={`erf-field__counter${level === 'ok' ? '' : level === 'near' ? ' erf-field__counter--near' : ' erf-field__counter--over'}`}>
          {level === 'near' && renderIcon('alert-triangle', { 'aria-hidden': true })}
          {level === 'limit' && renderIcon('circle-x', { 'aria-hidden': true })}
          {counterText(count, maxLength)}
        </span>
      </div>
      {/* Always mounted, so each crossing is one change the screen reader hears. */}
      <p className="erf-field__live" aria-live="polite">
        {spoken}
      </p>
      {children}
    </div>
  )
}
