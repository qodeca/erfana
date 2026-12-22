// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Row K9 – modal key guard, the `inert` gap (`docs/engine/plan/05-quality-a11y-ime.md`
 * § 4.2, engine PLAN M4; STOP row). Bar: with an Erfana dialog open, 0
 * characters reach the page. Two cases, each with real OS keys:
 *
 * - `typed` – the page field had focus, Settings opened over it, then typing;
 * - `clicked` – with Settings open, a real click on the page field's spot, then
 *   typing (the page must not take focus back from under the dialog).
 *
 * In the `clicked` case the input helper may refuse the click when the dialog
 * leaves no Erfana window on top at that spot; that is recorded, not hidden.
 *
 * ```sh
 * npm run build:e2e
 * ERFANA_E2E_BENCH=1 ERFANA_QUALITY_INPUT=1 npx playwright test --project=bench e2e/quality/k9-modal-guard.bench.ts
 * ```
 */
import { test, expect } from '../fixtures/browserHarness'
import { machine } from '../utils/bench-stats'
import { ProjectTreePage } from '../pages/project-tree.page'
import { identityProblems } from '../../scripts/quality/result-schema.mjs'
import { QUALITY_APP_ENV, REAL_INPUT_ENABLED, REAL_INPUT_SUPPORTED, collectIdentity, osInput, pageElementScreenPoint, voidVerdict, writeQualityResult } from './qualityRun'
import { focusPageField, openFixtureTab, recordMainInput, takeMainInput, takePageEvents, waitForMainKeyDowns } from './realInput'

const TYPED = 'qwerty'

test.use({ needsOsFocus: true, appEnv: QUALITY_APP_ENV })

test('K9 – modal key guard with real OS keys', async ({ appWithTestProject: app, windowWithTestProject: window, browserServers }) => {
  test.skip(!REAL_INPUT_SUPPORTED, 'real OS input on macOS and Windows only: Linux K rows are record-only')
  test.skip(!REAL_INPUT_ENABLED, 'real OS input is opt-in: ERFANA_QUALITY_INPUT=1')
  const startedAt = new Date().toISOString()
  const input = osInput()
  const tab = await openFixtureTab(app, window, browserServers)
  const identity = await collectIdentity(app, window)
  await recordMainInput(app)

  const focus = await focusPageField(app, window, tab, 'text-field')
  const point = await pageElementScreenPoint(app, tab.pageArea, tab.page, 'text-field')
  await new ProjectTreePage(window).openSettings()
  await takePageEvents(tab.page)
  await takeMainInput(app)

  const typeAndCount = async (): Promise<{ keysSeenInMain: boolean; pageInputEvents: number; pageKeydowns: number; guestBeforeInput: number }> => {
    for (const key of TYPED) await input.key(key, { pid: tab.pid })
    const keysSeenInMain = await waitForMainKeyDowns(app, TYPED.length)
    const main = (await takeMainInput(app)).filter((i) => i.type === 'keyDown')
    const events = await takePageEvents(tab.page)
    return {
      keysSeenInMain,
      pageInputEvents: events.filter((e) => e.type === 'input').length,
      pageKeydowns: events.filter((e) => e.type === 'keydown').length,
      guestBeforeInput: main.filter((i) => i.id === tab.guestId).length
    }
  }

  const typed = await typeAndCount()
  const click = await input.click(point.x, point.y, { pid: tab.pid }).then(
    () => ({ sent: true, refusal: null as string | null }),
    (error: unknown) => ({ sent: false, refusal: error instanceof Error ? error.message : String(error) })
  )
  const clicked = await typeAndCount()
  const fieldValue = await tab.page.eval<string>("window.__quality.value('text-field')")

  const pass = typed.pageInputEvents === 0 && clicked.pageInputEvents === 0
  const data = { focus, typedText: TYPED, typed, click, clicked, pageFieldValueAtEnd: fieldValue }
  const notes = [
    `dialog open, page had focus: ${typed.pageInputEvents} input events in the page (bar: 0)`,
    `dialog open, after a real click on the page (${click.sent ? 'sent' : `refused: ${click.refusal}`}): ${clicked.pageInputEvents} input events (bar: 0)`
  ]
  await writeQualityResult({
    row: 'K9',
    scenario: null,
    identity,
    machine: machine(),
    startedAt,
    data,
    verdict: voidVerdict(identityProblems(identity)) ?? { status: pass ? 'pass' : 'fail', notes }
  })
  expect(typed.keysSeenInMain, 'the injected keys reached Erfana').toBe(true)
})
