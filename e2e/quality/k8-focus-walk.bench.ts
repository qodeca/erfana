// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Row K8 – real-key focus walk (`docs/engine/plan/05-quality-a11y-ime.md`
 * § 4.2, engine PLAN M4). Bar: click into the page, type, Tab 10 times each
 * way, then Cmd/Ctrl+F – the find bar gets the next text, the page gets 0.
 * Every step records the page's focused element and the OS's focused element
 * (Accessibility API), so the walk is also the data A12 needs.
 *
 * ```sh
 * npm run build:e2e
 * ERFANA_E2E_BENCH=1 ERFANA_QUALITY_INPUT=1 npx playwright test --project=bench e2e/quality/k8-focus-walk.bench.ts
 * ```
 */
import { test, expect } from '../fixtures/browserHarness'
import { machine } from '../utils/bench-stats'
import { identityProblems } from '../../scripts/quality/result-schema.mjs'
import { QUALITY_APP_ENV, REAL_INPUT_ENABLED, REAL_INPUT_SUPPORTED, collectIdentity, osInput, voidVerdict, writeQualityResult } from './qualityRun'
import { INPUT_EFFECT_MS, enableOsFocusReading, focusPageField, openFixtureTab, osFocus, pageActive, takePageEvents } from './realInput'

const TABS_EACH_WAY = 10
const PAGE_TEXT = 'abc'
const FIND_TEXT = 'xyz'

test.use({ needsOsFocus: true, appEnv: QUALITY_APP_ENV })

test('K8 – real-key focus walk', async ({ appWithTestProject: app, windowWithTestProject: window, browserServers }) => {
  test.skip(!REAL_INPUT_SUPPORTED, 'real OS input on macOS and Windows only: Linux K rows are record-only')
  test.skip(!REAL_INPUT_ENABLED, 'real OS input is opt-in: ERFANA_QUALITY_INPUT=1')
  const startedAt = new Date().toISOString()
  const input = osInput()
  const tab = await openFixtureTab(app, window, browserServers)
  const identity = await collectIdentity(app, window)

  const accessibilityOn = await enableOsFocusReading(app)
  const focus = await focusPageField(app, window, tab, 'text-field')
  await takePageEvents(tab.page)
  for (const key of PAGE_TEXT) await input.key(key, { pid: tab.pid })
  await expect.poll(() => tab.page.eval<string>("window.__quality.value('text-field')"), { timeout: INPUT_EFFECT_MS }).toBe(PAGE_TEXT)

  const steps: Array<{ step: string; page: string | null; os: Awaited<ReturnType<typeof osFocus>> }> = []
  const walk = async (label: string, mods: Array<'shift'>): Promise<void> => {
    for (let i = 1; i <= TABS_EACH_WAY; i++) {
      const before = await pageActive(tab.page)
      await input.key('Tab', { mods, pid: tab.pid })
      // The focus moved, or (at either end of the page) it left the page or stayed: wait until the page answers differently or settles.
      await expect.poll(() => pageActive(tab.page), { timeout: INPUT_EFFECT_MS }).not.toBe(before).catch(() => undefined)
      steps.push({ step: `${label}${i}`, page: await pageActive(tab.page), os: await osFocus(tab.pid) })
    }
  }
  await walk('tab', [])
  await walk('shift-tab', ['shift'])

  // Put the focus back in the page field, as a person would before pressing Cmd/Ctrl+F.
  const refocus = await focusPageField(app, window, tab, 'text-field')
  await takePageEvents(tab.page)
  await input.key('f', { mods: ['primary'], pid: tab.pid })
  const findField = tab.panel.findField
  const findOpened = await expect(findField).toBeFocused({ timeout: INPUT_EFFECT_MS }).then(() => true, () => false)
  for (const key of FIND_TEXT) await input.key(key, { pid: tab.pid })
  const findValue = await findField.inputValue().catch(() => null)
  const pageEventsAfterFind = await takePageEvents(tab.page)
  const pageCharsAfterFind = pageEventsAfterFind.filter((e) => e.type === 'input').length

  const pass = findOpened && findValue === FIND_TEXT && pageCharsAfterFind === 0
  const data = {
    accessibilityOn,
    focus,
    refocus,
    pageTextTyped: PAGE_TEXT,
    steps,
    distinctPageStops: [...new Set(steps.map((s) => s.page))],
    stepsWithOsFocusInPage: steps.filter((s) => s.os.domId !== undefined && s.os.domId === s.page?.slice(1)).length,
    findOpenedByKey: findOpened,
    findFieldValue: findValue,
    pageInputEventsAfterFind: pageCharsAfterFind,
    pageEventsAfterFind
  }
  const notes = [
    `find bar ${findOpened ? 'opened' : 'did not open'} by Cmd/Ctrl+F, holds ${JSON.stringify(findValue)} (bar: ${JSON.stringify(FIND_TEXT)})`,
    `page input events after Cmd/Ctrl+F: ${pageCharsAfterFind} (bar: 0)`,
    `focus walk: ${steps.length} steps, page stops ${data.distinctPageStops.join(' ')}; OS focus matched the page element on ${data.stepsWithOsFocusInPage}`
  ]
  await writeQualityResult({
    row: 'K8',
    scenario: null,
    identity,
    machine: machine(),
    startedAt,
    data,
    verdict: voidVerdict(identityProblems(identity)) ?? { status: pass ? 'pass' : 'fail', notes }
  })
  expect(steps).toHaveLength(TABS_EACH_WAY * 2)
})
