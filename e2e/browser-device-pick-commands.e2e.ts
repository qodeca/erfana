// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Every command offered after a pick, end to end, at Phone, Phone landscape, Tablet and Full width (UAT,
 * 2026-12-07: at Phone, Ask… and Explain answered "The capture is no longer held"):
 *
 * - **To the stub agent**: Explain, Ask…, Change…, Prompt…, Cancel then a new pick and Explain, Up and Down
 *   in the Select menu (which never refine, plan D34) then Explain – the prompt arrives as one paste and
 *   Enter, and the three capture files are written.
 * - **To a wrapper** (`ssh` stand-in): Explain and Ask… show "Send anyway?", and Send anyway sends.
 * - **To a shell-only terminal**: Explain, Ask…, Change…, Prompt… meet the shell guard in the prompt dialog
 *   (its field-less form after Explain, plan D31) and write nothing; Show terminal keeps the pick; Cancel,
 *   Tab and Esc close it.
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
const REFUSAL = /^No agent is running in Terminal – start your agent there, then send again\.$/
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

/** Select mode on with the **Select mode** toggle (when it is off), the pointer over `#target`, and a click on it – then the Select menu. */
async function confirmByClick(send: BrowserSendUi, page: BrowserPagePage, preset: Preset): Promise<void> {
  const app = send.app
  if ((await send.pick.pickButton.getAttribute('aria-pressed')) !== 'true') await send.pick.pickButton.click()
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
  await send.passClickGuard()
  await sendMouse(app, page.tabId, 'mouseDown', at)
  await sendMouse(app, page.tabId, 'mouseUp', at)
  await expect(send.pick.actions).toBeVisible({ timeout: PICK_WAIT_MS })
  await expect(send.pick.chip).toHaveText(/^div#target, /)
  // The still image takes the page out of the window and the keyboard moves to Erfana's: wait for that hand-over.
  await expect
    .poll(async () => (await mainHook<{ focus: string }>(app, 'browserInput', 'routingState', page.tabId)).focus, { timeout: PICK_WAIT_MS, message: 'focus left the page' })
    .not.toBe('page')
}

/** No toast said the capture was gone, and none was an error. */
async function expectNoSendError(send: BrowserSendUi): Promise<void> {
  const toasts = await send.toastLog()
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

/**
 * The shell guard answered in the prompt dialog – its field-less form after Explain (`fieldless`, plan D31) –
 * with Show terminal focused; nothing was written and the capture is still held.
 */
async function expectShellGuard(send: BrowserSendUi, form: 'fieldless' | 'field'): Promise<void> {
  const root = send.pick.dialog
  await expect(root.getByRole('alert').locator('.erf-brw-banner__text')).toHaveText(REFUSAL, { timeout: WAIT_MS })
  await expect(root.getByRole('button', { name: 'Show terminal', exact: true })).toBeFocused()
  await expect(root.getByRole('textbox')).toHaveCount(form === 'fieldless' ? 0 : 1)
  await expect(send.pick.actions).toHaveCount(0)
  expect(await send.captureFiles()).toEqual([])
  expect((await send.pickState()).capture).not.toBeNull()
  await expectNoSendError(send)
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
      await send.pick.action('Explain').click()
      await expectSent(send, agent, 'Explain')
    })

    for (const [action, text] of DIALOGS) {
      test(`${preset}: ${action}… then Send sends to the agent`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
        const { send, agent } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'agent')
        await send.openDialog(action, text)
        await send.dialogSend.click()
        await expectSent(send, agent, text)
      })

      test(`${preset}: ${action}… then Send to a shell-only terminal meets the shell guard`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
        const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
        await send.openDialog(action, text)
        await send.dialogSend.click()
        await expectShellGuard(send, 'field')
        await expect(send.dialogField).toHaveValue(text)
      })
    }

    test(`${preset}: Cancel in Ask…, then a new pick and Explain sends to the agent`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send, agent } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'agent')
      await send.openDialog('Ask', 'not this one')
      await send.pick.dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(send.pick.dialog).toHaveCount(0)
      await confirmByClick(send, await send.panel.page(), preset)
      await send.pick.action('Explain').click()
      await expectSent(send, agent, 'Explain')
    })

    test(`${preset}: Up and Down in the menu never refine; Explain then sends the picked element`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send, agent } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'agent')
      const captureId = (await send.pickState()).capture!.id
      await expect(send.pick.action('Explain')).toBeFocused()
      await send.window.keyboard.press('ArrowUp')
      await expect(send.pick.action('Prompt')).toBeFocused()
      await send.window.keyboard.press('ArrowDown')
      await expect(send.pick.action('Explain')).toBeFocused()
      await expect(send.pick.chip).toHaveText(/^div#target, /)
      expect((await send.pickState()).capture?.id).toBe(captureId)
      await send.pick.action('Explain').click()
      await expectSent(send, agent, 'Explain')
      expect((await send.captureFiles()).length).toBe(3)
    })

    test(`${preset}: Explain and Ask… to a wrapper ask Send anyway?, which sends`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send, agent } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'wrapper')
      await send.pick.action('Explain').click()
      // The field-less dialog after Explain (plan D31): the question, Send anyway its primary button.
      const fieldless = send.pick.dialog.getByRole('alert').filter({ hasText: 'Send anyway?' })
      await expect(fieldless).toContainText('Terminal is running ssh – it may not be your agent. Send anyway?')
      expect(await send.captureFiles()).toEqual([])
      await send.pick.dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(send.pick.dialog).toHaveCount(0)
      await confirmByClick(send, await send.panel.page(), preset)
      await send.openDialog('Ask', 'through ssh')
      await send.dialogSend.click()
      const dialogBanner = send.pick.dialog.getByRole('alert').filter({ hasText: 'Send anyway?' })
      await expect(dialogBanner).toContainText('Send anyway?')
      await dialogBanner.getByRole('button', { name: 'Send anyway', exact: true }).click()
      await expectSent(send, agent, 'through ssh')
    })

    test(`${preset}: Explain to a shell-only terminal meets the shell guard; Show terminal keeps the pick`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
      await send.pick.action('Explain').click()
      await expectShellGuard(send, 'fieldless')
      await send.pick.dialog.getByRole('button', { name: 'Show terminal', exact: true }).click()
      await expect(send.terminalInstance).toBeVisible({ timeout: WAIT_MS })
      await expect(send.pick.dialog.getByRole('alert').locator('.erf-brw-banner__text')).toHaveText(REFUSAL)
      // The pick is still held: Send meets the guard again, never "no longer held".
      await send.pick.dialog.getByRole('button', { name: 'Send', exact: true }).click()
      await expectShellGuard(send, 'fieldless')
    })

    test(`${preset}: the Ask… pre-warning's Show terminal keeps the pick`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
      await send.openDialog('Ask', 'kept')
      const warning = send.pick.dialog.getByRole('status').filter({ hasText: 'not an agent' })
      await warning.getByRole('button', { name: 'Show terminal', exact: true }).click()
      await expect(send.pick.dialog).toBeVisible()
      await expect(send.dialogField).toHaveValue('kept')
      expect((await send.pickState()).capture).not.toBeNull()
      await send.dialogSend.click()
      await expectShellGuard(send, 'field')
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
      await send.window.keyboard.press('Tab')
      await expectClosed(send)
    })

    test(`${preset}: Esc closes the menu with nothing sent`, async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const { send } = await pickAt({ appWithTestProject, windowWithTestProject, browserServers, testProject }, preset, 'shell')
      await send.pick.action('Explain').focus()
      await send.window.keyboard.press('Escape')
      await expectClosed(send)
    })
  })
}
