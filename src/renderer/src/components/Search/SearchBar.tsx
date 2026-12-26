// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { ChevronUp, ChevronDown, X } from 'lucide-react'
import type { SearchProvider } from '../../providers/search'
import { useSearchStore, type SearchOptions } from '../../stores/useSearchStore'
import { TEST_IDS } from '../../constants/testids'
import { isMacOS } from '../../utils/platform'
import { formatShortcut } from '../../utils/shortcutLabel'
import { useSearchBarLayer, type SearchBarNativePage } from './useSearchBarLayer'
import './SearchBar.css'

/** Debounce delay for search execution in milliseconds */
const SEARCH_DEBOUNCE_MS = 100

/** Focus delay to ensure component is mounted */
const FOCUS_DELAY_MS = 10

/** A debounced function with a `cancel` for discarding a pending call. */
type Debounced<TArgs extends unknown[]> = ((...args: TArgs) => void) & {
  cancel: () => void
}

/**
 * Creates a debounced function that delays execution until after
 * the specified wait time has elapsed since the last call.
 *
 * The returned function exposes `cancel()` to drop a pending call – callers
 * must invoke it on unmount, otherwise a late callback applies search results
 * after the search bar is gone (the store is global, so the stale write would
 * land on whatever is mounted next).
 */
function debounce<T extends (...args: Parameters<T>) => void>(
  fn: T,
  delay: number
): Debounced<Parameters<T>> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null

  const debounced = (...args: Parameters<T>): void => {
    if (timeoutId) {
      clearTimeout(timeoutId)
    }
    timeoutId = setTimeout(() => {
      fn(...args)
    }, delay)
  }

  debounced.cancel = (): void => {
    if (timeoutId) {
      clearTimeout(timeoutId)
      timeoutId = null
    }
  }

  return debounced
}

interface SearchBarProps {
  provider: SearchProvider | null
  /**
   * The content under the bar is a native page (the HTML preview), which
   * paints above the DOM: the bar is then mirrored to the window's find layer
   * so it shows over the live page (`useSearchBarLayer.ts`). Leave it out for
   * DOM content.
   */
  nativePage?: SearchBarNativePage
}

const PLACEHOLDER = 'Search...'

/**
 * SearchBar - Unified search overlay component for editor and preview panes.
 *
 * Features:
 * - Debounced search execution (100ms)
 * - Keyboard navigation (Enter=next, Shift+Enter=previous, Escape=close)
 * - Case sensitivity and whole word toggles
 * - Match count display
 * - Focus trap for Tab key
 * - Auto-focus on mount
 * - Accessible with ARIA labels and live regions
 */
