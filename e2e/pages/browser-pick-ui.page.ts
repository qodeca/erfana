// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The built-in browser's Select mode and send UI (spec 025; #509): the pick
 * row, the Select menu (the shared context menu, drawn in the portal root)
 * and the prompt dialog over the page's still image – driven the way a user
 * drives them, through Erfana's DOM, by role and accessible name. There is
 * no target chooser: the prompt goes to the most recently focused terminal.
 *
 * The page's own pointer and keys go through {@link PickDriver} (main-side
 * input hooks): the native page is not part of Erfana's DOM. Condition-based
 * waits only.
 *
 * ```ts
 * const pick = new BrowserPickUi(panel, app)
 * await pick.pickButton.click()
 * await pick.confirm('#save-label', 'span#save-label ')
 * ```
 */
import { expect, type ElectronApplication, type Locator } from '@playwright/test'
import { BROWSER_TEST_IDS } from '../../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import type { BrowserPanelUi } from './browser-tab-ui.page'
import { PickDriver, PICK_WAIT_MS } from './browser-pick.page'

export class BrowserPickUi {
  constructor(
    readonly panel: BrowserPanelUi,
    private readonly app: ElectronApplication
  ) {}

  get row(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.PICK_ROW)
  }

  get pickButton(): Locator {
    return this.row.getByRole('button', { name: 'Select mode', exact: true })
  }

  /** The pick row's last control: the width preset (there is no target chooser, #509). */
  get lastControl(): Locator {
    return this.row.getByRole('button', { name: /^Page width: / })
  }

  /** The browser status bar under the page (#508): plain text, no live role – what Select mode says goes to {@link announcer}. */
  get status(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)
  }

  /** One item of the status bar, by its `data-status-item` id (select, note, hover, capture, held, preset, scale, widthOnly, zoom, popup). */
  statusItem(id: string): Locator {
    return this.status.locator(`[data-status-item="${id}"]`)
  }

  /** The toolbar: the navigation row and the pick row, one `role="toolbar"` and one Tab stop (#508). */
  get toolbar(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.TOOLBAR)
  }

  /** The tab's hidden polite region: what Select mode says (the only word after a send, plan D24). */
  get announcer(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.PICK_ANNOUNCER)
  }

  get still(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.STILL)
  }

  /** The Select menu: the shared context menu, drawn in the window's portal root (not inside the panel). */
  get actions(): Locator {
    return this.panel.window.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)
  }

  /** The prompt dialog, hosted non-modally inside the panel. */
  get dialog(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)
  }

  /** The menu's header: the element's label, "{name}, {size}". */
  get chip(): Locator {
    return this.actions.locator('.context-menu-header')
  }

  /**
   * An item of the Select menu. Pass the visible label ("Explain", "Ask…");
   * a bare dialog action name ("Ask") is matched with its ellipsis.
   */
  action(name: string): Locator {
    const label = name === 'Explain' || name.endsWith('…') ? name : `${name}…`
    return this.actions.getByRole('menuitem', { name: label, exact: true })
  }

  /** The pointer and keys inside the page. */
  async driver(): Promise<PickDriver> {
    return new PickDriver(this.app, this.panel.window, await this.panel.page())
  }

  /**
   * With pick mode on, hover `selector` (its box read again on each try, so a
   * layout shift cannot leave the pointer on a neighbour), press Return in the
   * page, and wait for the panel.
   */
  async confirm(selector: string, labelPrefix: string): Promise<void> {
    const driver = await this.driver()
    await expect.poll(async () => (await driver.state()).active, { timeout: PICK_WAIT_MS }).toBe(true)
    await driver.hoverSelector(selector, labelPrefix)
    await driver.key('Return')
    await expect(this.actions).toBeVisible({ timeout: PICK_WAIT_MS })
  }
}
