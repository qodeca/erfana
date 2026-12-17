// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The search bar over a NATIVE page (owner, 2026-12-16): the HTML preview's
 * page paints above the DOM, so its bar is mirrored to the window's find
 * layer, which draws it over the live page at the bar's own corner
 * (`useFindLayer.ts` – the browser tab's convention). The bar itself stays the
 * keyboard and screen-reader copy; this hook only reads its state for the
 * mirror and runs a press on the layer copy.
 *
 * A bar over DOM content (the editor, the Markdown preview) passes no
 * `nativePage`: it already floats over its content, and nothing here runs.
 */
import { useEffect, useState, type FocusEvent, type RefObject } from 'react'
import type { FindControl } from '../../../../shared/ipc/menu-layer-schema'
import { useFindLayer, type FindPlace } from './useFindLayer'

/** What a host whose content is a native page tells its search bar. */
export interface SearchBarNativePage {
  /** The page is drawn live now, so it covers the DOM bar. */
  readonly pageLive: boolean
  /** Where the bar is drawn: `band` means the host must make room above the page. */
  readonly onPlaceChange?: (place: FindPlace) => void
}

/** Options for {@link useSearchBarLayer}. */
export interface UseSearchBarLayerOptions {
  readonly nativePage: SearchBarNativePage | undefined
  readonly open: boolean
  readonly barRef: RefObject<HTMLElement | null>
  readonly inputRef: RefObject<HTMLInputElement | null>
  readonly query: string
  readonly placeholder: string
  readonly caseSensitive: boolean
  readonly wholeWord: boolean
  readonly wholeWordSupported: boolean
  readonly count: string
  readonly canStep: boolean
  /** Run a press on `control`; the field is focused here. */
  readonly onPress: (control: Exclude<FindControl, 'field'>) => void
}

const CONTROLS: readonly FindControl[] = ['field', 'case', 'word', 'previous', 'next', 'close']

/** The bar's control `target` is, from its `data-find-control`. */
function controlOf(target: EventTarget): FindControl | null {
  const name = target instanceof HTMLElement ? target.dataset.findControl : undefined
  return CONTROLS.find(control => control === name) ?? null
}

/** The bar's handlers that feed the mirror. */
export interface SearchBarLayerHandlers {
  readonly onFocus: (event: FocusEvent<HTMLElement>) => void
  readonly onBlur: () => void
  /** The field's selection or caret moved. */
  readonly onSelect: () => void
}

/**
 * Mirror the bar to the find layer while it is open over a native page.
 *
 * @param options - {@link UseSearchBarLayerOptions}
 * @returns The handlers the bar wires to its container and field
 */
export function useSearchBarLayer(options: UseSearchBarLayerOptions): SearchBarLayerHandlers {
  const { nativePage, open, barRef, inputRef, query, onPress } = options
  const [selection, setSelection] = useState<readonly [number, number]>([0, 0])
  const [focus, setFocus] = useState<FindControl | null>(null)

  const onSelect = (): void => {
    const input = inputRef.current
    if (input === null) return
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? start
    setSelection(before => (before[0] === start && before[1] === end ? before : [start, end]))
  }

  const place = useFindLayer({
    barRef,
    enabled: nativePage !== undefined && open,
    pageLive: nativePage?.pageLive ?? false,
    state: {
      text: query,
      // Typing puts the caret after the text before `select` reports it; never draw it past the end.
      selection: [Math.min(selection[0], query.length), Math.min(selection[1], query.length)],
      placeholder: options.placeholder,
      toggles: [
        { control: 'case', label: 'Aa', active: options.caseSensitive, disabled: false },
        { control: 'word', label: 'ab', active: options.wholeWord, disabled: !options.wholeWordSupported }
      ],
      count: options.count,
      canStep: options.canStep,
      focus
    },
    onPress: control => {
      if (control === 'field') inputRef.current?.focus()
      else onPress(control)
    }
  })

  const onPlaceChange = nativePage?.onPlaceChange
  useEffect(() => {
    onPlaceChange?.(place)
  }, [onPlaceChange, place])

  return {
    onFocus: event => setFocus(controlOf(event.target)),
    onBlur: () => setFocus(null),
    onSelect
  }
}
