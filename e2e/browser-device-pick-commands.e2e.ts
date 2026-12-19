// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Every command offered after a pick, end to end, at Phone, Phone landscape, Tablet and Full width (UAT,
 * 2026-12-07: at Phone, Ask and Explain answered "The capture is no longer held"):
 *
 * - **To the stub agent**: Explain, Ask, Change, Prompt, Cancel then a new pick and Explain, Up and Down
 *   in the Select menu (which never refine, plan D34) then Explain – the prompt arrives as one paste and
 *   Enter, and the three capture files are written.
 * - **To a wrapper** (`ssh` stand-in): Explain and Ask send like they do to an agent – no question asked
 *   (#530: only a bare shell or no terminal refuses).
 * - **To a shell-only terminal**: Explain meets the shell guard as the "Prompt not sent" toast, with the
 *   menu and the pick kept; Ask, Change and Prompt meet it in the modal prompt dialog, under the field, the
 *   words kept (#530 slice 6, #dialog-send-error); nothing is written. Cancel, Tab and Esc close it.
 *
 * No command may answer "The capture is no longer held": the capture never expires while its menu or dialog
 * is open. The pick is confirmed with a click on the page, as the user does it, and Erfana's window runs
 * with the app's own focus behaviour (`useAppFocus`): the panel's focus report then races the page's blur as
 * the still image takes the page out of the window, as it does in the app. Condition-based waits only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabPage } from './pages/browser-tab.page'
import type { BrowserPagePage } from './pages/browser-page.page'
import { applyPreset, deviceState, type Preset } from './pages/browser-device.page'
import { BrowserSendUi, type StubAgent } from './pages/browser-send.page'
import { mainHook, PICK_WAIT_MS } from './pages/browser-pick.page'
import { cssToDip, rectOf, sendMouse } from './pages/browser-device-input.page'

const WAIT_MS = 15_000
const PRESETS = ['phone', 'phoneLandscape', 'tablet', 'full'] as const satisfies readonly Preset[]
const NOT_HELD = /no longer held/
const REFUSAL = 'Terminal shows a shell with nothing running. Start your agent there, then send again.'
const CAPTURE_REF = '@.erfana/browser/captures/'

type Terminal = 'agent' | 'shell' | 'wrapper'

interface Picked {
  readonly send: BrowserSendUi
  readonly agent: StubAgent | null
}

interface Fixtures {
  readonly appWithTestProject: ElectronApplication
  readonly windowWithTestProject: Page
  readonly browserServers: { readonly sites: { readonly static: { url(path: string): string } } }
  readonly testProject: { readonly path: string }
}

/** A tab at `preset` on the touch-log page, the terminal running `terminal`, and `#target` picked by a click. */
async function pickAt(f: Fixtures, preset: Preset, terminal: Terminal): Promise<Picked> {
  const app = f.appWithTestProject
  const send = await BrowserSendUi.open(app, f.windowWithTestProject, f.testProject.path)
  await send.useAppFocus()
  let agent: StubAgent | null = null
  if (terminal === 'agent') agent = await send.startStubAgent(test.info().outputPath('agent.bin'))
  else await send.startShell()
  if (terminal === 'wrapper') agent = await send.startStubAs('ssh', test.info().outputPath('links'), test.info().outputPath('ssh.bin'), /· ssh, target terminal$/)
  await send.load(f.browserServers.sites.static.url('/device/touch-log.html'))
  const page = await send.panel.page()
  const tabs = new BrowserTabPage(app, f.windowWithTestProject)
  await tabs.installRecorder()
  await applyPreset(tabs, page, preset)
  await send.recordToasts()
  await confirmByClick(send, page, preset)
  return { send, agent }
}

/** Select mode on with the **Select mode** toggle (when it is off), the pointer over `#target`, a click on it (selects) and a click on its "…" bubble – then the Select menu. */
async function confirmByClick(send: BrowserSendUi, page: BrowserPagePage, preset: Preset): Promise<void> {
  const app = send.app
  if ((await send.pick.pickButton.getAttribute('aria-pressed')) !== 'true') await send.pick.pickButton.click()
  // The page view must have stopped moving before the click: a move re-arms main's click guard (025-FR-047), and a
  // click inside it is dropped as "the page moved", so no bubble ever shows.
  await send.pick.settle()
  if (preset !== 'full') await expect.poll(async () => (await deviceState(app, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(true)
  await page.waitForInputReady()
  const driver = await send.driver()
  const box = await rectOf(page, '#target')
  const at = await cssToDip(app, page, { x: box.x + 20, y: box.y + box.height / 2 })
  await expect
    .poll(async () => {
      await driver.move(at.x, at.y)
      return (await driver.highlight())?.label ?? ''
    }, { timeout: PICK_WAIT_MS, message: 'the highlight on #target' })
    .toMatch(/^div#target /)
  const selected = (await driver.highlight())?.box ?? null
  expect(selected, '#target is outlined').not.toBeNull()
  await send.passClickGuard()
  // Read while the page still runs: the select holds it (owner decision D9), and the bubble is looked for with this.
  await send.pick.pageView()
  // The click selects (owner decisions 2026-12-16): its "…" bubble shows at every preset, and the bubble opens the menu.
  await sendMouse(app, page.tabId, 'mouseDown', at)
  await sendMouse(app, page.tabId, 'mouseUp', at)
  await send.pick.openBubble(selected!)
  await expect(send.pick.actions).toBeVisible({ timeout: PICK_WAIT_MS })
  await expect(send.pick.actions).toHaveAccessibleName(/^div#target, /)
  // The still image takes the page out of the window and the keyboard moves to Erfana's: wait for that hand-over.
  await expect
    .poll(async () => (await mainHook<{ focus: string }>(app, 'browserInput', 'routingState', page.tabId)).focus, { timeout: PICK_WAIT_MS, message: 'focus left the page' })
    .not.toBe('page')
}

/** No toast said the capture was gone, and none was an error – of all toasts, or of those after the first `since`. */
async function expectNoSendError(send: BrowserSendUi, since = 0): Promise<void> {
  const toasts = (await send.toastLog()).slice(since)
  expect(toasts.map((t) => t.text).join('\n'), 'a "no longer held" toast').not.toMatch(NOT_HELD)
  expect(toasts.filter((t) => t.type === 'error'), 'error toasts').toEqual([])
}

/** The prompt reached the agent as one paste and Enter, naming the capture files, and the three files exist. */
async function expectSent(send: BrowserSendUi, agent: StubAgent | null, text: string): Promise<void> {
  if (agent === null) throw new Error('No agent runs in the terminal')
  const prompt = await agent.waitForSubmitted()
  expect(prompt).toContain(CAPTURE_REF)
  expect(prompt).toContain(text)
  expect(await send.waitForCaptureCount(3)).toHaveLength(3)
  await expectNoSendError(send)
}

/** Nothing was written and the capture is still held. */
async function expectHeldNothingWritten(send: BrowserSendUi): Promise<void> {
  expect(await send.captureFiles()).toEqual([])
  expect((await send.pickState()).capture).not.toBeNull()
}

/**
 * The shell guard answered in the dialog, under the field (#dialog-send-error), with no toast of its own – none
 * after the first `since` toasts; nothing written, the pick held.
 */
async function expectShellGuardInDialog(send: BrowserSendUi, since = 0): Promise<void> {
  await expect(send.pick.dialogSendError).toHaveText(`Prompt not sent. ${REFUSAL}`, { timeout: WAIT_MS })
  await expect(send.pick.actions).toHaveCount(0)
  await expectHeldNothingWritten(send)
  await expectNoSendError(send, since)
}

/** The shell guard after Explain: the "Prompt not sent" toast; no dialog opens, the menu stays; nothing written, the pick held. */
async function expectShellGuardFromMenu(send: BrowserSendUi): Promise<void> {
  await expect
    .poll(async () => (await send.toastLog()).filter((t) => t.type === 'error').map((t) => t.text).join('\n'), { timeout: WAIT_MS, message: 'the guard toast' })
    .toContain(REFUSAL)
  await expect(send.pick.dialog).toHaveCount(0)
  await expect(send.pick.actions).toBeVisible()
  await expectHeldNothingWritten(send)
  expect((await send.toastLog()).map((t) => t.text).join('\n'), 'a "no longer held" toast').not.toMatch(NOT_HELD)
}

/** The pick closed with nothing sent and no error. */
async function expectClosed(send: BrowserSendUi): Promise<void> {
  await expect(send.pick.actions).toHaveCount(0, { timeout: PICK_WAIT_MS })
  await expect(send.pick.dialog).toHaveCount(0)
  await expect.poll(async () => (await send.pickState()).capture, { timeout: PICK_WAIT_MS }).toBeNull()
  expect(await send.captureFiles()).toEqual([])
  await expectNoSendError(send)
}

const DIALOGS = [
  ['Ask', 'why is this here'],
  ['Change', 'make it larger'],
  ['Prompt', 'describe this box']
] as const

test.use({ needsOsFocus: true })

for (const preset of PRESETS) {
  test.describe(`every command after a pick at ${preset}`, () => {
    test.skip(process.platform === 'win32', 'The stub agent and the stand-ins are node programs in front of a POSIX shell (macOS and Linux)')

    test(`${preset}: Explain sends to the agent`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send, agent } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'agent')
      await send.pick.chooseAction('Explain')
      await expectSent(send, agent, 'Explain')
    })

    for (const [action, text] of DIALOGS) {
      test(`${preset}: ${action} then Send sends to the agent`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
        const { send, agent } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'agent')
        await send.openDialog(action, text)
        await send.dialogSend.click()
        await expectSent(send, agent, text)
      })

      test(`${preset}: ${action} then Send to a shell-only terminal meets the shell guard`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
        const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
        await send.openDialog(action, text)
        await send.dialogSend.click()
        await expectShellGuardInDialog(send)
        await expect(send.dialogField).toHaveValue(text)
      })
    }

    test(`${preset}: Cancel in Ask, then a new pick and Explain sends to the agent`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send, agent } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'agent')
      await send.openDialog('Ask', 'not this one')
      await send.pick.dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(send.pick.dialog).toHaveCount(0)
      await confirmByClick(send, await send.panel.page(), preset)
      await send.pick.chooseAction('Explain')
      await expectSent(send, agent, 'Explain')
    })

    test(`${preset}: Up and Down in the menu never refine; Explain then sends the picked element`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send, agent } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'agent')
      const captureId = (await send.pickState()).capture!.id
      await expect(send.pick.action('Explain')).toBeFocused()
      await send.pick.pressInMenu('ArrowUp')
      await expect(send.pick.action('Prompt')).toBeFocused()
      await send.pick.pressInMenu('ArrowDown')
      await expect(send.pick.action('Explain')).toBeFocused()
      await expect(send.pick.actions).toHaveAccessibleName(/^div#target, /)
      expect((await send.pickState()).capture?.id).toBe(captureId)
      await send.pick.chooseAction('Explain')
      await expectSent(send, agent, 'Explain')
      expect((await send.captureFiles()).length).toBe(3)
    })

    test(`${preset}: Explain and Ask to a wrapper send like they do to an agent – paste and Enter, no question (#530)`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send, agent } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'wrapper')
      await send.pick.chooseAction('Explain')
      await expectSent(send, agent, 'Explain')
      await expect(send.pick.dialog).toHaveCount(0)
      await agent!.reset()
      await confirmByClick(send, await send.panel.page(), preset)
      await send.openDialog('Ask', 'through ssh')
      await expect(send.pick.dialog.getByRole('alert')).toHaveCount(0)
      await send.dialogSend.click()
      const prompt = await agent!.waitForSubmitted()
      expect(prompt).toContain('through ssh')
      expect(prompt).toContain(CAPTURE_REF)
      expect(await send.waitForCaptureCount(6)).toHaveLength(6)
      await expect(send.window.getByRole('button', { name: 'Send anyway' })).toHaveCount(0)
    })

    test(`${preset}: Explain to a shell-only terminal meets the shell guard as a toast; the menu and the pick stay`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
      await send.pick.chooseAction('Explain')
      await expectShellGuardFromMenu(send)
      // The pick is still held: Ask from the same menu meets the guard in its dialog, never "no longer held" –
      // and adds no toast to Explain's.
      const toastsBefore = (await send.toastLog()).length
      await send.openDialog('Ask', 'kept')
      await send.dialogSend.click()
      await expectShellGuardInDialog(send, toastsBefore)
      await expect(send.dialogField).toHaveValue('kept')
    })

    test(`${preset}: the Ask dialog warns before Send that the terminal runs a shell, and keeps the pick`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
      await send.openDialog('Ask', 'kept')
      await expect(send.pick.dialogContext).toContainText('not an agent', { timeout: WAIT_MS })
      await expect(send.pick.dialog).toBeVisible()
      await expect(send.dialogField).toHaveValue('kept')
      expect((await send.pickState()).capture).not.toBeNull()
      await send.dialogSend.click()
      await expectShellGuardInDialog(send)
    })

    test(`${preset}: Cancel in the dialog closes the pick with nothing sent`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
      await send.openDialog('Ask', 'never sent')
      await send.pick.dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expectClosed(send)
    })

    test(`${preset}: Tab closes the menu with nothing sent`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
      await send.pick.action('Explain').focus()
      await send.pick.pressInMenu('Tab')
      await expectClosed(send)
    })

    test(`${preset}: Esc closes the menu with nothing sent`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
      await send.pick.action('Explain').focus()
      await send.pick.pressInMenu('Escape')
      await expectClosed(send)
    })
  })
}
