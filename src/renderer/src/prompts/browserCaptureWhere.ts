// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The "where to look" block of a built-in browser prompt (owner UAT): the
 * page address, the element (tag, selector chain, selected text), its box in
 * the screenshot and the project file the page reported, in the prompt itself
 * so the agent knows the page and the element before it opens any file.
 *
 * The project file main confirmed exists is a checked fact: it goes on an
 * Erfana-written line above the fence when its path is a clean
 * project-relative path. Everything else is page-derived, so it goes in one
 * block fenced exactly like the HTML preview's (`htmlPreviewCapture.ts`): the
 * two note lines, a random per-send `ERFANA-UNTRUSTED` fence, page text
 * cleaned and escaped so it can neither open nor close a fence, single-line
 * fields folded and multi-line text indented so no page text can start a line
 * with an Erfana label (`untrustedText.ts`), and a Markdown code fence longer
 * than any backtick run inside.
 */
import { isCleanProjectRelativePath } from '../../../shared/browser/contextFile'
import type { CaptureWhere } from '../../../shared/ipc/browser-tab-schema'
import { newFenceToken } from './htmlPreviewCapture'
import { fenceUntrusted, pageBlockLines, pageLine } from './untrustedText'

/** The label of the Erfana-written line naming the source file main confirmed. */
export const CONFIRMED_SOURCE_LABEL = 'Source file (reported by the page, confirmed by Erfana to exist in this project)'

/** `path` or `path:line`, as main writes `where.source`. */
const SOURCE_WITH_LINE = /^(.*?)(?::([1-9]\d{0,8}))?$/s

/**
 * The confirmed source on an Erfana-written line, when its path is a clean project-relative path
 * (the context file's resolved-source rule); `null` when there is none or it is not clean.
 */
function confirmedSourceLine(source: string | null): string | null {
  if (source === null) return null
  const match = SOURCE_WITH_LINE.exec(source)
  const path = match?.[1] ?? ''
  if (!isCleanProjectRelativePath(path)) return null
  return `${CONFIRMED_SOURCE_LABEL}: ${path}${match?.[2] === undefined ? '' : `:${match[2]}`}`
}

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
 * The block for one send: the confirmed source file on an Erfana-written line
 * above the fence (when its path is clean), then inside the fence the
 * single-line page fields folded to one line each, the position, and last the
 * selected text with every continuation line indented.
 *
 * @param where - What main answered with the capture files.
 * @param token - The send's fence token; a fresh one by default.
 * @returns The checked line, the note lines and the fenced block, ready to insert as one value.
 * @throws Error when `token` is not 32 lowercase hex characters.
 */
export function buildBrowserCaptureWhere(where: CaptureWhere, token: string = newFenceToken()): string {
  const selectors = where.selectors.map(pageLine)
  const confirmed = confirmedSourceLine(where.source)
  const body = [
    `Page URL: ${pageLine(where.url)}`,
    ...(where.title.trim() === '' ? [] : [`Page title: ${pageLine(where.title)}`]),
    // Folded with its brackets: a tag such as `<<…>>` would otherwise make a fence line out of them.
    `Element: ${pageLine(`<${where.tag}>`)}`,
    ...(selectors.length === 0 ? [] : [`Selector chain (outermost frame or shadow host first): ${selectors.join(' › ')}`]),
    positionLine(where),
    ...(where.source === null || confirmed !== null ? [] : [`Source file reported by the page: ${pageLine(where.source)}`]),
    ...(where.selectedText === null ? [] : pageBlockLines('Selected text', where.selectedText))
  ].join('\n')
  return fenceUntrusted(body, token, confirmed === null ? [] : [confirmed])
}
