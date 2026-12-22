// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Row K0 – key hook point (`docs/engine/plan/05-quality-a11y-ime.md` § 4.2,
 * engine PLAN M4): with a page field focused, 20 real OS key presses; which
 * `webContents` sees them in main's `before-input-event` (Erfana's window –
 * the host – or the page – the guest), how many reach the page and how many
 * Erfana's own DOM. A recorded fact, not a pass bar: if the guest sees no
 * keys, Erfana's key router must change before rows K1–K11 run.
 *
 * Real OS input (scripts/quality/inject/): opt-in on top of the bench gate.
 *
 * ```sh
 * npm run build:e2e
 * ERFANA_E2E_BENCH=1 ERFANA_QUALITY_INPUT=1 npx playwright test --project=bench e2e/quality/k0-key-hook.bench.ts
 * ```
 */
import { test, expect } from '../fixtures/browserHarness'
import { machine } from '../utils/bench-stats'
import { QUALITY_APP_ENV, REAL_INPUT_ENABLED, REAL_INPUT_SUPPORTED, collectIdentity, osInput, voidVerdict, writeQualityResult } from './qualityRun'
import {
  focusPageField,
  openFixtureTab,
  recordHostKeydowns,
  recordMainInput,
  takeHostKeydowns,
  takeMainInput,
  takePageEvents,
  waitForMainKeyDowns
} from './realInput'
import { identityProblems } from '../../scripts/quality/result-schema.mjs'

const KEYS = 'abcdefghijklmnopqrst'.split('')

test.use({ needsOsFocus: true, appEnv: QUALITY_APP_ENV })

test('K0 – key hook point with real OS keys', async ({ appWithTestProject: app, windowWithTestProject: window, browserServers }) => {
  test.skip(!REAL_INPUT_SUPPORTED, 'real OS input on macOS and Windows only: Linux K rows are record-only')
  test.skip(!REAL_INPUT_ENABLED, 'real OS input is opt-in: ERFANA_QUALITY_INPUT=1')
  const startedAt = new Date().toISOString()
  const trust = await osInput().trust()
  expect(trust.postEventAccess, 'this terminal needs the Accessibility permission to post input').toBe(true)

  const tab = await openFixtureTab(app, window, browserServers)
  const identity = await collectIdentity(app, window)
  await recordMainInput(app)
  await recordHostKeydowns(window)
  const focus = await focusPageField(app, window, tab, 'text-field')
  await takeMainInput(app)
  await takeHostKeydowns(window)
  const focusEvents = await takePageEvents(tab.page)

  for (const key of KEYS) await osInput().key(key, { pid: tab.pid })
  const allSeen = await waitForMainKeyDowns(app, KEYS.length)

  const main = (await takeMainInput(app)).filter((input) => input.type === 'keyDown')
  const pageEvents = await takePageEvents(tab.page)
  const hostKeys = await takeHostKeydowns(window)
  const fieldValue = await tab.page.eval<string>("window.__quality.value('text-field')")
  const seenBy = (id: number): number => main.filter((input) => input.id === id).length
  const data = {
    keysSent: KEYS.length,
    focus,
    beforeInputEvent: { host: seenBy(tab.hostId), guest: seenBy(tab.guestId), other: main.filter((i) => i.id !== tab.hostId && i.id !== tab.guestId).length },
    isComposingSeen: main.some((input) => input.isComposing),
    pageKeydowns: pageEvents.filter((e) => e.type === 'keydown').length,
    pageKeydownsTrusted: pageEvents.filter((e) => e.type === 'keydown' && e.trusted === true).length,
    pageFieldValue: fieldValue,
    keysMissingInPage: KEYS.filter((key) => !fieldValue.includes(key)),
    clickPointerdownsInPage: focusEvents.filter((e) => e.type === 'pointerdown').length,
    hostKeydowns: hostKeys.length,
    allKeysSeenInMain: allSeen
  }
  const notes = [
    `before-input-event: host ${data.beforeInputEvent.host}/${KEYS.length}, guest ${data.beforeInputEvent.guest}/${KEYS.length}`,
    `page keydowns ${data.pageKeydowns}/${KEYS.length}, Erfana DOM keydowns ${data.hostKeydowns}; focus by ${focus.method}`
  ]
  await writeQualityResult({
    row: 'K0',
    scenario: null,
    identity,
    machine: machine(),
    startedAt,
    data,
    perConfig: false,
    verdict: voidVerdict(identityProblems(identity)) ?? { status: 'recorded', notes }
  })
  expect(allSeen, 'every injected key reached Erfana').toBe(true)
})
