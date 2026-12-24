// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The address suggestions under the address field (spec 025, 025-FR-063;
 * design § Suggestions, deck *Suggestions*; commit 19).
 *
 * - {@link useAddressSuggestions} asks main's history (`suggest`) for the
 *   typed text – a newer text wins over an older answer – and holds the
 *   page's still image while the list shows, because the list crosses into
 *   the page area (ADR 0011 decision 3). While the answer for a keystroke is
 *   on its way the last answer's rows stay, so the list and its picture never
 *   drop between keystrokes (UAT: the list blinked on every key).
 * - {@link AddressSuggestions} draws the `listbox`; the field stays the
 *   focus (`aria-activedescendant`), so typing never stops. A row is chosen
 *   by click, or by Enter on the row the arrows reached.
 * - On the `<webview>` engine (engine plan A7) the page is DOM: no still is
 *   held, the list paints above the live page, and it ignores presses for
 *   500 ms after it opens over the page (G-28).
 *
 * Rows hold addresses only, never a stored title (deck *History row*).
 */
import { useEffect, useRef, useState } from 'react'
import { History, Search } from 'lucide-react'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { logger } from '../../../utils/logger'
import { realClock } from '../../../../../shared/clock'
import { requestErrorCode, startTimedRequest } from '../../../../../shared/browser/requestTiming'
import { suggestionLabel, suggestionOptions, type SuggestionOption } from './addressSuggestions.logic'
import type { StillSurface } from './useStillSurface'
import { usePagePointerGuard } from '../../../hooks/usePagePointerGuard'
import { OverPage } from './OverPage'

/** Options for {@link useAddressSuggestions}. */
export interface UseAddressSuggestionsOptions {
  /** The text being typed (empty: the field is empty, so the recent addresses list), or `null` when no list is wanted. */
  readonly text: string | null
  /** The page's still image while the list shows. */
  readonly still?: StillSurface
}

/**
 * The rows for the typed text, shown over the page's still image.
 *
 * @param options - {@link UseAddressSuggestionsOptions}
 * @returns The rows to draw; empty while nothing is typed or the list is waiting for its picture
 */
export function useAddressSuggestions({ text, still }: UseAddressSuggestionsOptions): SuggestionOption[] {
  /** Main's newest history matches for this edit; kept while a newer text's answer is on its way. */
  const [matches, setMatches] = useState<readonly string[] | null>(null)
  /** The picture under the list is up (or none is needed). */
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (text === null) return
    let current = true
    // The list opens only on this answer; the log names a request that never answers. Counts only, no text.
    const timing = startTimedRequest('Browser suggestions request', {}, logger, realClock, 'debug')
    browserTabGateway
      .suggest(text.trim())
      .then(found => {
        timing.answered({ rows: found.rows.length })
        if (current) setMatches(found.rows.map(row => row.url))
      })
      .catch((error: unknown) => {
        timing.failed(requestErrorCode(error))
        logger.warn('Browser address suggestions failed', { error: error instanceof Error ? error.message : String(error) })
        if (current) setMatches([])
      })
    return () => {
      current = false
    }
  }, [text])

  // The edit ended: its matches go, so the next edit never opens on them (adjusted during render, no effect).
  if (text === null && matches !== null) setMatches(null)
  // Rows are built from the current text, so the search row already quotes it while the history answer is pending.
  const rows = text !== null && matches !== null ? suggestionOptions(text, matches) : []
  const wanted = rows.length > 0
  useEffect(() => {
    if (!wanted || still === undefined) return
    let live = true
    still.open(() => {
      if (live) setReady(true)
    })
    return () => {
      live = false
      setReady(false)
      still.close()
    }
  }, [wanted, still])

  return wanted && (still === undefined || ready) ? rows : []
}

/** Props for {@link AddressSuggestions}. */
export interface AddressSuggestionsProps {
  readonly id: string
  /** The bar's tab, or `null` while its panel has none. */
  readonly tabId: string | null
  readonly options: readonly SuggestionOption[]
  /** The row the arrows reached, or -1. */
  readonly active: number
  readonly onChoose: (option: SuggestionOption) => void
  /** The pointer moved onto row `index`: it becomes the active row, so hover and the arrows share one highlight. */
  readonly onHover?: (index: number) => void
}

/** The DOM id of row `index` of list `listId`. */
export function suggestionId(listId: string, index: number): string {
  return `${listId}-${index}`
}

/**
 * The suggestion list.
 *
 * @param props - {@link AddressSuggestionsProps}
 * @returns The listbox, or nothing without rows
 */
export function AddressSuggestions({ id, tabId, options, active, onChoose, onHover }: AddressSuggestionsProps): JSX.Element | null {
  const listRef = useRef<HTMLUListElement>(null)
  // Over a `<webview>` page the list ignores presses for 500 ms after it opens (engine plan A7, G-28).
  usePagePointerGuard(listRef, options.length > 0 ? 'open' : null)
  if (options.length === 0) return null
  // Above a `<webview>` page the list is portalled over the page host; in place on the native engine.
  return (
    <OverPage tabId={tabId}>
      <ul ref={listRef} id={id} className="erf-brw-suggest" role="listbox" aria-label="Suggestions">
        {options.map((option, index) => (
          <li
            key={option.kind === 'history' ? option.url : `search:${option.text}`}
            id={suggestionId(id, index)}
            role="option"
            aria-selected={index === active}
            className={`erf-brw-suggest__row${index === active ? ' erf-brw-suggest__row--active' : ''}`}
            // The field keeps focus: a press here must not blur it before the click lands.
            onMouseDown={event => event.preventDefault()}
            onClick={() => onChoose(option)}
            // Move, not enter: a list that opens under a resting pointer does not jump the highlight there.
            onMouseMove={() => {
              if (index !== active) onHover?.(index)
            }}
          >
            {option.kind === 'history' ? (
              <History size={14} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Search size={14} strokeWidth={2} aria-hidden="true" />
            )}
            <span className="erf-brw-suggest__text">{suggestionLabel(option)}</span>
          </li>
        ))}
      </ul>
    </OverPage>
  )
}
