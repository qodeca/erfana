// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode in the HTML Preview (#507, #509; plan S8c, D7, D17, D18, D25,
 * D33; QG-4a F9; QG-4b M35; ac-map 509-1, 509-3).
 *
 * - **Ask → Cancel**: the shared prompt dialog closes, native keyboard focus
 *   goes back to the page (`focusState` – a DOM focus could not take it back
 *   from the native view), and the same element is still outlined – measured
 *   in the view's pixels, since the outline lives in a closed shadow root.
 * - **Explain**: one bracketed paste to the most recently focused terminal,
 *   with the file path, the DOM path and the outer-HTML excerpt inside the
 *   browser's untrusted fence; the tab's polite region says "Sent Explain to
 *   {terminal}".
 * - **A frame pick** (M35): an element inside a same-project frame sends its
 *   own file and its DOM path. ("Outer HTML: not available" – a pick with no
 *   excerpt – cannot be made from a real page today, since every described
 *   pick carries its outer HTML; the units `htmlPreviewCapture.test.ts` and
 *   `html-preview-templates.test.ts` cover that branch.)
 *
 * Submitting (the four templates' `autoExecute: true`; D33 retired by #530)
 * is pinned by `html-preview-templates.test.ts`, the guarded send by
 * `guardedPromptSend.test.ts`, and paste plus Enter end to end by
 * `send-running-agent.e2e.ts`.
 *
 * Real Chromium, preload, main and renderer. Condition-based waits only.
 */
import * as fs from 'fs'
import * as path from 'path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/index'
import { ECHO_AGENT } from './fixtures/browser/echoAgent'
import { CommentChrome, clickElement, elementBox, openCommentPage, waitForBox, type ElementPlace } from './pages/html-preview.comments-ui'
import { HtmlPreviewPage, PREVIEW_BUDGET_MS } from './pages/html-preview.page'
import { bringAppToFront, focusState } from './pages/html-preview.focus'
import { TerminalPage } from './pages/terminal.page'
import { bannedPhrasesIn, htmlOutline, selectModeTab } from './pages/select-mode.page'
import { CONTEXT_BOX_TEST_ID } from '../src/renderer/src/components/Dialog/dialogTestIds'

const CORPUS = path.join(__dirname, 'fixtures', 'html-preview-corpus', 'comments')
const corpus = (rel: string): string => fs.readFileSync(path.join(CORPUS, rel), 'utf-8')

const STATIC = 'comments/static-design/index.html'
const STATIC_TITLE = '-HPC-STATIC-'
const STATIC_TARGET = HtmlPreviewPage.target(STATIC)
const HOST = 'comments/iframe-host/index.html'
const HOST_TITLE = '-HPC-FRAMES-'
const CHILD = 'comments/iframe-host/child.html'

/** The prompt's `File:` line for `projectPath`: the full path, which ends with the project path. */
function fileLine(projectPath: string): RegExp {
  const escaped = projectPath.replace(/[.*+?^${}()|[\]\\]/g, (char) => `\\${char}`)
  return new RegExp(`^File: \\S*/${escaped}$`, 'm')
}
const HOST_TARGET = HtmlPreviewPage.target(HOST)
const IN_CHILD: ElementPlace = { ...HOST_TARGET, frames: [{ iframeId: 'child', frameUrlIncludes: '/iframe-host/child.html' }] }

test.use({
  needsOsFocus: true,
  testProjectFiles: {
    [STATIC]: corpus('static-design/index.html'),
    [HOST]: corpus('iframe-host/index.html'),
    [CHILD]: corpus('iframe-host/child.html'),
    'comments/iframe-host/grandchild.html': corpus('iframe-host/grandchild.html'),
    'comments/iframe-host/ignored/page.html': corpus('iframe-host/ignored/page.html'),
    'notes.md': '# Notes\n'
  }
})

/** The terminal's id that the window's bridge lists last (the one just opened). */
async function lastTerminalId(window: Page): Promise<string> {
  const id = await window.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the preload bridge, untyped in e2e
    const listed = await (window as any).api.terminal.list()
    const ids: string[] = listed.success ? listed.terminals.map((t: { id: string }) => t.id) : []
    return ids[ids.length - 1] ?? null
  })
  if (id === null) throw new Error('No terminal is open')
  return id
}

