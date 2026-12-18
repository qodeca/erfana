// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The violet Select-mode label's fit on a surface Erfana draws (#530 "The
 * violet label"; plan slice 8 step 1): the first of `selectLabelShortenings`'
 * forms that fits the room the label has, measured – never a fixed width –
 * with a canvas `measureText` in the label's own font, the UI font token.
 *
 * The room is the label's container width less its gutter and its padding.
 * The label's CSS names the gutter as `--erf-select-label-gutter` and caps
 * itself at `calc(100% - var(--erf-select-label-gutter))`, so the measure and
 * the cap read one value.
 *
 * Measured again when the forms change, when the container is resized and
 * once the document's fonts are ready (a glyph measured in a fallback font has
 * another width).
 *
 * @module hooks/useSelectLabelFit
 */
import { useEffect, useMemo, useState } from 'react'
import { fitSelectLabel } from '../../../shared/selectMode/selectModeCopy'

/** Kept free at the end, so sub-pixel rounding never clips the last character. */
const SAFETY_PX = 1

/** The label's own custom property: what it keeps free of its container. */
export const SELECT_LABEL_GUTTER_PROPERTY = '--erf-select-label-gutter'

/** Text widths in `label`'s font; without a canvas, one font size per character (wider than any glyph). */
function measurerFor(label: HTMLElement): (text: string) => number {
  const style = getComputedStyle(label)
  const ctx = document.createElement('canvas').getContext('2d')
  if (ctx === null) {
    const size = parseFloat(style.fontSize) || 16
    return text => [...text].length * size
  }
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  return text => {
    ctx.font = font
    return ctx.measureText(text).width
  }
}

/** The text room `label` has in its container, in CSS px; `null` before layout (no width yet). */
export function selectLabelRoom(label: HTMLElement): number | null {
  const container = label.parentElement
  if (container === null || container.clientWidth <= 0) return null
  const style = getComputedStyle(label)
  const gutter = parseFloat(style.getPropertyValue(SELECT_LABEL_GUTTER_PROPERTY)) || 0
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
  return container.clientWidth - gutter - padding - SAFETY_PX
}

/**
 * The label text to draw.
 *
 * @param forms - `selectLabelShortenings`' list, longest first; empty for no label.
 * @param label - The label element, or `null` before it mounts.
 * @returns The first form that fits, the longest before the label is laid out, or `null` for no label.
 *
 * @example
 * ```tsx
 * const [label, setLabel] = useState<HTMLDivElement | null>(null)
 * const text = useSelectLabelFit(forms, label)
 * // {text !== null && <div ref={setLabel} className="erf-comment-host__tab">{text}</div>}
 * ```
 */
export function useSelectLabelFit(forms: readonly string[], label: HTMLElement | null): string | null {
  // Re-measure triggers: the container's resizes and the fonts' arrival. The width itself is read when measuring.
  const [resized, setResized] = useState(0)
  const [fontsReady, setFontsReady] = useState(0)
  const container = label?.parentElement ?? null

  useEffect(() => {
    let live = true
    void document.fonts?.ready.then(() => {
      if (live) setFontsReady(n => n + 1)
    })
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (container === null || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => setResized(n => n + 1))
    observer.observe(container)
    return () => observer.disconnect()
  }, [container])

  // The forms' words, not their array: a caller building a new list each render measures nothing new.
  const key = forms.join('\n')
  return useMemo(() => {
    const list = key === '' ? [] : key.split('\n')
    const room = label === null ? null : selectLabelRoom(label)
    if (room === null) return list[0] ?? null
    return fitSelectLabel(list, measurerFor(label as HTMLElement), room)
    // `resized` and `fontsReady` are the re-measure triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, label, resized, fontsReady])
}
