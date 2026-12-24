// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 the page never draws outside its area, read off the real screen (plan § 6;
 * 025-FR-012 fit, ADR 0011 decision 1): a one-colour page at Phone, and every
 * window shot taken while a preset change, a resize (height-driven fit), a
 * multi-step resize drag, a narrow (width-driven) fit, a reload, a crash
 * recovery and a pick capture run has no page pixel in the 4 DIP band around
 * the page area. The pick's still image lines up with the live page within
 * 1 screen px, at the panel's own fit and with the panel shrunk to about 0.5.
 *
 * Rotation in place (#499 addition): five Phone ↔ Phone landscape turns, each
 * shot across the turn, and one with DevTools open (placed only, sent at
 * DevTools' close – M-1), shot across the turn and the close, leave the band clean; the row fails "rotate window not sampled" unless a shot
 * overlapped a turn's window – from its sends (`lastRotateSentAt`) to the
 * verify that answered (`lastVerify.at`).
 *
 * macOS only: `screencapture -l` sees the native page view, which
 * `capturePage` of Erfana's window does not. Condition-based waits only.
 */
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabPage, PAGE_AREA } from './pages/browser-tab.page'
import { requestsSince, testHook, type BrowserPagePage } from './pages/browser-page.page'
import { applyPreset, deviceState, settleInPlace } from './pages/browser-device.page'
import { PickFlow, PICK_WAIT_MS } from './pages/browser-pick-flow.page'
import {
  canReadScreen,
  cssToDip,
  isMagenta,
  rectOf,
  spill,
  windowShot,
  type Rect
} from './pages/browser-device-input.page'

const WAIT_MS = 15_000

interface Placement {
  clip: Rect
  view: Rect
}
const placement = (app: ElectronApplication, tabId: string): Promise<Placement | null> =>
  testHook(app, 'page', 'placement', tabId)

/**
 * Shoot the window again and again while `action` runs, and twice after; every shot's band spill. The area is
 * read before and after each shot: a shot during which main moved the area (a resize drag in flight) cannot say
 * which area it shows, so it is not counted – one taken while the area held still is.
 */
async function spillDuring(
  app: ElectronApplication,
  tabId: string,
  action: () => Promise<unknown>
): Promise<number[]> {
  const spills: number[] = []
  let done = false
  const run = action().finally(() => {
    done = true
  })
  // While a still or the crashed page shows, the page view has no placement: the area last given counts.
  let clip = (await placement(app, tabId))!.clip
  const shoot = async (): Promise<void> => {
    const before = (await placement(app, tabId))?.clip ?? clip
    const shot = await windowShot(app, tabId)
    const after = (await placement(app, tabId))?.clip ?? before
    clip = after
    if (JSON.stringify(before) === JSON.stringify(after)) spills.push(spill(shot, after))
  }
  while (!done) await shoot()
  await run
  await shoot()
  await shoot()
  return spills
}

/** A counted shot's band spill and when it was taken (epoch ms – main's clock is the same OS clock, never advanced here). */
interface TimedSpill {
  readonly spill: number
  readonly start: number
  readonly end: number
}

/**
 * {@link spillDuring} for a change too quick to catch from behind: the shots start before `action` does and
 * run on, back to back, until it ends and twice after – each one timed.
 */
async function timedSpillAcross(app: ElectronApplication, tabId: string, action: () => Promise<unknown>): Promise<TimedSpill[]> {
  const shots: TimedSpill[] = []
  let clip = (await placement(app, tabId))!.clip
  const shoot = async (): Promise<void> => {
    const before = (await placement(app, tabId))?.clip ?? clip
    const start = Date.now()
    const shot = await windowShot(app, tabId)
    const end = Date.now()
    const after = (await placement(app, tabId))?.clip ?? before
    clip = after
    if (JSON.stringify(before) === JSON.stringify(after)) shots.push({ spill: spill(shot, after), start, end })
  }
  await shoot()
  let done = false
  const run = action().finally(() => {
    done = true
  })
  while (!done) await shoot()
  await run
  await shoot()
  await shoot()
  return shots
}

/** One rotation in place to `preset`, shot across; its shots and its window (sends to the verify that answered). */
async function shotRotation(
  browserTabs: BrowserTabPage,
  page: BrowserPagePage,
  preset: 'phone' | 'phoneLandscape'
): Promise<{ shots: TimedSpill[]; window: { sent: number; verified: number } }> {
  const app = browserTabs.app
  const turned = (await deviceState(app, page.tabId)).rotationsInPlace
  const shots = await timedSpillAcross(app, page.tabId, async () => {
    await browserTabs.choosePreset(page.tabId, preset)
    await settleInPlace(app, page.tabId, preset)
  })
  const state = await deviceState(app, page.tabId)
  expect(state.rotationsInPlace, `${preset}: turned in place`).toBe(turned + 1)
  return { shots, window: { sent: state.lastRotateSentAt!, verified: state.lastVerify!.at } }
}

/**
 * The page colour's extent on the screen along one row and one column of the view, window content DIP: its
 * middle ones, or (`nearEdges`) the ones 6 DIP inside its top and left edges – clear of a pick panel drawn
 * beside a small, shrunk device.
 */
async function magentaExtent(
  app: ElectronApplication,
  tabId: string,
  { clip, view }: Placement,
  lines: 'middle' | 'nearEdges' = 'middle'
): Promise<Rect> {
  const shot = await windowShot(app, tabId)
  const rowY = lines === 'middle' ? view.y + view.height / 2 : view.y + 6.5
  const colX = lines === 'middle' ? view.x + view.width / 2 : view.x + 6.5
  const xs: number[] = []
  const ys: number[] = []
  for (let x = clip.x - 8; x < clip.x + clip.width + 8; x++)
    if (isMagenta(shot.at({ x: x + 0.5, y: rowY }))) xs.push(x)
  for (let y = clip.y - 8; y < clip.y + clip.height + 8; y++)
    if (isMagenta(shot.at({ x: colX, y: y + 0.5 }))) ys.push(y)
  if (xs.length === 0 || ys.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  return {
    x: xs[0]!,
    y: ys[0]!,
    width: xs[xs.length - 1]! - xs[0]! + 1,
    height: ys[ys.length - 1]! - ys[0]! + 1
  }
}

function expectNear(
  got: Rect,
  want: Rect,
  where: string,
  keys: ReadonlyArray<keyof Rect> = ['x', 'y', 'width', 'height']
): void {
  for (const k of keys) {
    expect(
      Math.abs(got[k] - want[k]),
      `${where}: ${k} ${got[k]} vs ${want[k]}`
    ).toBeLessThanOrEqual(1)
  }
}

test.describe('#499 the page stays inside its area on the real screen', () => {
  test.skip(
    process.platform !== 'darwin',
    'Real-screen capture of the native page view is screencapture -l, macOS only'
  )
  test.use({ needsOsFocus: true })

  test('no page pixel in the 4 DIP band during a preset change, a resize, a reload and a crash recovery', async ({
    browserTabs,
    browserServers
  }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    test.skip(
      !(await canReadScreen(app, page.tabId)),
      'This process has no Screen Recording permission'
    )
    const url = browserServers.sites.static.url('/device/solid.html')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    const steps: Array<[string, () => Promise<unknown>]> = [
      ['preset change', () => applyPreset(browserTabs, page, 'phone')],
      [
        'resize',
        async () => {
          await browserTabs.moveTo(page.tabId, { ...PAGE_AREA, height: 420 })
          await expect
            .poll(async () => (await placement(app, page.tabId))?.clip.height, { timeout: WAIT_MS })
            .toBe(420)
        }
      ],
      [
        'resize drag',
        async () => {
          // Several bounds changes in a row, as a drag sends them, with no wait between: only the last one settles.
          const steps = [380, 440, 500, 560, 620, 680]
          for (const height of steps) await browserTabs.moveTo(page.tabId, { ...PAGE_AREA, height })
          await expect
            .poll(async () => (await placement(app, page.tabId))?.clip.height, { timeout: WAIT_MS })
            .toBe(steps.at(-1))
          await expect
            .poll(async () => (await deviceState(app, page.tabId)).sentScale, { timeout: WAIT_MS })
            .toBeCloseTo(Math.floor(844 * Math.min(1, 680 / 844)) / 844, 2)
        }
      ],
      [
        'narrow width',
        async () => {
          // Width-driven: 200 DIP across a 390 px device.
          await browserTabs.moveTo(page.tabId, { ...PAGE_AREA, width: 200 })
          await expect
            .poll(async () => (await placement(app, page.tabId))?.clip.width, { timeout: WAIT_MS })
            .toBe(200)
          await expect
            .poll(async () => (await deviceState(app, page.tabId)).sentScale, { timeout: WAIT_MS })
            .toBeCloseTo(200 / 390, 2)
        }
      ],
      [
        'reload',
        async () => {
          await browserTabs.history(page.tabId, 'reload')
          await page.waitForLoaded(url)
        }
      ],
      [
        'crash recovery',
        async () => {
          await testHook(app, 'page', 'crash', page.tabId)
          await browserTabs.waitForState(page.tabId, { erfanaPage: 'crashed' } as never)
          await browserTabs.history(page.tabId, 'reload')
          await page.waitForLoaded(url)
          await expect
            .poll(async () => (await deviceState(app, page.tabId)).applied, { timeout: WAIT_MS })
            .toBe('phone')
        }
      ]
    ]
    for (const [what, step] of steps) {
      const spills = await spillDuring(app, page.tabId, step)
      expect(spills.length, `${what}: shots taken`).toBeGreaterThanOrEqual(2)
      expect(
        Math.max(...spills),
        `${what}: page pixels in the band (per shot ${spills.join(', ')})`
      ).toBe(0)
    }

    // Five rotations in place (#499 addition): no page pixel in the band in any shot, and at least one shot, over
    // the five, overlapped a turn's window – the brief crop while the view is landscape-shaped and the page still
    // draws portrait.
    let sampled = 0
    for (let turn = 0; turn < 5; turn++) {
      const preset = turn % 2 === 0 ? 'phoneLandscape' : 'phone'
      const { shots, window } = await shotRotation(browserTabs, page, preset)
      expect(shots.length, `rotation ${turn + 1}: shots taken`).toBeGreaterThanOrEqual(3)
      expect(Math.max(...shots.map((s) => s.spill)), `rotation ${turn + 1}: page pixels in the band (per shot ${shots.map((s) => s.spill).join(', ')})`).toBe(0)
      sampled += shots.filter((s) => s.start <= window.verified && s.end >= window.sent).length
    }
    expect(sampled, 'rotate window not sampled').toBeGreaterThan(0)
  })

  test('a rotation with DevTools open (placed only, applied at the close) leaves the band clean and reloads nothing', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    test.skip(!(await canReadScreen(app, page.tabId)), 'This process has no Screen Recording permission')
    const run = `band-devtools-${Date.now()}`
    const url = browserServers.sites.static.url(`/device/solid.html?run=${run}`)
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    await testHook(app, 'device', 'devTools', page.tabId, true)
    await expect.poll(async () => (await deviceState(app, page.tabId)).devToolsOpen, { timeout: WAIT_MS, message: 'DevTools open' }).toBe(true)
    const since = Date.now()
    const before = await deviceState(app, page.tabId)
    // DevTools owns the page: the turn re-places the view and sends nothing (M-1).
    const turnShots = await timedSpillAcross(app, page.tabId, async () => {
      await browserTabs.choosePreset(page.tabId, 'phoneLandscape')
      await expect.poll(async () => (await deviceState(app, page.tabId)).applied, { timeout: WAIT_MS, message: 'Phone landscape applied' }).toBe('phoneLandscape')
    })
    const open = await deviceState(app, page.tabId)
    expect(open.metricsSent, 'no metrics sent while DevTools is open').toBe(before.metricsSent)
    expect(open.rotationsInPlace, 'no rotation sent while DevTools is open').toBe(before.rotationsInPlace)
    // Its close re-asserts the chosen profile and verifies it.
    const closeShots = await timedSpillAcross(app, page.tabId, async () => {
      await testHook(app, 'device', 'devTools', page.tabId, false)
      await expect
        .poll(async () => {
          const s = await deviceState(app, page.tabId)
          return !s.devToolsOpen && s.lastVerify !== null && s.lastVerify.generation === s.generation && s.lastVerify.match
        }, { timeout: WAIT_MS, message: 'DevTools closed and Phone landscape verified' })
        .toBe(true)
    })
    const shots = [...turnShots, ...closeShots]
    expect(Math.max(...shots.map((s) => s.spill)), `page pixels in the band (per shot ${shots.map((s) => s.spill).join(', ')})`).toBe(0)
    expect(requestsSince(browserServers.requests, since).filter((r) => r.path === `/device/solid.html?run=${run}`), 'no reload').toEqual([])
    expect(await page.eval<number[]>('[screen.width, screen.height]')).toEqual([844, 390])
    expect(await deviceState(app, page.tabId)).toMatchObject({ mechanism: 'device', deviceNote: null })
  })

  for (const shrunk of [false, true]) {
    test(`a pick capture at Phone${shrunk ? ', the panel shrunk to fit about 0.5' : ''}: no page pixel in the band, and the still lines up with the live page within 1 px`, async ({
      appWithTestProject,
      windowWithTestProject,
      browserServers
    }) => {
      const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
      await flow.load(browserServers.sites.static.url('/device/solid.html'))
      const page: BrowserPagePage = await flow.panel.page()
      test.skip(
        !(await canReadScreen(appWithTestProject, page.tabId)),
        'This process has no Screen Recording permission'
      )
      const tabs = new BrowserTabPage(appWithTestProject, windowWithTestProject)
      await tabs.installRecorder()
      await applyPreset(tabs, page, 'phone')
      if (shrunk) {
        // Height-driven: a page area about 430 px tall fits the 844 px device at about 0.51, with room beside it.
        const area = (await placement(appWithTestProject, page.tabId))!.clip.height
        await appWithTestProject.evaluate(async ({ BrowserWindow }, d) => {
          await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
          const win = BrowserWindow.getAllWindows()[0]!
          win.setMinimumSize(200, 200)
          const [w, h] = win.getSize()
          win.setSize(w!, h! - d)
        }, area - 430)
        await expect
          .poll(
            async () => (await deviceState(appWithTestProject, page.tabId)).answeredScale ?? 1,
            { timeout: WAIT_MS, message: 'shrunk to about 0.5' }
          )
          .toBeLessThan(0.55)
        expect((await deviceState(appWithTestProject, page.tabId)).answeredScale).toBeGreaterThan(
          0.45
        )
        // The resize moved the page under the pointer: let the click guard's window pass (025-FR-048).
        await flow.passClickWindows()
      }
      // A small target in the middle, so the pick outline stays clear of the page's edges.
      await page.eval(
        `(() => { const d = document.createElement('div'); d.id = 'pick-me'; d.style.cssText = 'position:fixed;left:150px;top:400px;width:90px;height:40px;background:#fff'; document.body.append(d); return true })()`
      )
      // While the still shows, the page view is hidden and has no placement: the live one is the reference.
      // The lines 6 DIP inside the top and left edges: the middle ones run into the Select menu drawn over the page.
      const lines = 'nearEdges'
      const before = (await placement(appWithTestProject, page.tabId))!
      const extent = await magentaExtent(appWithTestProject, page.tabId, before, lines)
      const element = await windowWithTestProject.locator('#erf-page-host [data-shown="true"] webview').evaluate((e) => `${JSON.stringify(e.getBoundingClientRect())}, style "${e.getAttribute('style')}"`)
      expectNear(extent, before.view, `the live page fills its view (element ${element}; main ${JSON.stringify(before)})`)
      await flow.pickKey()
      await flow.waitForActive(true)
      // Select mode's row above the page makes the page area shorter, so the device page is placed again, smaller:
      // the reference is the live page as Select mode shows it, once it fills its new view. Shrunk, the device page
      // reaches the bottom of its area, where Select mode's frame line covers its last 2 DIP: its height is not compared.
      const keys: ReadonlyArray<keyof Rect> = shrunk ? ['x', 'y', 'width'] : ['x', 'y', 'width', 'height']
      let placed = before
      let live: Rect = { x: 0, y: 0, width: 0, height: 0 }
      await expect
        .poll(
          async () => {
            placed = (await placement(appWithTestProject, page.tabId))!
            live = await magentaExtent(appWithTestProject, page.tabId, placed, lines)
            return keys.every((k) => Math.abs(live[k] - placed.view[k]) <= 1)
          },
          { timeout: WAIT_MS, message: 'the live page fills its view in Select mode' }
        )
        .toBe(true)
      const box = await rectOf(page, '#pick-me')
      await expect
        .poll(
          async () => {
            const at = await cssToDip(appWithTestProject, page, {
              x: box.x + box.width / 2,
              y: box.y + box.height / 2
            })
            await flow.move(at.x, at.y)
            return flow.highlightLabel()
          },
          { timeout: PICK_WAIT_MS }
        )
        .toMatch(/^div#pick-me /)
      const spills = await spillDuring(appWithTestProject, page.tabId, async () => {
        // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
        await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.pickKey())
        await flow.waitForFrozen(true)
        await expect(flow.actions).toBeVisible({ timeout: PICK_WAIT_MS })
      })
      expect(
        Math.max(...spills),
        `pick capture: page pixels in the band (per shot ${spills.join(', ')})`
      ).toBe(0)
      // The still is drawn where the live page was.
      // Shrunk, the pick panel docks over the lower part of the small page area: the still's top and left edges
      // and its width (offset and scale) are compared there; its bottom edge is under the panel.
      expectNear(await magentaExtent(appWithTestProject, page.tabId, placed, lines), live, 'the still', keys)
    })
  }
})
