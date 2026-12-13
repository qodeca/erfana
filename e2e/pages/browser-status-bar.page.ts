// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The built-in browser's status bar (#508; design
 * docs/designs/select-mode/README.md § Browser status bar): the strip under
 * the page that holds the Select label, notes, the hover label, Page paused,
 * held site requests, the width preset, scale, Width only, zoom and the
 * pop-up-blocked button.
 *
 * The bar is plain text with no live role; its buttons form one
 * `role="toolbar"` named "Browser status" – one Tab or F6 stop while it holds
 * a button, none when it holds none (D14, QG-4b M10).
 *
 * ```ts
 * const bar = new BrowserStatusBarUi(panel)
 * await expect(bar.item('select')).toHaveText('Select mode · Esc to leave')
 * await bar.zoomButton().click()
 * ```
 *
 * Condition-based waits only.
 */
import type { Locator } from '@playwright/test'
import { BROWSER_TEST_IDS } from '../../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import type { BrowserPanelUi } from './browser-tab-ui.page'

/** The items the bar can show, by their `data-status-item` id. */
export type StatusItemId = 'select' | 'note' | 'hover' | 'capture' | 'held' | 'preset' | 'scale' | 'widthOnly' | 'zoom' | 'popup'

export class BrowserStatusBarUi {
  constructor(private readonly panel: BrowserPanelUi) {}

  /** The bar itself. */
  get root(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)
  }

  /** One item, by its id. */
  item(id: StatusItemId): Locator {
    return this.root.locator(`[data-status-item="${id}"]`)
  }

  /** The cluster of the bar's buttons: `role="toolbar"`, "Browser status". */
  get cluster(): Locator {
    return this.root.getByRole('toolbar', { name: 'Browser status' })
  }

  /** The zoom button, shown only away from 100 % ("{n}% zoom, reset to 100%"). */
  zoomButton(): Locator {
    return this.root.getByRole('button', { name: /% zoom, reset to 100%$/ })
  }

  /** The pop-up-blocked button, shown only after a pop-up was blocked. */
  popupButton(): Locator {
    return this.root.getByRole('button', { name: /^Pop-up blocked/ })
  }

  /** How many narrow steps the bar has taken to fit (`data-fit-level`, 0 at full width). */
  async fitLevel(): Promise<number> {
    return Number((await this.root.getAttribute('data-fit-level')) ?? '0')
  }

  /** Every item that cuts its content or runs past the bar, and whether the bar overflows (#508 "Narrow tabs"). */
  async cuts(): Promise<{ items: string[]; bar: boolean }> {
    return this.root.evaluate((bar) => ({
      items: [...bar.querySelectorAll<HTMLElement>('[data-status-item]')]
        .filter((item) => item.scrollWidth > item.clientWidth + 0.5 || item.getBoundingClientRect().right > bar.getBoundingClientRect().right + 0.5)
        .map((item) => item.dataset.statusItem ?? ''),
      bar: bar.scrollWidth > bar.clientWidth + 0.5
    }))
  }
}
