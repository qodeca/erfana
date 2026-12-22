// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Row W3 (engine PLAN M4, plan 05 § 4, Windows): focus returns to the element that had it after
 * - `alt-tab`: Alt+Tab to another window and Alt+Tab back,
 * - `minimise`: the window minimised and restored,
 * - `two-windows`: Alt+Tab to a second Erfana window and back,
 * - `two-webviews`: a real click on a second browser tab's editor tab, then on the first one's,
 * each 10 times with the focus in the page's field and 10 times in Erfana's address bar. After each
 * return one real key is pressed: with the page field focused it must reach the field; with the
 * address bar focused it must reach the address bar and the page must get 0 input events.
 * Bar: 10 of 10 per case and focus place (plan 05 § 4).
 *
 * Real OS input (scripts/quality/inject/windows-input.ps1). Alt+Tab is sent with no target guard –
 * it must reach whichever window is in front – so the row runs only in the Windows e2e VM:
 * ERFANA_E2E_BENCH=1 ERFANA_QUALITY_INPUT=1 npm run test:e2e:windows-vm -- --project=bench e2e/quality/w3-focus-return.bench.ts
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { ElectronApplication, Locator } from '@playwright/test'
import { test, expect, launchBrowserApp, type LaunchedBrowserApp } from '../fixtures/browserHarness'
import { machine } from '../utils/bench-stats'
import { identityProblems } from '../../scripts/quality/result-schema.mjs'
import { QUALITY_APP_ENV, REAL_INPUT_ENABLED, collectIdentity, osInput, voidVerdict, writeQualityResult } from './qualityRun'
import { INPUT_EFFECT_MS, bringToFront, focusPageField, openFixtureTab, pageActive, recordHostKeydowns, takeHostKeydowns, takePageEvents, type FixtureTab } from './realInput'

const CYCLES = 10

type Place = 'page' | 'host'

interface CycleResult {
  cycle: number
  frontAway: number | null
  frontBack: number | null
  /** Program names: away and back (the pid alone does not say which window took the foreground). */
  frontAppAway: string | null
  frontAppBack: string | null
  pageActive: string | null
  /** The guest document has the focus (`document.hasFocus()`): its active element alone stays set while the page is in the background. */
  pageHasFocus: boolean | null
  /** The target's value after the key, for a failed cycle. */
  valueAfter: string
  /** How the key changed the target's text (`typedEdit`). */
  edit: ReturnType<typeof typedEdit>
  hostFocused: boolean
  keyReachedTarget: boolean
  pageInputEvents: number
  hostKeydowns: number
  pass: boolean
  note?: string
}

test.use({ needsOsFocus: true, appEnv: QUALITY_APP_ENV })

/**
 * How one typed `key` changed `before` into `after`: put at the end, put in at the caret, or put in
 * place of a selection (focus can come back with the text selected); null when it did not arrive once.
 */
function typedEdit(before: string, after: string, key: string): 'appended' | 'inserted' | 'replaced selection' | null {
  if (after === before + key) return 'appended'
  for (let i = after.indexOf(key); i !== -1; i = after.indexOf(key, i + 1)) {
    const head = after.slice(0, i)
    const tail = after.slice(i + key.length)
    if (!before.startsWith(head) || !before.endsWith(tail) || head.length + tail.length > before.length) continue
    return head.length + tail.length === before.length ? 'inserted' : 'replaced selection'
  }
  return null
}

/** The screen point (physical pixels) of the centre of an element of Erfana's window. */
async function hostScreenPoint(app: ElectronApplication, target: Locator): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox()
  if (box === null) throw new Error('the element is not laid out')
  return app.evaluate(({ BrowserWindow, screen }, b) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible())
    if (win === undefined) throw new Error('no visible window')
    const content = win.getContentBounds()
    const p = screen.dipToScreenPoint({ x: Math.round(content.x + b.x + b.width / 2), y: Math.round(content.y + b.y + b.height / 2) })
    return { x: Math.round(p.x), y: Math.round(p.y) }
  }, box)
}

interface Front {
  pid: number | null
  app: string | null
}

async function front(): Promise<Front> {
  const { frontPid, frontApp } = await osInput().session()
  return { pid: frontPid, app: frontApp }
}

/**
 * Wait until the foreground process is (or is not) `pid`; the last one seen. Away, the task switcher
 * (Explorer) holds the foreground for a moment while Alt+Tab runs: that is not yet "away".
 */
