// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser status bar (#508; design docs/designs/select-mode/README.md
 * § Browser status bar; QG-4b M9–M11): the strip under the page that holds
 * the Select label, a note, the hover label, Page paused, waiting site
 * requests, the width preset, scale, Width only, zoom and pop-up blocked.
 *
 * - At 1280, 400 and 360 px with an element of a long class list under the
 *   pointer, no item cuts a word and the bar never overflows: the narrow steps
 *   drop and shorten items whole (measured, so the check is the layout's).
 * - The bar has no live role: hovering, a width change and a zoom change say
 *   nothing; what Select mode says goes to the tab's one polite region.
 * - Its buttons are one F6 stop after the page; Enter on zoom resets it.
 *
 * Condition-based waits only. Screenshots go under
 * `test-results/browser-status-bar/` for the visual check (not committed).
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { MOD, PickFlow, PICK_WAIT_MS } from './pages/browser-pick-flow.page'
import { ANNOUNCE_ON } from '../src/shared/selectMode/selectModeCopy'

const SCREENSHOT_DIR = path.join(__dirname, '..', 'test-results', 'browser-status-bar')
const LONG_CLASSES = '[data-testid="long-classes"]'

async function shot(window: Page, name: string): Promise<void> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
  await window.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`) })
}

/** Every status item that cuts its content, and whether the bar itself overflows. */
async function cuts(bar: Locator): Promise<{ items: string[]; bar: boolean }> {
  return bar.evaluate((root) => ({
    items: [...root.querySelectorAll<HTMLElement>('[data-status-item]')]
      .filter((item) => item.scrollWidth > item.clientWidth + 0.5 || item.getBoundingClientRect().right > root.getBoundingClientRect().right + 0.5)
      .map((item) => item.dataset.statusItem ?? ''),
    bar: root.scrollWidth > root.clientWidth + 0.5
  }))
}

/** Start logging every text the tab's polite region takes. */
async function recordAnnouncer(flow: PickFlow): Promise<void> {
  await flow.announcer.evaluate((region) => {
    const w = window as unknown as { __announced?: string[] }
    w.__announced = []
    new MutationObserver(() => {
      const text = (region.textContent ?? '').trim()
      if (text !== '') w.__announced?.push(text)
    }).observe(region, { subtree: true, childList: true, characterData: true })
  })
}

async function announced(flow: PickFlow): Promise<string[]> {
  return flow.window.evaluate(() => (window as unknown as { __announced?: string[] }).__announced ?? [])
}

test.describe('built-in browser status bar (#508)', () => {
  test.use({ needsOsFocus: true })

  test('at 1280, 400 and 360 px with a long class list under the pointer no status item cuts a word', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await flow.panel.dismissHostRows()
    await flow.pickButton.click()
    await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'true')
    const driver = await flow.driver()
    await driver.hoverSelector(LONG_CLASSES, 'div.alpha-component-wrapper')
    const hover = flow.statusItem('hover')

    for (const width of [1280, 400, 360]) {
      await flow.setTabWidth(width)
      await expect(flow.statusItem('select'), `the Select label at ${width} px`).toBeVisible({ timeout: PICK_WAIT_MS })
      await expect.poll(() => cuts(flow.status), { timeout: PICK_WAIT_MS, message: `nothing cut at ${width} px` }).toEqual({ items: [], bar: false })
      // The hover label keeps its tag and size whenever it shows; it sheds whole classes, never characters. The label
      // itself is the element's name cut to 40 characters (025-FR-026, the label the status slot echoes – 025-AC-026),
      // so the bar shows that name or a whole-class prefix of it.
      if ((await hover.count()) > 0) {
        const text = (await hover.textContent()) ?? ''
        expect(text, `hover label at ${width} px`).toMatch(/^div(\.[\w-]+)* \d+ × \d+$/)
        const shown = text.replace(/ \d+ × \d+$/, '')
        const name = [...'div.alpha-component-wrapper.beta-layout-container.gamma-visual-style'].slice(0, 40).join('')
        const forms = name.split('.').map((_, i, parts) => parts.slice(0, i + 1).join('.'))
        expect(forms, `hover label at ${width} px sheds whole classes of "${name}"`).toContain(shown)
      }
      await shot(windowWithTestProject, `status-bar-${width}`)
    }
    // At 360 px the bar has taken steps (data-fit-level > 0), and at 1280 it had none to take.
    expect(Number(await flow.status.getAttribute('data-fit-level'))).toBeGreaterThan(0)
  })

  test('the status bar says nothing: hover, width and zoom changes reach no live region; Select mode is said once in the polite region', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await expect(flow.status).not.toHaveAttribute('aria-live')
    await expect(flow.status.locator('[aria-live], [role="status"], [role="log"], [role="alert"]')).toHaveCount(0)
    await recordAnnouncer(flow)

    await flow.pickButton.click()
    await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'true')
    const driver = await flow.driver()
    await driver.hoverSelector(LONG_CLASSES, 'div.alpha-component-wrapper')
    await driver.hoverSelector('#save-label', 'span#save-label ')
    await expect(flow.statusItem('hover')).toContainText('span#save-label')
    const page = await flow.panel.page()
    await page.key('=', [MOD])
    await flow.panel.waitForState({ zoomPercent: 110 })
    await expect(flow.statusItem('zoom')).toHaveText('110%')
    await page.key('0', [MOD])
    await flow.panel.waitForState({ zoomPercent: 100 })

    await expect.poll(() => announced(flow), { timeout: PICK_WAIT_MS }).toEqual([ANNOUNCE_ON])
    const log = await announced(flow)
    for (const said of log) {
      expect(said).not.toMatch(/×|%|zoom|alpha-component/i)
    }
  })

  test('the zoom button is the F6 stop after the page; Enter resets the zoom and focus goes to the address bar', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await flow.panel.dismissHostRows()
    const page = await flow.panel.page()
    await page.clickSelector('h1')
    await page.key('=', [MOD])
    await flow.panel.waitForState({ zoomPercent: 110 })
    const zoom = flow.status.getByRole('button', { name: '110% zoom, reset to 100%' })
    await expect(zoom).toBeVisible()
    await expect(flow.status.getByRole('toolbar', { name: 'Browser status' })).toBeVisible()

    await page.key('F6')
    await expect(zoom).toBeFocused()
    await shot(windowWithTestProject, 'status-bar-zoom-focused')
    await windowWithTestProject.keyboard.press('Enter')
    await flow.panel.waitForState({ zoomPercent: 100 })
    await expect(zoom).toHaveCount(0)
    // The focused button went: focus goes to the address bar, never the page body.
    await expect(flow.panel.addressBar).toBeFocused()
  })
})
