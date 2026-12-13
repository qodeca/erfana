// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Select-mode shortcut, Cmd+E on macOS and Ctrl+E elsewhere: one rule for
 * both processes and all three tabs (#507 "Keys"; plan D16), like
 * `commentModeKey.ts` for the older Cmd/Ctrl+Alt+M chord.
 *
 * Main matches it in the HTML preview page's `before-input-event`
 * (`previewInputForward.ts`); the renderer on the preview chrome and in the
 * Markdown preview. The built-in browser matches the same press as its
 * `pick` key (`browser/browserKeys.ts`); a test holds the two in step.
 *
 * - The TYPED key `e` with exactly the primary modifier – Cmd on macOS,
 *   Ctrl elsewhere – and neither the other of the two, nor Alt, nor Shift.
 *   Alt must be up, so an AltGr (Ctrl+Alt) character never triggers it.
 * - The physical `KeyE` stands in only when the layout types no printable
 *   ASCII character on that key (Cyrillic `у`), so a layout that puts `e`
 *   elsewhere (AZERTY's `KeyW`) keeps its own letter, and a layout that types
 *   another ASCII letter on `KeyE` is never Cmd/Ctrl+E.
 * - A press only (`keyDown` or `rawKeyDown`), and never while an input
 *   method composes.
 *
 * Nothing here reads the platform; callers pass `mac`
 * (`process.platform === 'darwin'` in main, `isMacOS()` in the renderer).
 */

/** The typed key, and the physical key that stands in for it. */
export const SELECT_MODE_KEY = Object.freeze({ typed: 'e', code: 'KeyE' } as const)

/** A key press reduced to what the rule reads. Electron's `Input` already has this shape. */
export interface SelectModeKeyInput {
  /** `'keyDown'` (or `'rawKeyDown'`) for a press; anything else is ignored. */
  readonly type: string
  readonly key: string
  readonly code: string
  readonly meta: boolean
  readonly control: boolean
  readonly alt: boolean
  readonly shift: boolean
  readonly isComposing?: boolean
}

/** The slice of a DOM (or React) `KeyboardEvent` that {@link selectModeKeyFromDomEvent} reads. */
export interface DomSelectModeKeyLike {
  readonly type: string
  readonly key: string
  readonly code: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
  readonly isComposing?: boolean
}

/** Reduces a DOM `keydown` to the shape the rule reads. */
export function selectModeKeyFromDomEvent(event: DomSelectModeKeyLike): SelectModeKeyInput {
  return {
    type: event.type === 'keydown' ? 'keyDown' : event.type,
    key: event.key,
    code: event.code,
    meta: event.metaKey,
    control: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    isComposing: event.isComposing === true
  }
}

/** A single printable ASCII character: what a layout types for a letter or a punctuation key. */
function isPrintableAscii(key: string): boolean {
  return key.length === 1 && key >= ' ' && key <= '~'
}

/**
 * Whether a key press is the Select-mode shortcut.
 *
 * @param input - The key press.
 * @param mac - The platform is macOS.
 * @returns Whether it is Cmd+E (macOS) or Ctrl+E (elsewhere).
 *
 * @example
 * ```ts
 * matchSelectModeKey({ type: 'keyDown', key: 'e', code: 'KeyE', meta: true,
 *   control: false, alt: false, shift: false }, true) // true
 * ```
 */
export function matchSelectModeKey(input: SelectModeKeyInput, mac: boolean): boolean {
  if (input.type !== 'keyDown' && input.type !== 'rawKeyDown') return false
  if (input.isComposing === true || input.key === 'Process') return false
  const primary = mac ? input.meta : input.control
  const other = mac ? input.control : input.meta
  if (!primary || other || input.alt || input.shift) return false
  if (input.key.toLowerCase() === SELECT_MODE_KEY.typed) return true
  return input.code === SELECT_MODE_KEY.code && !isPrintableAscii(input.key)
}