/**
 * Open a terminal, run the stub agent in it and focus it, so it is the most
 * recently focused terminal (D25) and the shell guard reads an agent, not a
 * shell. Returns the terminal page.
 */
async function startAgent(window: Page): Promise<TerminalPage> {
  const terminal = new TerminalPage(window)
  await terminal.open()
  await terminal.waitForPrompt()
  await terminal.sendCommand(ECHO_AGENT.command)
  const id = await lastTerminalId(window)
  // By name, not by kind alone: `stty -echo`, which runs first on macOS and Linux, reads as an agent too, and the
  // shell is in front for a moment between it and `cat` (ECHO_AGENT).
  await expect
    .poll(
      () =>
        window.evaluate(async (tid) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the preload bridge, untyped in e2e
          const { kind, process } = (await (window as any).api.browserTab.targetStatus(tid)) as { kind: string; process: string | null }
          return { kind, process }
        }, id),
      { timeout: PREVIEW_BUDGET_MS, message: 'the terminal reads as the echo agent' }
    )
    .toEqual({ kind: 'agent', process: ECHO_AGENT.name })
  return terminal
}

test.describe('#507 #509 Select mode in the HTML Preview', () => {
  test('Ask → Cancel: native focus is back on the page and the same element is still outlined (F9)', async ({
    appWithTestProject,
    windowWithTestProject
  }) => {
    const app = appWithTestProject
    const page = windowWithTestProject
    const preview = new HtmlPreviewPage(page, app)
    const chrome = new CommentChrome(page, preview, 'index.html')
    const panelId = await openCommentPage(preview, app, STATIC, STATIC_TITLE)
    const tab = selectModeTab.html(chrome, app, panelId, STATIC_TARGET)
    await tab.on()

    await clickElement(app, 'team-copy', 'left', STATIC_TARGET)
    await expect(tab.menu()).toBeVisible({ timeout: PREVIEW_BUDGET_MS })
    await expect(tab.menu().getByRole('menuitem')).toHaveText(['Add comment', 'Explain', 'Ask', 'Change', 'Prompt'])
    // #530 "HTML preview – accessible name: kind and name" (the page's words, passed through main).
    await expect(tab.menu()).toHaveAccessibleName(/^Paragraph “For five people/)
    expect(await bannedPhrasesIn(page), 'the menu says no old mode name').toEqual([])
    await tab.choose('Ask')

    const dialog = page.getByRole('dialog', { name: 'Ask' })
    await expect(dialog).toBeVisible({ timeout: PREVIEW_BUDGET_MS })
    // #530 slice 6: the shared modal dialog, with the element in its context box (its kind and name, file and line –
    // frame #dialog-change: `Button “Dark mode”`, never the code).
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    const context = dialog.getByTestId(CONTEXT_BOX_TEST_ID)
    await expect(context).toContainText(/Paragraph “For five people/)
    await expect(context).not.toContainText('#team-copy')
    await expect(context).toContainText(/index\.html, line \d+/)
    // A main thumbnail, when there is one, is a PNG drawn as decoration only.
    for (const picture of await context.locator('img').all()) {
      await expect(picture).toHaveAttribute('src', /^data:image\/png;base64,/)
      await expect(picture).toHaveAttribute('alt', '')
    }
    // QG A9: the window took the keyboard back from the page before the dialog opened – typing reaches the field
    // with no click.
    await page.keyboard.type('abc')
    await expect(dialog.getByRole('textbox', { name: 'Your question' })).toHaveValue('abc')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0, { timeout: PREVIEW_BUDGET_MS })

    await bringAppToFront(app)
    await expect
      .poll(async () => (await focusState(app, STATIC_TARGET))?.preview ?? null, {
        timeout: PREVIEW_BUDGET_MS,
        message: 'native keyboard focus is back in the page'
      })
      .toBe(true)
    await expect(tab.toggle()).toHaveAttribute('aria-pressed', 'true')
    const box = await waitForBox(app, 'team-copy', STATIC_TARGET)
    await expect
      .poll(async () => {
        const read = await htmlOutline(app, box, STATIC_TARGET)
        return read === null ? null : Math.round(read.lineScreenPx)
      }, { timeout: PREVIEW_BUDGET_MS, message: 'the same element is still outlined' })
      .toBe(2)
  })

  test('Explain: one paste to the focused terminal holds the file, the DOM path and the excerpt inside the untrusted fence', async ({
    appWithTestProject,
    windowWithTestProject
  }) => {
    test.skip(process.platform === 'win32', 'The stub agent is cat in a POSIX shell (macOS and Linux)')
    const app = appWithTestProject
    const page = windowWithTestProject
    const terminal = await startAgent(page)
    const preview = new HtmlPreviewPage(page, app)
    const chrome = new CommentChrome(page, preview, 'index.html')
    const panelId = await openCommentPage(preview, app, STATIC, STATIC_TITLE)
    const tab = selectModeTab.html(chrome, app, panelId, STATIC_TARGET)
    await tab.on()

    await clickElement(app, 'team-copy', 'left', STATIC_TARGET)
    await expect(tab.menu()).toBeVisible({ timeout: PREVIEW_BUDGET_MS })
    await tab.choose('Explain')
    await expect(tab.announcer()).toHaveText(/^Sent Explain to /, { timeout: PREVIEW_BUDGET_MS })

    await expect
      .poll(async () => (await terminal.readScreen()).lines.join('\n'), { timeout: PREVIEW_BUDGET_MS, message: 'the prompt reached the terminal' })
      .toMatch(/DOM path: html[^\n]*p#team-copy/)
    const screen = (await terminal.readScreen()).lines.join('\n')
    // `{{filePath}}` is the file's full path (docs/prompts/template-syntax.md): it ends with the project path.
    expect(screen).toMatch(fileLine(STATIC))
    expect(screen).toMatch(/ERFANA-UNTRUSTED-[0-9a-f]{32}/)
    expect(screen).toContain('id="team-copy"')
  })

  test('a frame pick: Explain sends the frame\'s own file and the element\'s DOM path (M35)', async ({ appWithTestProject, windowWithTestProject }) => {
    test.skip(process.platform === 'win32', 'The stub agent is cat in a POSIX shell (macOS and Linux)')
    const app = appWithTestProject
    const page = windowWithTestProject
    const terminal = await startAgent(page)
    const preview = new HtmlPreviewPage(page, app)
    const chrome = new CommentChrome(page, preview, 'index.html')
    const panelId = await openCommentPage(preview, app, HOST, HOST_TITLE)
    const tab = selectModeTab.html(chrome, app, panelId, HOST_TARGET)
    await tab.on()
    await expect.poll(async () => (await elementBox(app, 'child-note', IN_CHILD)) !== null, { timeout: PREVIEW_BUDGET_MS }).toBe(true)

    await clickElement(app, 'child-note', 'left', IN_CHILD)
    await expect(tab.menu()).toBeVisible({ timeout: PREVIEW_BUDGET_MS })
    await tab.choose('Explain')
    await expect(tab.announcer()).toHaveText(/^Sent Explain to /, { timeout: PREVIEW_BUDGET_MS })
    await expect
      .poll(async () => (await terminal.readScreen()).lines.join('\n'), { timeout: PREVIEW_BUDGET_MS, message: 'the frame pick reached the terminal' })
      .toMatch(/DOM path: html[^\n]*p#child-note/)
    expect((await terminal.readScreen()).lines.join('\n')).toMatch(fileLine(CHILD))
  })
})
