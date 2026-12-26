// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What counts as the reload key: Cmd+R / Ctrl+R, also with Shift. Who listens
 * for it, and why, is `hooks/usePreviewReloadKey.ts`.
 *
 * @module HtmlPreviewPanel/previewReloadKey
 */
import type { PreviewKeyEventLike } from './hooks'

/**
 * Whether a key press asks to reload the page.
 *
 * @param event - The key press
 * @param mac - The platform is macOS
 * @returns `true` for Cmd+R on macOS, Ctrl+R elsewhere, with or without Shift
 */
export function isPreviewReloadKey(event: PreviewKeyEventLike, mac: boolean): boolean {
  const primary = mac ? event.metaKey : event.ctrlKey
  const other = mac ? event.ctrlKey : event.metaKey
  return event.type === 'keydown' && primary && !other && !event.altKey && isLetterR(event)
}

/** The letter R; on a keyboard with no Latin letters, the key that holds R elsewhere, as the View menu reads it. */
function isLetterR({ key, code }: PreviewKeyEventLike): boolean {
  return key.toLowerCase() === 'r' || (code === 'KeyR' && !/^[a-z]$/i.test(key))
}
