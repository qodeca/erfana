// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #614 criterion 1 on the real app: a script in the main window adds an `<iframe srcdoc>` and an empty `<iframe>`;
 * main's frame watch (`src/main/services/session/mainWindowFrameWatch.ts`) removes both before the `srcdoc`
 * document loads, so no script in it runs and no frame with the app's origin stays. Unit forms:
 * `mainWindowFrameWatch.test.ts` and `mainWindowFrameWatch.script.test.ts`.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/index'

/** Sub-frames of the window showing `page`, read in main. */
function subFrameCount(app: ElectronApplication, page: Page): Promise<number | null> {
  return app.evaluate(({ webContents }, url) => {
    const host = webContents.getAllWebContents().find((c) => c.getURL() === url)
    return host === undefined ? null : host.mainFrame.framesInSubtree.filter((f) => f !== host.mainFrame).length
  }, page.url())
}

test.describe('#614 the main window removes script-made sub-frames', () => {
  test('an srcdoc frame and an empty frame are both gone, and the srcdoc document never loaded', async ({ app, window: page }) => {
    expect(await subFrameCount(app, page)).toBe(0)

    await page.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { __s614: string[] }).__s614 = seen
      const srcdoc = document.createElement('iframe')
      srcdoc.id = 's614-srcdoc'
      srcdoc.srcdoc = '<p id="s614-marker">inside</p>'
      // A load of the srcdoc document would leave its marker readable from here, same origin.
      srcdoc.addEventListener('load', () => {
        if (srcdoc.contentDocument?.getElementById('s614-marker')) seen.push('srcdoc document loaded')
      })
      document.body.appendChild(srcdoc)
      const empty = document.createElement('iframe')
      empty.id = 's614-empty'
      document.body.appendChild(empty)
    })

    await expect
      .poll(() => page.evaluate(() => ['s614-srcdoc', 's614-empty'].filter((id) => document.getElementById(id) !== null)), {
        message: 'main removed both frames'
      })
      .toEqual([])
    await expect.poll(() => subFrameCount(app, page), { message: 'the main window has no sub-frame left' }).toBe(0)
    expect(await page.evaluate(() => (window as unknown as { __s614: string[] }).__s614)).toEqual([])
    // The app still works: the page is the app, untouched.
    expect(await page.evaluate(() => document.querySelectorAll('#root').length)).toBe(1)
  })
})