export function SearchBar({ provider, nativePage }: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const {
    isOpen,
    query,
    options,
    matches,
    currentIndex,
    count,
    capabilities,
    navToken,
    navDirection,
    closeSearch,
    updateQuery,
    updateOptions,
    nextMatch,
    previousMatch,
    setMatches,
    setCount,
    setCapabilities,
    restoreFocus
  } = useSearchStore()

  // (X15b) Track the navToken we last acted on so the count-only nav effect does
  // NOT fire on mount (navToken 0) or on a provider-identity change — only on a
  // genuine user next/prev, which increments the token.
  const lastHandledNavToken = useRef(useSearchStore.getState().navToken)

  // Create debounced search function with error handling (NFR-006)
  const debouncedSearch = useMemo(
    () =>
      debounce(async (q: string, opts: SearchOptions) => {
        if (!provider) return
        try {
          const results = await provider.search(q, opts)
          // Closed, cleared or typed on meanwhile: these are results of other words
          const wanted = useSearchStore.getState().query
          if (wanted === q) setMatches(results)
          else if (wanted === '') provider.clearHighlights()
        } catch {
          // Graceful degradation: log and clear matches (per NFR-006)
          setMatches([])
        }
      }, SEARCH_DEBOUNCE_MS),
    [provider, setMatches]
  )

  // Execute search when query or options change
  useEffect(() => {
    if (query && provider) {
      debouncedSearch(query, options)
    } else if (!query && provider) {
      // Clear matches when query is empty, and drop the search still waiting for the last words
      debouncedSearch.cancel()
      setMatches([])
      provider.clearHighlights()
    }
  }, [query, options, provider, debouncedSearch, setMatches])

  // Drop any pending debounced search on unmount (or when the debounced
  // function is recreated) so a late result cannot write to the global store
  useEffect(() => () => debouncedSearch.cancel(), [debouncedSearch])

  // Sync the active provider's capabilities into the store. The store branches
  // on these (setMatches count derivation, next/prev), and SearchBar reads them
  // for the label/nav/whole-word UI. A null provider keeps full defaults.
  useEffect(() => {
    setCapabilities(
      provider ? provider.capabilities : { randomAccess: true, matchList: true, wholeWord: true }
    )
  }, [provider, setCapabilities])

  // Count-only providers push their totals asynchronously; forward them to the
  // store so the label can render "N of M" without a match list.
  useEffect(() => {
    if (!provider?.onCountChange) return undefined
    return provider.onCountChange(setCount)
  }, [provider, setCount])

  // Navigate when currentIndex changes — FULL-MATCH providers only. Count-only
  // providers keep currentIndex pinned at 0 and navigate via the navToken effect
  // below; guarding here is what stops a naive rewrite from freezing Monaco's
  // "N of M" label. Pass focusEditor: false so Monaco does not steal input focus.
  useEffect(() => {
    if (matches.length > 0 && provider && provider.capabilities.randomAccess) {
      provider.navigateTo?.(currentIndex, { focusEditor: false })
      provider.updateCurrentMatch?.(currentIndex)
    }
  }, [currentIndex, matches, provider])

  // Relative navigation for count-only providers. Issues `navToken - lastHandled`
  // steps in navDirection, so it never fires on mount (token starts at the ref's
  // value) or on a provider swap (steps <= 0), only on a real next/prev.
  useEffect(() => {
    if (!provider || provider.capabilities.randomAccess) return
    const steps = navToken - lastHandledNavToken.current
    if (steps <= 0) {
      lastHandledNavToken.current = navToken
      return
    }
    for (let i = 0; i < steps; i++) {
      if (navDirection === 'next') {
        provider.nextMatch?.()
      } else {
        provider.previousMatch?.()
      }
    }
    lastHandledNavToken.current = navToken
  }, [navToken, navDirection, provider])

  // Auto-focus input on mount
  useEffect(() => {
    if (!isOpen) return undefined

    const timer = setTimeout(() => {
      inputRef.current?.focus()
      // Select all text for easy replacement
      inputRef.current?.select()
    }, FOCUS_DELAY_MS)

    return () => clearTimeout(timer)
  }, [isOpen])

  // Handle close with cleanup
  const handleClose = useCallback(() => {
    provider?.clearHighlights()
    closeSearch()
    restoreFocus()
  }, [provider, closeSearch, restoreFocus])

  // The two option buttons answer to a platform shortcut, matching their
  // tooltips: Cmd+Option+C / Cmd+Option+W on macOS, Alt+C / Alt+W elsewhere.
  // macOS takes the Cmd chord so a bare Option+C is left to the keyboard layout
  // (a Polish user types ć with it); Windows and Linux exclude Cmd and Ctrl so
  // AltGr (reported as Ctrl+Alt) still types ć there. The keys match the
  // physical key (`event.code`), not `event.key`, because those chords do not
  // produce a plain 'c'/'w' character.
  const isMac = isMacOS()
  const caseShortcutLabel = formatShortcut('C', { mod: isMac, alt: true })
  const wordShortcutLabel = formatShortcut('W', { mod: isMac, alt: true })

  const handleOptionShortcut = useCallback(
    (e: React.KeyboardEvent): boolean => {
      const modifierHeld = isMac
        ? e.metaKey && e.altKey && !e.ctrlKey
        : e.altKey && !e.metaKey && !e.ctrlKey
      if (!modifierHeld) return false
      const option =
        e.code === 'KeyC' ? 'caseSensitive' : e.code === 'KeyW' ? 'wholeWord' : null
      if (!option) return false
      // Consume the chord even when it does not toggle — a key repeat, or whole
      // word where the view does not support it — so nothing is typed into the
      // input.
      e.preventDefault()
      if (e.repeat) return true
      if (option === 'wholeWord' && !capabilities.wholeWord) return true
      // Read current state directly from store to avoid stale closure
      const currentOptions = useSearchStore.getState().options
      updateOptions({ [option]: !currentOptions[option] })
      return true
    },
    [isMac, capabilities.wholeWord, updateOptions]
  )

  // Keyboard handlers for input
  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (handleOptionShortcut(e)) {
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        handleClose()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        if (e.shiftKey) {
          previousMatch()
        } else {
          nextMatch()
        }
      }
    },
    [handleClose, nextMatch, previousMatch, handleOptionShortcut]
  )

  // Stop all keyboard events from bubbling to Monaco editor
  // This prevents Monaco from capturing keystrokes and triggering intellisense
  const stopPropagation = useCallback((e: React.KeyboardEvent | React.MouseEvent) => {
    e.stopPropagation()
  }, [])

  // Keep keystrokes from reaching Monaco, but do NOT trap Tab: the find bar is
  // NON-modal chrome, so Tab must move focus onward like anywhere else (Escape
  // still closes it). Trapping Tab here was an unexpected focus-order constraint
  // (WCAG 2.2 SC 2.4.3).
  const handleContainerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      // The input stops propagation, so this only runs for the bar's own chrome
      // (the toggle buttons, or the container itself).
      handleOptionShortcut(e)
      // Only stop for keys Monaco might capture (not Space, which triggers button clicks).
      if (e.key !== ' ') {
        e.stopPropagation()
      }
    },
    [handleOptionShortcut]
  )

  // Handle toggle button Enter key (Space is handled natively by button click)
  const handleToggleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, type: 'caseSensitive' | 'wholeWord') => {
      if (e.key === 'Enter') {
        e.preventDefault()
        // Read current state directly from store to avoid stale closure
        const currentOptions = useSearchStore.getState().options
        updateOptions({ [type]: !currentOptions[type] })
      }
      // Space handled by native button click - do not duplicate
    },
    [updateOptions]
  )

  // Label source depends on the provider shape:
  // - matchList providers own the list, so read it directly (currentIndex+1 of
  //   matches.length) — reading count.activeOrdinal here would freeze Monaco at
  //   "1 of N" because nextMatch never writes count.
  // - count-only providers have no list; read the pushed count.
  const total = capabilities.matchList ? matches.length : count.total
  const ordinal = capabilities.matchList ? currentIndex + 1 : count.activeOrdinal
  const hasMatches = total > 0
  const matchCountText = hasMatches ? `${ordinal} of ${total}` : query ? 'No results' : ''

  // Over a native page the bar is mirrored to the find layer; a press on that copy runs here.
  const layer = useSearchBarLayer({
    nativePage,
    open: isOpen,
    barRef: containerRef,
    inputRef,
    query,
    placeholder: PLACEHOLDER,
    caseSensitive: options.caseSensitive,
    wholeWord: options.wholeWord,
    wholeWordSupported: capabilities.wholeWord,
    count: matchCountText,
    canStep: hasMatches,
    onPress: (control) => {
      const current = useSearchStore.getState().options
      if (control === 'close') handleClose()
      else if (control === 'case') updateOptions({ caseSensitive: !current.caseSensitive })
      else if (control === 'word' && capabilities.wholeWord) updateOptions({ wholeWord: !current.wholeWord })
      else if (control === 'next' && hasMatches) nextMatch()
      else if (control === 'previous' && hasMatches) previousMatch()
    }
  })

  if (!isOpen) return null

  return (
    <div
      ref={containerRef}
      className="search-bar"
      role="search"
      aria-label="Find in document"
      onKeyDown={handleContainerKeyDown}
      onClick={stopPropagation}
      onMouseDown={stopPropagation}
      onFocus={layer.onFocus}
      onBlur={layer.onBlur}
      data-testid={TEST_IDS.SEARCH_BAR}
    >
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => {
          updateQuery(e.target.value)
          layer.onSelect()
        }}
        onSelect={layer.onSelect}
        onKeyDown={(e) => {
          stopPropagation(e)
          handleInputKeyDown(e)
        }}
        placeholder={PLACEHOLDER}
        data-find-control="field"
        aria-label="Search in document"
        className="search-input"
        data-testid={TEST_IDS.SEARCH_BAR_INPUT}
      />

      <div className="search-toggles">
        <button
          type="button"
          className={`search-toggle-btn${options.caseSensitive ? ' active' : ''}`}
          onClick={() => updateOptions({ caseSensitive: !options.caseSensitive })}
          onKeyDown={(e) => handleToggleKeyDown(e, 'caseSensitive')}
          aria-pressed={options.caseSensitive}
          title={`Case sensitive (${caseShortcutLabel})`}
          data-find-control="case"
          data-testid={TEST_IDS.SEARCH_BAR_TOGGLE_CASE}
        >
          Aa
        </button>
        <button
          type="button"
          className={`search-toggle-btn${options.wholeWord ? ' active' : ''}`}
          onClick={() => updateOptions({ wholeWord: !options.wholeWord })}
          onKeyDown={(e) => handleToggleKeyDown(e, 'wholeWord')}
          aria-pressed={options.wholeWord}
          disabled={!capabilities.wholeWord}
          title={
            capabilities.wholeWord
              ? `Whole word (${wordShortcutLabel})`
              : 'Whole word (not supported by this view)'
          }
          data-find-control="word"
          data-testid={TEST_IDS.SEARCH_BAR_TOGGLE_WORD}
        >
          ab
        </button>
      </div>

      <span className="search-match-count" data-testid={TEST_IDS.SEARCH_BAR_COUNT}>
        {matchCountText}
      </span>

      <div className="search-navigation">
        <button
          type="button"
          className="search-nav-btn"
          onClick={previousMatch}
          disabled={!hasMatches}
          aria-label="Previous match (Shift+Enter)"
          data-find-control="previous"
          data-testid={TEST_IDS.SEARCH_BAR_BTN_PREV}
        >
          <ChevronUp size={16} />
        </button>
        <button
          type="button"
          className="search-nav-btn"
          onClick={nextMatch}
          disabled={!hasMatches}
          aria-label="Next match (Enter)"
          data-find-control="next"
          data-testid={TEST_IDS.SEARCH_BAR_BTN_NEXT}
        >
          <ChevronDown size={16} />
        </button>
      </div>

      <button
        type="button"
        className="search-close-btn"
        onClick={handleClose}
        aria-label="Close search (Escape)"
        data-find-control="close"
        data-testid={TEST_IDS.SEARCH_BAR_BTN_CLOSE}
      >
        <X size={16} />
      </button>
    </div>
  )
}
