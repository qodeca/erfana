// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The "where to look" block of a built-in browser prompt (owner UAT): the
 * page address, the element (tag, selector chain, selected text), its box in
 * the screenshot and the project file the page reported, in the prompt itself
 * so the agent knows the page and the element before it opens any file.
 *
 * All of it is page-derived, so it goes in one block fenced exactly like the
 * HTML preview's (`htmlPreviewCapture.ts`): the two note lines, a random
 * per-send `ERFANA-UNTRUSTED` fence, page text cleaned and escaped so it can
 * neither open nor close a fence, and a Markdown code fence longer than any
 * backtick run inside.
 */
import { fenceClose, fenceOpen } from '../../../shared/browser/captureFiles'
import { UNTRUSTED_BLOCK_NOTE, codeFenceFor } from '../../../shared/browser/contextFile'
import type { CaptureWhere } from '../../../shared/ipc/browser-tab-schema'
import { cleanPageText, newFenceToken } from './htmlPreviewCapture'

/** The element's position as one line: its box in the screenshot, or why the screenshot has no outline. */
function positionLine(where: CaptureWhere): string {
  const viewport = `${where.viewport.width} × ${where.viewport.height}`
  if (where.box === null) return `Position: no box (the screenshot is ${viewport} CSS px)`
  const { x, y, width, height } = where.box
  const box = `x ${x}, y ${y}, ${width} × ${height} CSS px in a ${viewport} viewport`
  return where.outlined
    ? `Position: ${box} – outlined in the screenshot`
    : `Position: ${box} – off-screen or zero size, so not outlined in the screenshot`
}

/**
 * The fenced block for one send.
 *
 * @param where - What main answered with the capture files.
 * @param token - The send's fence token; a fresh one by default.
 * @returns The note lines and the fenced block, ready to insert as one value.
 * @throws Error when `token` is not 32 lowercase hex characters.
 */
export function buildBrowserCaptureWhere(where: CaptureWhere, token: string = newFenceToken()): string {
  if (!/^[0-9a-f]{32}$/.test(token)) throw new Error('fence token must be 32 lowercase hex characters')
  const selectors = where.selectors.map(cleanPageText)
  const body = [
    `Page URL: ${cleanPageText(where.url)}`,
    ...(where.title.trim() === '' ? [] : [`Page title: ${cleanPageText(where.title)}`]),
    `Element: <${cleanPageText(where.tag)}>`,
    ...(selectors.length === 0 ? [] : [`Selector chain (outermost frame or shadow host first): ${selectors.join(' › ')}`]),
    ...(where.selectedText === null ? [] : [`Selected text: ${cleanPageText(where.selectedText)}`]),
    positionLine(where),
    ...(where.source === null ? [] : [`Source file reported by the page: ${cleanPageText(where.source)}`])
  ].join('\n')
  const fence = codeFenceFor(body)
  return [...UNTRUSTED_BLOCK_NOTE, '', fenceOpen(token), `${fence}text`, body, fence, fenceClose(token)].join('\n')
}
