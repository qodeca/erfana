// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Copy and Select all in the HTML preview's right-click menu (#463).
 *
 * The page runs in its own process, so this renderer cannot read what the
 * reader selected there: it asks main (`preview:copySelection`) to run the
 * page's own Copy command, and the text goes from the page straight to the
 * system clipboard. Nothing comes back but a flag.
 * Select all goes the same way (`preview:selectAll`).
 *
 * @module HtmlPreviewPanel/copyPageSelection
 */
import { previewGateway } from '../../../services/previewGateway'
import { logger } from '../../../utils/logger'

/** Send one edit command to a panel's page, logging a refusal or a failure. Never rejects. */
async function editPage(name: string, send: () => Promise<{ readonly ok: boolean }>): Promise<boolean> {
  try {
    const { ok } = await send()
    if (!ok) logger.warn(`HTML preview ${name} refused: no live page for this panel`)
    return ok
  } catch (error) {
    logger.error(`HTML preview ${name} failed`, error instanceof Error ? error : undefined)
    return false
  }
}

/**
 * Copy the text selected in a panel's page to the system clipboard.
 *
 * Never rejects. A refusal – the page closed or was suspended between the
 * right-click and the click on the item – and a failed invoke are logged; the
 * panel id is not, because it is derived from the file's path.
 *
 * @param panelId - The preview panel whose page holds the selection.
 * @returns Whether main ran the page's Copy command.
 */
export function copyPageSelection(panelId: string): Promise<boolean> {
  return editPage('copy', () => previewGateway.copySelection(panelId))
}

/**
 * Select all of a panel's page. Never rejects, as {@link copyPageSelection}.
 *
 * @param panelId - The preview panel whose page to select.
 * @returns Whether main ran the page's Select all command.
 */
export function selectAllOfPage(panelId: string): Promise<boolean> {
  return editPage('select all', () => previewGateway.selectAll(panelId))
}
