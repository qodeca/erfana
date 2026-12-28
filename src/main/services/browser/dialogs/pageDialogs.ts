// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Page message boxes – `alert` and `confirm` – and the hang probe (spec 025,
 * 025-FR-058, 025-FR-056; ADR 0011 decision 7).
 *
 * Erfana answers them itself, as a row of the tab (`pageDialogRow.ts`) or a box
 * on the popup alone (`popups/popupDialogBox.ts`); both take the place of
 * Electron's internal `-run-dialog` listener. A CDP client cannot do that: the
 * commit-8 probe showed that Electron opens its own box even when the client
 * answers. CDP only tells the hang probe: with the `Page` domain on, the top
 * target reports `Page.javascriptDialogOpening` and `…Closed`, and the tab's
 * CDP session suspends the probe while a box waits (`cdp/BrowserCdpSession.ts`),
 * so a page that waits for the user is never reported as "not responding".
 */
import { logger } from '../../LoggingService'

/** The part of `BrowserCdpSession` this module uses. */
export interface DialogCdp {
  send(method: string, params?: unknown): Promise<unknown>
}

/**
 * Turn the `Page` domain on for `cdp`'s top target, so its dialog events
 * reach the hang probe. Never rejects; a refusal leaves the probe without
 * dialog awareness and is logged.
 */
export async function enablePageDialogEvents(cdp: DialogCdp): Promise<void> {
  try {
    await cdp.send('Page.enable')
  } catch (error) {
    logger.warn('Page dialog events could not be turned on', { error: error instanceof Error ? error.message : String(error) })
  }
}
