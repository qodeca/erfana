// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The find row (spec 025, 025-FR-008; design § Suggestions, find row; deck
 * *Find bar*): Find in page, the count, Previous, Next and Close.
 *
 * - Typing starts a new search (`findNext: true`); Enter and Next move
 *   forward, Shift+Enter and Previous back. The count is main's
 *   `findResult`: "N of M", or "No results" when nothing matches.
 * - Previous and Next are `aria-disabled` with "Type to find" while empty.
 * - Esc or Close ends the search, clears the highlights and returns focus to
 *   the page.
 * - Where it is drawn is `useFindLayer`'s: over the page's top-right corner
 *   where the window's find layer runs (this bar is then the keyboard and
 *   screen-reader copy, and the layer draws the one the reader sees over the
 *   live page), else in a band above the page. On the `<webview>` engine the
 *   page is DOM: the bar itself is over it, with no layer (engine plan A7), and
 *   ignores presses for 500 ms after it opens, as the layer copy does (G-28).
 */
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import type { FindResultEvent } from '../../../../../shared/ipc/browser-tab-bridge-types'
import { BROWSER_FIND_MAX_CHARS } from '../../../../../shared/ipc/browser-tab-schema'
import type { FindControl, FindToggle } from '../../../../../shared/ipc/menu-layer-schema'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { logger } from '../../../utils/logger'
import { findCount } from './browserMenus.logic'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { useFindLayer } from '../../Search/useFindLayer'
import { browserPageInDom } from '../../../services/browser/pageHost/pagesInDom'
import { usePagePointerGuard } from '../../../hooks/usePagePointerGuard'
import { OverPage } from './OverPage'
import '../../Search/SearchBar.css'

/** Props for {@link FindRow}. */
export interface FindRowProps {
  readonly tabId: string
  readonly result: FindResultEvent | undefined
  /** Esc or Close: the row goes and focus returns to the page. */
  readonly onClose: () => void
  /** The page is drawn live now (the visible tab, nothing over it): it covers a bar laid over it. */
  readonly pageLive?: boolean
  /** The tab is the one shown: a bar left open in a hidden tab does not hold the window's one find layer. */
  readonly onScreen?: boolean
}

const ICON = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const
const PLACEHOLDER = 'Search...'
const CONTROLS: readonly FindControl[] = ['field', 'previous', 'next', 'close']
/** The browser's find has no case or whole-word option. */
const NO_TOGGLES: FindToggle[] = []

/** The bar's control `target` is, from its `data-find-control`. */
function controlOf(target: EventTarget): FindControl | null {
  const name = target instanceof HTMLElement ? target.dataset.findControl : undefined
  return CONTROLS.find(control => control === name) ?? null
}

function warn(error: unknown): void {
  logger.warn('Browser find failed', { error: error instanceof Error ? error.message : String(error) })
}

/**
 * Renders the find row; focuses its field when it opens.
 *
 * @param props - {@link FindRowProps}
 * @returns The row
 */
export function FindRow({ tabId, result, onClose, pageLive = true, onScreen = true }: FindRowProps): JSX.Element {
  const [text, setText] = useState('')
  const [selection, setSelection] = useState<readonly [number, number]>([0, 0])
  const [focus, setFocus] = useState<FindControl | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const empty = text === ''

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const search = (value: string, forward: boolean, findNext: boolean): void => {
    if (value === '') return
    browserTabGateway.find({ tabId, text: value, forward, findNext }).catch(warn)
  }

  const readSelection = (): void => {
    const input = inputRef.current
    if (input === null) return
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? start
    setSelection(before => (before[0] === start && before[1] === end ? before : [start, end]))
  }

  const onChange = (value: string): void => {
    setText(value)
    readSelection()
    if (value === '') browserTabGateway.stopFind(tabId).catch(warn)
    else search(value, true, true)
  }

  const close = (): void => {
    browserTabGateway.stopFind(tabId).catch(warn)
    onClose()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      search(text, !event.shiftKey, false)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }

  const count = empty ? '' : findCount(result)
  const noMatch = !empty && result !== undefined && result.total === 0
  // Same visible wording as the previews' SearchBar ("No results" at zero).
  const shownCount = noMatch ? 'No results' : count
  const stepTitle = (name: string, key: string): string => (empty ? 'Type to find' : `${name} (${key})`)

  // A press on the layer's copy of the bar: main has given this window the keys back first.
  const onLayerPress = (control: FindControl): void => {
    if (control === 'field') inputRef.current?.focus()
    else if (control === 'close') close()
    else if (control === 'next' || control === 'previous') search(text, control === 'next', false)
  }
  const place = useFindLayer({
    barRef,
    state: { text, selection: [selection[0], selection[1]], placeholder: PLACEHOLDER, toggles: NO_TOGGLES, count: shownCount, canStep: !empty, focus },
    pageLive,
    enabled: onScreen,
    pageInDom: browserPageInDom(tabId),
    onPress: onLayerPress
  })
  usePagePointerGuard(barRef, onScreen ? 'open' : null)
  const onBarFocus = (event: FocusEvent<HTMLDivElement>): void => setFocus(controlOf(event.target))

  // UAT (owner, 2026-12-16): one find bar everywhere – the previews' SearchBar
  // look (Search/SearchBar.css) at the page's top-right corner. `over`: laid
  // over the page, which keeps its place (the find layer draws it above the
  // live page). `band`: in a strip the page sits below.
  return (
    <div className={`erf-brw-find erf-brw-find--${place}`} data-find-place={place} data-testid={BROWSER_TEST_IDS.FIND_ROW}>
      {/* Above a `<webview>` page the bar is portalled over the page host; in place on the native engine. */}
      <OverPage tabId={tabId} frameClassName={`erf-brw-find--${place}`}>
        <div ref={barRef} className="search-bar" data-brw-find={tabId} role="search" aria-label="Find in page" onFocus={onBarFocus} onBlur={() => setFocus(null)}>
          <input
            ref={inputRef}
            type="search"
            className="search-input erf-brw-find__input"
            aria-label="Find in page"
            placeholder={PLACEHOLDER}
            maxLength={BROWSER_FIND_MAX_CHARS}
            spellCheck={false}
            value={text}
            data-find-control="field"
            onChange={event => onChange(event.target.value)}
            onSelect={readSelection}
            onKeyDown={onKeyDown}
          />
          <span className="search-match-count" aria-hidden="true">
            {shownCount}
          </span>
          <div className="search-navigation">
            <button
              type="button"
              className="search-nav-btn"
              aria-label="Previous match"
              data-find-control="previous"
              title={stepTitle('Previous match', 'Shift+Enter')}
              aria-disabled={empty ? true : undefined}
              onClick={() => search(text, false, false)}
            >
              <ChevronUp {...ICON} />
            </button>
            <button
              type="button"
              className="search-nav-btn"
              aria-label="Next match"
              data-find-control="next"
              title={stepTitle('Next match', 'Enter')}
              aria-disabled={empty ? true : undefined}
              onClick={() => search(text, true, false)}
            >
              <ChevronDown {...ICON} />
            </button>
          </div>
          <button type="button" className="search-close-btn" aria-label="Close find" data-find-control="close" title="Close find (Esc)" onClick={close}>
            <X {...ICON} />
          </button>
        </div>
      </OverPage>
    </div>
  )
}