async function waitFront(pid: number, wantIt: boolean): Promise<Front> {
  let seen: Front = { pid: null, app: null }
  const arrived = (f: Front): boolean => (wantIt ? f.pid === pid : f.pid !== null && f.pid !== pid && f.app?.toLowerCase() !== 'explorer')
  await expect
    .poll(async () => arrived((seen = await front())), { timeout: INPUT_EFFECT_MS })
    .toBe(true)
    .catch(() => undefined)
  return seen
}

test('W3 – focus returns after Alt+Tab, minimise, a second window and a second <webview>', async ({ appWithTestProject: app, windowWithTestProject: window, browserServers, testProject, homeDir }) => {
  test.skip(process.platform !== 'win32', 'W3 is a Windows row')
  test.skip(!REAL_INPUT_ENABLED, 'real OS input is opt-in: ERFANA_QUALITY_INPUT=1')
  test.skip(process.env.ERFANA_E2E_WINDOWS_VM !== '1', 'W3 sends Alt+Tab with no target guard: only in the Windows e2e VM')
  test.setTimeout(15 * 60_000)
  const startedAt = new Date().toISOString()
  const input = osInput()
  const tabA = await openFixtureTab(app, window, browserServers)
  const identity = await collectIdentity(app, window)
  const pid = tabA.pid
  await recordHostKeydowns(window)

  /** Put the focus in its place in tab A (a real click), so a return has something to restore. */
  const place = async (where: Place): Promise<void> => {
    await bringToFront(pid)
    if (where === 'page') {
      await focusPageField(app, window, tabA, 'text-field')
    } else {
      const point = await hostScreenPoint(app, tabA.ui.visiblePanel().addressBar)
      await input.click(point.x, point.y, { pid })
      await expect(tabA.ui.visiblePanel().addressBar).toBeFocused({ timeout: INPUT_EFFECT_MS })
    }
  }

  /** After a return: is the focus back, and where does one real key land? */
  const check = async (where: Place, cycle: number, away: Front, back: Front, note?: string): Promise<CycleResult> => {
    const address = tabA.ui.visiblePanel().addressBar
    let active: string | null = null
    let pageHasFocus: boolean | null = null
    let hostFocused = false
    if (where === 'page') {
      active = await expect.poll(() => pageActive(tabA.page), { timeout: INPUT_EFFECT_MS }).toBe('#text-field').then(() => '#text-field', async () => pageActive(tabA.page))
      pageHasFocus = await expect.poll(() => tabA.page.eval<boolean>('document.hasFocus()'), { timeout: INPUT_EFFECT_MS }).toBe(true).then(() => true, () => false)
    } else {
      hostFocused = await expect(address).toBeFocused({ timeout: INPUT_EFFECT_MS }).then(() => true, () => false)
    }
    await takePageEvents(tabA.page)
    await takeHostKeydowns(window)
    const fieldBefore = await tabA.page.eval<string>("window.__quality.value('text-field')")
    const addressBefore = await address.inputValue()
    const keySent = await input.key('x', { pid }).then(() => true, () => false)
    // The key arrived when the text changed by exactly that key: at the end, at the caret where the click put it, or
    // over a selection that the return kept.
    const before = where === 'page' ? fieldBefore : addressBefore
    const valueNow = (): Promise<string> => (where === 'page' ? tabA.page.eval<string>("window.__quality.value('text-field')") : address.inputValue())
    const keyReachedTarget =
      keySent && (await expect.poll(async () => typedEdit(before, await valueNow(), 'x') !== null, { timeout: INPUT_EFFECT_MS }).toBe(true).then(() => true, () => false))
    const valueAfter = await valueNow()
    const edit = typedEdit(before, valueAfter, 'x')
    const pageInputEvents = (await takePageEvents(tabA.page)).filter((e) => e.type === 'input').length
    const hostKeydowns = (await takeHostKeydowns(window)).length
    const focusBack = where === 'page' ? active === '#text-field' && pageHasFocus === true : hostFocused
    const pass = back.pid === pid && focusBack && keyReachedTarget && (where === 'page' ? hostKeydowns === 0 : pageInputEvents === 0)
    // Undo the typed letter, so the address bar keeps the page's address for the next cycle.
    if (where === 'host') await address.fill(addressBefore)
    return {
      cycle,
      frontAway: away.pid,
      frontBack: back.pid,
      frontAppAway: away.app,
      frontAppBack: back.app,
      pageActive: active,
      pageHasFocus,
      valueAfter,
      edit,
      hostFocused,
      keyReachedTarget,
      pageInputEvents,
      hostKeydowns,
      pass,
      ...(note !== undefined ? { note } : {})
    }
  }

  const runCase = async (name: string, away: () => Promise<Front>, back: () => Promise<{ front: Front; note?: string }>): Promise<Record<Place, CycleResult[]>> => {
    const out: Record<Place, CycleResult[]> = { page: [], host: [] }
    for (const where of ['page', 'host'] as const) {
      for (let cycle = 1; cycle <= CYCLES; cycle++) {
        await place(where)
        const awayFront = await away()
        const { front: backFront, note } = await back()
        out[where].push(await check(where, cycle, awayFront, backFront, note))
      }
      console.log(`[W3] ${name} ${where}: ${out[where].filter((c) => c.pass).length}/${CYCLES}`)
    }
    return out
  }

  const altTab = (): Promise<unknown> => input.key('Tab', { mods: ['alt'] })

  // 1. Alt+Tab away (to the window that was in front before Erfana) and back.
  const altTabCase = await runCase(
    'alt-tab',
    async () => (await altTab(), waitFront(pid, false)),
    async () => ({ front: (await altTab(), await waitFront(pid, true)) })
  )

  // 2. Minimise and restore. Windows may restore without giving the foreground back: then the run takes it, and says so.
  const minimiseCase = await runCase(
    'minimise',
    async () => {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isVisible())?.minimize())
      await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isMinimized())), { timeout: INPUT_EFFECT_MS }).toBe(true)
      return front()
    },
    async () => {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isMinimized())?.restore())
      const restored = await waitFront(pid, true)
      if (restored.pid === pid) return { front: restored }
      await bringToFront(pid)
      return { front: await front(), note: `restore left ${restored.app} ${restored.pid} in front; activated` }
    }
  )

  // 3. A second Erfana window (a second app, its own profile): Alt+Tab to it and back.
  const secondDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-w3-'))
  let second: LaunchedBrowserApp | null = null
  let twoWindowsCase: Record<Place, CycleResult[]> | null = null
  try {
    second = await launchBrowserApp({ userDataDir: path.join(secondDir, 'user-data'), homeDir, projectPath: testProject.path })
    const secondPid = await second.app.evaluate(() => process.pid)
    await bringToFront(secondPid)
    await bringToFront(pid)
    twoWindowsCase = await runCase(
      'two-windows',
      async () => (await altTab(), waitFront(secondPid, true)),
      async () => ({ front: (await altTab(), await waitFront(pid, true)) })
    )
  } finally {
    if (second !== null) await second.close()
  }

  // 4. Two <webview>s: a second browser tab, then real clicks on the editor tabs – B, then back to A.
  const tabB: FixtureTab = await openFixtureTab(app, window, browserServers)
  const editorTabs = tabA.ui.editorTabs
  await expect(editorTabs).toHaveCount(2)
  const clickEditorTab = async (index: number): Promise<void> => {
    const point = await hostScreenPoint(app, editorTabs.nth(index))
    await input.click(point.x, point.y, { pid })
  }
  const showA = async (): Promise<void> => {
    await clickEditorTab(0)
    await expect.poll(() => tabA.page.eval<boolean>('document.visibilityState === "visible"'), { timeout: INPUT_EFFECT_MS }).toBe(true)
  }
  await showA()
  const twoWebviewsCase = await runCase(
    'two-webviews',
    async () => {
      await clickEditorTab(1)
      await expect.poll(() => tabB.page.eval<boolean>('document.visibilityState === "visible"'), { timeout: INPUT_EFFECT_MS }).toBe(true)
      return front()
    },
    async () => (await showA(), { front: await front() })
  )

  const cases = { 'alt-tab': altTabCase, minimise: minimiseCase, 'two-windows': twoWindowsCase, 'two-webviews': twoWebviewsCase }
  const summary = Object.fromEntries(
    Object.entries(cases).map(([name, result]) => [name, result === null ? null : { page: result.page.filter((c) => c.pass).length, host: result.host.filter((c) => c.pass).length }])
  )
  const pass = Object.values(summary).every((s) => s !== null && s.page === CYCLES && s.host === CYCLES)
  const notes = Object.entries(summary).map(([name, s]) => (s === null ? `${name}: not run` : `${name}: page ${s.page}/${CYCLES}, address bar ${s.host}/${CYCLES} (bar: ${CYCLES}/${CYCLES} each)`))
  await writeQualityResult({
    row: 'W3',
    scenario: null,
    identity,
    machine: machine(),
    startedAt,
    data: { cycles: CYCLES, summary, cases },
    verdict: voidVerdict(identityProblems(identity)) ?? { status: pass ? 'pass' : 'fail', notes }
  })
  expect(summary['alt-tab'], 'the Alt+Tab case ran').not.toBeNull()
})

