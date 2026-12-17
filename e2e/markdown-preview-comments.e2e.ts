// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Markdown Preview comments, end to end (spec 024 commit 13): the real app,
 * the real file on disk.
 *
 * - **Round trip** – Select mode, a click on a paragraph, Add comment in the
 *   Select menu (#509 D17), the identity step,
 *   Save: the `<!-- erfana:comment v1 … -->` block is on disk and an icon is
 *   drawn; the icon opens the thread: reply, resolve, re-open, delete – and
 *   the file is the original again, byte for byte.
 * - **024-AC-029** – keyboard only: the mode shortcut, Tab and Alt+Down to a
 *   list item, Enter, Add comment, Ctrl/Cmd+Enter to save, Esc to leave.
 * - **Select mode (#507)** – Cmd/Ctrl+E toggles, a second press opens the
 *   Select menu for the hovered block (D16); typed in Monaco in a split view it
 *   does nothing (M29); a tab switch ends the mode (D23); the mode tab follows
 *   focus into the menu and the prompt dialog, and Cancel hands focus back
 *   to the block (D20, F9).
 * - **024-AC-006** – the comment tools and the overlay live in the
 *   preview-only view only; the editor and split views show none, and turning
 *   "Comments in Markdown preview" off removes them. This is E-020's
 *   successor ("has a comment entry when the setting is on, none when off").
 * - **024-AC-016** – an unsaved edit pauses comments: the band offers Save
 *   {file}, the toggle is unavailable, and saving brings Select mode back.
 * - **024-AC-005** (commit 14) – words selected and commented from the
 *   right-click menu, and by a drag in Select mode and the Comment button:
 *   `anchor.sel` is on disk and the words are marked.
 * - **C-15, C-20 (Markdown), #509 M33** – the quieter toolbar and the
 *   drawer's icons checkbox, the three-cell filter and the sort menu, and a
 *   click on commented words offering Open thread first in the Select menu.
 * - **024-AC-001 (Markdown)** – the Playwright half of the shared overlay
 *   suite: each pin sits where the shared pin rule puts it for its block and
 *   takes the hit there, and commented words carry the underline mark.
 *
 * Local gate only (e2e is not a required check). Condition-based waits only.
 */

import * as fsp from 'fs/promises'
import * as path from 'path'
import { test, expect, CLIPBOARD_TAG } from './fixtures/index'
import { expectCentredInWindow } from './pages/dialog.page'
import { KeyboardHelper } from './pages/keyboard.helper'
import { MarkdownCommentsPage, MD_COMMENT_BUDGET_MS } from './pages/markdown-comments.page'
import { MonacoPage } from './pages/monaco.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { TabBarPage } from './pages/tab-bar.page'
import { reviewer, setGlobalSetting } from './pages/html-preview.comments-ui'
import { TEST_IDS } from '../src/renderer/src/constants/testids'
import { CONTEXT_BOX_TEST_ID } from '../src/renderer/src/components/Dialog/dialogTestIds'
import { ACCENT_RGB, barRowsIn, type BarRows } from './utils/bar-rows'
import { toastOfType } from './utils/toast'
import { PIN_BOX_PX, placePin, type Box } from '../src/shared/comments/overlayCore/pinLayout'

const FILE = 'review.md'
const TEXT = [
  '# Review',
  '',
  'First paragraph of the review.',
  '',
  '- alpha',
  '- beta release notes',
  '',
  'Closing paragraph.',
  '',
  '| Name | Team |',
  '| --- | --- |',
  '| Ada | Core |',
  '| Lin | Docs |',
  ''
].join('\n')

const NAME = 'Reviewer Md13 Kq52'
const NOTE = 'MdNote-13-Hv38: tighten this paragraph'
const REPLY = 'MdReply-13-Pz04: agreed'
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
/** Select mode's chord (#507 D16, M29). */
const SELECT_KEY = process.platform === 'darwin' ? 'Meta+KeyE' : 'Control+KeyE'
/** The old chord, kept as an alias for one release. */
const MODE_KEY = process.platform === 'darwin' ? 'Meta+Alt+KeyM' : 'Control+Alt+KeyM'

const FOLD = 'fold.md'
const FOLD_TEXT = 'Intro paragraph.\n\nFolded paragraph.\n\nEnd paragraph.\n'

// Fresh renderer storage: the side panels' widths persist in `localStorage`,
// which is worker-scoped, so a test that squeezed the editor (e.g.
// html-preview-bounds) left wide side panels for the next test in the worker,
// and the preview could stay under the drawer's 640 px full-width breakpoint
// even in an 1800 px window.
test.use({ testProjectFiles: { [FILE]: TEXT, [FOLD]: FOLD_TEXT }, resetRendererStorage: true })

test.describe('Markdown Preview comments', () => {
  test.afterEach(async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    await setGlobalSetting(page, 'comments', { identityNoticeSeen: false })
    await setGlobalSetting(page, 'markdownPreview', { comments: { enabled: true } })
  })

  /** Open the file from the tree: it lands in the preview-only view. */
  async function openReview(page: Parameters<typeof setGlobalSetting>[0]): Promise<MarkdownCommentsPage> {
    const md = new MarkdownCommentsPage(page)
    await new ProjectTreePage(page).fileRow(FILE).click()
    await md.editor.waitForReady()
    await expect(md.target('p', 3)).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await md.waitForComments()
    return md
  }

  test('add a comment on a paragraph, reply, resolve, re-open and delete: the file comes back byte for byte', async ({
    windowWithTestProject,
    testProject
  }) => {
    const page = windowWithTestProject
    const file = path.join(testProject.path, FILE)
    const original = await fsp.readFile(file)
    const md = await openReview(page)

    await md.modeOn()
    await md.addCommentOn(md.target('p', 3))
    await md.saveNewComment(NOTE, FILE, NAME)
    const written = await fsp.readFile(file, 'utf-8')
    expect(written).toContain('<!-- erfana:comment v1')
    expect(written).toContain(NOTE)
    expect(written).toContain(NAME)
    // A new block goes directly before its target, so the paragraph moved down by the block's lines.
    // (The block quotes the paragraph too, so the paragraph is the line that is nothing else.)
    const lines = written.split('\n')
    const paragraphLine = lines.indexOf('First paragraph of the review.') + 1
    expect(lines.findIndex(line => line.startsWith('<!-- erfana:comment v1')) + 1).toBeLessThan(paragraphLine)
    // The preview renders the block as nothing; one icon marks the paragraph.
    await expect(md.content()).not.toContainText('erfana:comment')
    await expect(md.icons()).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.icons().first()).toHaveAccessibleName(`1 comment on paragraph, line ${paragraphLine}. Open.`)

    // The icon opens the thread outside Select mode too.
    await md.modeButton().click()
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'false')
    await md.icons().first().click()
    const win = md.window()
    await expect(win).toHaveAttribute('data-view', 'threads', { timeout: MD_COMMENT_BUDGET_MS })
    await expect(win.getByTestId('comment-message')).toHaveCount(1)

    await page.getByTestId('comment-reply-field').fill(REPLY)
    await page.getByTestId('comment-reply').click()
    await expect(win.getByTestId('comment-message')).toHaveCount(2, { timeout: MD_COMMENT_BUDGET_MS })
    expect(await fsp.readFile(file, 'utf-8')).toContain(REPLY)

    await page.getByTestId('comment-resolve').click()
    await expect(win.getByTestId('comment-resolved-thread')).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.announce()).toHaveText('Comment resolved.', { timeout: MD_COMMENT_BUDGET_MS })
    expect(await fsp.readFile(file, 'utf-8')).toContain(`status: resolved by ${NAME}`)
    await page.getByTestId('comment-reopen').click()
    await expect(md.announce()).toHaveText('Comment reopened.', { timeout: MD_COMMENT_BUDGET_MS })

    // Deleting the first message deletes the thread; the bytes come back.
    await md.messageAction(0, 'Delete')
    await page.getByTestId('comment-delete-confirm').click()
    await expect(win).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
    await expect.poll(async () => (await fsp.readFile(file)).equals(original), { timeout: MD_COMMENT_BUDGET_MS }).toBe(true)
    await expect(md.icons()).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
  })

  test('P-F01 a first Reply on a teammate\'s file asks for the name, then sends itself', async ({
    windowWithTestProject,
    testProject
  }) => {
    const page = windowWithTestProject
    const file = path.join(testProject.path, FILE)
    const md = await openReview(page)
    await md.modeOn()
    await md.addCommentOn(md.target('p', 3))
    await md.saveNewComment(NOTE, FILE, NAME)
    await expect(md.icons()).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    // Now as someone who received the file: the notice was never shown to them.
    await setGlobalSetting(page, 'comments', { identityNoticeSeen: false })
    await md.modeButton().click()
    await md.icons().first().click()
    const win = md.window()
    await expect(win).toHaveAttribute('data-view', 'threads', { timeout: MD_COMMENT_BUDGET_MS })
    await page.getByTestId('comment-reply-field').fill(REPLY)
    await page.getByTestId('comment-reply').click()
    await expect(win).toHaveAttribute('data-view', 'identity')
    await page.getByTestId('comment-identity-name').fill(NAME)
    await page.getByTestId('comment-identity-continue').click()
    await expect(win.getByTestId('comment-message')).toHaveCount(2, { timeout: MD_COMMENT_BUDGET_MS })
    expect(await fsp.readFile(file, 'utf-8')).toContain(REPLY)
  })

  test('024-AC-029 keyboard only: the shortcut, Tab to select and to move, Alt+Down to a list item, one Enter, Add comment, save, Esc twice', async ({
    windowWithTestProject,
    testProject
  }) => {
    const page = windowWithTestProject
    await setGlobalSetting(page, 'comments', reviewer(NAME))
    const file = path.join(testProject.path, FILE)
    const md = await openReview(page)

    await page.keyboard.press(SELECT_KEY)
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'true', { timeout: MD_COMMENT_BUDGET_MS })
    // Focus moves to the first target in view: the heading.
    await expect(md.target('h1', 1)).toBeFocused({ timeout: MD_COMMENT_BUDGET_MS })
    // Owner decision 2026-12-17: with nothing selected the first move key – Tab is one, like an arrow – selects the
    // focused heading: its outline stays and the "…" bubble shows, no menu opens – and moves nothing.
    await page.keyboard.press('Tab')
    await md.waitForSelected(md.target('h1', 1))
    await expect(md.target('h1', 1)).toBeFocused()
    await expect(md.selectMenu()).toHaveCount(0)
    // The next Tab moves the selection, and focus with it, to the next block at the same level.
    await page.keyboard.press('Tab')
    await expect(md.target('p', 3)).toBeFocused()
    await md.waitForSelected(md.target('p', 3))
    // C-10: the step names the kind, line and opening words (was "Showing paragraph, line 3.").
    await expect(md.announce()).toHaveText(
      'Paragraph, line 3: “First paragraph of the review.”. Enter or Shift+F10 for actions.'
    )
    await page.keyboard.press('Tab')
    await expect(md.target('ul', 5)).toBeFocused()
    await md.waitForSelected(md.target('ul', 5))
    await expect(md.selectMenu()).toHaveCount(0)
    // An arrow moves the selection too: Down to the list's first item.
    await page.keyboard.press('Alt+ArrowDown')
    await expect(md.target('li', 5)).toBeFocused()
    await md.waitForSelected(md.target('li', 5))
    await expect(md.modeTab()).toHaveText('Select mode · List item, line 5 · Esc to leave')

    // #509 D17: Enter after a move opens the Select menu with one press; its first item, Add comment, has focus.
    await page.keyboard.press('Enter')
    await expect(md.selectMenu()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.selectMenu()).toHaveAccessibleName('List item, line 5')
    await expect(md.modeTab()).toHaveText('Esc closes the menu')
    await expect(md.selectMenu().getByTestId(TEST_IDS.COMMENT_MENU_ADD)).toBeFocused()
    await page.keyboard.press('Enter')
    const win = md.window()
    await expect(win).toHaveAttribute('data-view', 'new', { timeout: MD_COMMENT_BUDGET_MS })
    // #530 slice 7: the title is the action; the context box names the target.
    await expect(win.getByTestId('comment-window-title')).toHaveText('Add comment')
    await expect(win.locator('.erf-context-box__name')).toHaveText('List item')
    await expect(page.getByTestId('comment-new-field')).toBeFocused()
    await page.keyboard.insertText(NOTE)
    await page.keyboard.press(`${MOD}+Enter`)
    await expect(win).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
    await expect.poll(async () => (await fsp.readFile(file, 'utf-8')).includes(NOTE), { timeout: MD_COMMENT_BUDGET_MS }).toBe(true)

    // Focus came back to the list item. The block went in above the item, so the redraw after the save moves it
    // down: find it by its words, not its line. Esc clears the selection first, then leaves Select mode for the toggle
    // (owner decisions 2026-12-16: the selection stays after the action).
    await expect(md.content().locator('li', { hasText: 'alpha' })).toBeFocused({ timeout: MD_COMMENT_BUDGET_MS })
    await page.keyboard.press('Escape')
    await expect(md.actionsBubble()).toHaveCount(0)
    await expect(md.selectedOutline()).toHaveCount(0)
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'false')
    await expect(md.modeButton()).toBeFocused()
  })

  test('A-15, K-12 keyboard only: the first Tab selects, then Tab stays at its level and says so; Alt+Down always goes to the first child', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    // The old chord still turns Select mode on, for one release (#507 D16).
    await page.keyboard.press(MODE_KEY)
    await expect(md.target('h1', 1)).toBeFocused({ timeout: MD_COMMENT_BUDGET_MS })
    // Owner decision 2026-12-17: the first move key selects the focused heading and moves nothing; the next two Tabs
    // move the selection along the level to the list, and Down goes to its first item.
    await page.keyboard.press('Tab')
    await md.waitForSelected(md.target('h1', 1))
    await expect(md.target('h1', 1)).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await expect(md.target('ul', 5)).toBeFocused()
    await md.waitForSelected(md.target('ul', 5))
    await page.keyboard.press('Alt+ArrowDown')
    await expect(md.target('li', 5)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(md.target('li', 6)).toBeFocused()
    await page.keyboard.press('Alt+ArrowUp')
    await expect(md.target('ul', 5)).toBeFocused()
    // Down is always the first child – there is no way back to the item Up came from.
    await page.keyboard.press('Alt+ArrowDown')
    await expect(md.target('li', 5)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(md.target('li', 6)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(md.target('li', 6)).toBeFocused()
    await expect(md.announce()).toHaveText('Last list item at this level – Up for the parent.')
  })

  test('I-25, K-26 Alt+F9 from the toolbar: with no comment it says so, in the panel, with no mouse', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    await md.modeButton().focus()
    await page.keyboard.press('Alt+F9')
    // The tab's one polite region says it (#530 – one announcement region per tab).
    await expect(md.announce()).toHaveText('No comments to go to.')
    await expect(md.modeButton()).toBeFocused()
  })

  test('I-1 Esc leaves Select mode from the toolbar after a mouse click on the toggle', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    await md.modeOn()
    await expect(md.modeButton()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'false')
    await expect(md.modeTab()).toHaveCount(0)
    await expect(md.modeButton()).toBeFocused()
  })

  test('I-3 after a cancelled Select menu the outline follows the pointer: the tab names what a click would hit', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    await setGlobalSetting(page, 'comments', reviewer(NAME))
    const md = await openReview(page)
    await md.modeOn()
    await md.openSelectMenuOn(md.target('p', 3))
    await expect(md.selectMenu()).toHaveAccessibleName('Paragraph, line 3')
    await page.keyboard.press('Escape')
    await expect(md.selectMenu()).toHaveCount(0)
    await expect(md.window()).toHaveCount(0)
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'true')
    // Esc closed the menu only: the paragraph stays selected (owner decisions 2026-12-16).
    await expect(md.actionsBubble()).toBeVisible()
    await expect(md.modeTab()).toHaveText('Select mode · Paragraph, line 3 · Esc to leave')
    await md.target('h1', 1).hover()
    await expect(md.modeTab()).toHaveText('Select mode · H1 heading, line 1 · Esc to leave')
    await md.addCommentOn(md.target('h1', 1))
    await expect(md.window().getByTestId('comment-window-title')).toHaveText('Add comment', { timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.window().locator('.erf-context-box__name')).toContainText('H1 heading')
  })

  test('#507 D16 a second Cmd/Ctrl+E opens the Select menu for the hovered block; Ask then Cancel puts focus back on it', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    await md.preview().focus()
    await page.keyboard.press(SELECT_KEY)
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'true', { timeout: MD_COMMENT_BUDGET_MS })
    await md.target('p', 3).hover()
    await expect(md.modeTab()).toHaveText('Select mode · Paragraph, line 3 · Esc to leave')
    await page.keyboard.press(SELECT_KEY)
    await expect(md.selectMenu()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.selectMenu()).toHaveAccessibleName('Paragraph, line 3')
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'true')
    // F9: a prompt dialog opened from the menu and cancelled hands focus back to the block, still outlined.
    await md.selectMenu().getByRole('menuitem', { name: 'Ask' }).click()
    const dialog = page.getByRole('dialog', { name: 'Ask' })
    await expect(dialog).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    // #530 QG M7: a dialog shows no Select label.
    await expect(md.modeTab()).toHaveCount(0)
    // #530 slice 6: the context box names the block and its line, beside an inert, unread copy of it (QG SEC-13).
    const context = dialog.getByTestId(CONTEXT_BOX_TEST_ID)
    await expect(context).toContainText('Paragraph')
    await expect(context.locator('.erf-context-box__line').first()).toHaveText('review.md, line 3')
    const picture = context.locator('.erf-block-picture')
    await expect(picture).toHaveAttribute('aria-hidden', 'true')
    await expect(picture).toHaveAttribute('inert', '')
    await expect(picture.locator('script, iframe, input, button')).toHaveCount(0)
    // Typing reaches the field with no click (QG A9).
    await page.keyboard.type('abc')
    await expect(dialog.getByRole('textbox', { name: 'Your question' })).toHaveValue('abc')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(md.target('p', 3)).toBeFocused()
    await expect(md.modeTab()).toHaveText('Select mode · Paragraph, line 3 · Esc to leave')
  })

  test('#507 M29 Cmd/Ctrl+E typed in the editor of a split view leaves Select mode off', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    const monaco = new MonacoPage(page, new KeyboardHelper(page))
    await md.editor.setViewMode('split')
    await monaco.waitForReady()
    await monaco.focus()
    await page.keyboard.press(SELECT_KEY)
    await md.editor.setViewMode('preview')
    await md.waitForComments()
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'false')
    await expect(md.modeTab()).toHaveCount(0)
  })

  test('#507 D23 switching to another tab ends Select mode; coming back finds it off', async ({
    windowWithTestProject,
    testProject
  }) => {
    const page = windowWithTestProject
    await fsp.writeFile(path.join(testProject.path, 'other.md'), '# Other\n')
    const md = await openReview(page)
    await md.modeOn()
    const tabs = new TabBarPage(page)
    await new ProjectTreePage(page).fileRow('other.md').click()
    await tabs.expectActive('other.md')
    await tabs.activate(FILE)
    await md.waitForComments()
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'false', { timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.modeTab()).toHaveCount(0)
  })

  test('024-AC-006 comment tools show in the preview-only view only, and not at all with the setting off', async ({
    windowWithTestProject
  }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    await md.modeOn()

    await md.editor.setViewMode('split')
    await expect(md.modeButton()).toHaveCount(0)
    await expect(md.overlay()).toHaveCount(0)
    await md.editor.setViewMode('editor')
    await expect(md.modeButton()).toHaveCount(0)
    await md.editor.setViewMode('preview')
    await md.waitForComments()
    // Select mode does not survive leaving the view.
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'false')

    await setGlobalSetting(page, 'markdownPreview', { comments: { enabled: false } })
    await expect(md.modeButton()).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.overlay()).toHaveCount(0)
    await expect(md.preview()).not.toHaveAttribute('tabindex', '0')
    await md.target('p', 3).click({ button: 'right' })
    await expect(page.getByTestId('comment-menu-comment-on')).toHaveCount(0)
    await page.keyboard.press('Escape')

    await setGlobalSetting(page, 'markdownPreview', { comments: { enabled: true } })
    await md.waitForComments()
  })

  test('024-AC-016 an unsaved edit pauses comments; Save {file} brings them back', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    const tabs = new TabBarPage(page)
    const monaco = new MonacoPage(page, new KeyboardHelper(page))
    const band = md.pausedBand()
    let attempt = 0

    // Autosave may write the edit first: retry with a fresh edit until the band is caught up.
    await expect(async () => {
      await md.editor.setViewMode('editor')
      await monaco.waitForReady()
      await monaco.focus()
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
      // `insertText`: Monaco drops single keystrokes during re-layout (monaco.page.ts).
      await page.keyboard.insertText(`\nUnsaved line ${++attempt}.\n`)
      await expect(tabs.dirtyDot(FILE)).toBeVisible()
      await md.editor.setViewMode('preview')
      await expect(band).toBeVisible({ timeout: 1000 })
      await expect(band).toHaveAttribute('data-state', 'paused')
      await expect(band).toContainText(`${FILE} has unsaved changes. Save the file to change comments.`)
      await expect(md.modeButton()).toHaveAttribute('aria-disabled', 'true')
      await expect(md.modeButton()).toHaveAttribute('data-tip', /^Select mode is unavailable: /)
      await band.getByTestId('comment-host-paused-save').click({ timeout: 1000 })
    }).toPass({ timeout: MD_COMMENT_BUDGET_MS * 2 })

    await expect(band).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
    await expect(tabs.dirtyDot(FILE)).toHaveCount(0)
    await expect(md.modeButton()).not.toHaveAttribute('aria-disabled', 'true')
    await md.modeOn()
  })

  test('024-AC-005 (a) select words, Add comment in the Selection menu, save: anchor.sel is on disk and the words are marked', async ({
    windowWithTestProject,
    testProject
  }) => {
    const page = windowWithTestProject
    const file = path.join(testProject.path, FILE)
    const md = await openReview(page)

    await md.addCommentOnWords('p', 3, 'paragraph of')
    await md.passIdentity(NAME)
    await expect(md.window().getByTestId(TEST_IDS.COMMENT_WORDS)).toHaveText('Comment on: “paragraph of”')
    await md.saveNewComment(NOTE, FILE, NAME)

    const written = await fsp.readFile(file, 'utf-8')
    expect(written).toContain('"sel":{"exact":"paragraph of","prefix":"First ","suffix":" the review."}')
    await expect.poll(() => md.markedWords(), { timeout: MD_COMMENT_BUDGET_MS }).toEqual(['paragraph of'])
  })

  test('024-AC-005 (b) in Select mode a drag selects words in a list item; a click on them, Add comment, saves them', async ({
    windowWithTestProject,
    testProject
  }) => {
    const page = windowWithTestProject
    const file = path.join(testProject.path, FILE)
    const md = await openReview(page)
    await md.modeOn()

    // A real drag across the list item's word: press at its start, release at its end.
    const item = md.target('li', 6)
    const box = (await item.boundingBox())!
    const word = await md.selectWords('li', 6, 'beta')
    await page.evaluate(() => window.getSelection()?.removeAllRanges())
    await page.mouse.move(box.x + 2, word.y)
    await page.mouse.down()
    await page.mouse.move(word.right + 1, word.y, { steps: 5 })
    await page.mouse.up()
    // A drag is no pick: no window and no menu; the words stay selected (#530 – no Comment chip).
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString() ?? '')).toContain('beta')
    await expect(md.window()).toHaveCount(0)
    await md.addCommentOnSelection()
    await md.passIdentity(NAME)
    await expect(md.window().getByTestId(TEST_IDS.COMMENT_WORDS)).toContainText('beta')
    await md.saveNewComment(NOTE, FILE, NAME)

    const written = await fsp.readFile(file, 'utf-8')
    expect(written).toMatch(/"sel":\{"exact":"[^"]*beta"/)
  })

  /** A drag from `from`'s text in one target to `to`'s in another, as a person makes it. */
  async function dragBetween(page: Parameters<typeof setGlobalSetting>[0], from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
    await page.evaluate(() => window.getSelection()?.removeAllRanges())
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
  }

  test('I-16 a drag across two list items saves on the list, with the words; main keeps them', async ({ windowWithTestProject, testProject }) => {
    const page = windowWithTestProject
    const file = path.join(testProject.path, FILE)
    const md = await openReview(page)
    // Comments on words are a Select mode action (#530 A6, UAT 10).
    await md.modeOn()

    const from = await md.selectWords('li', 5, 'alpha')
    const to = await md.selectWords('li', 6, 'release')
    await dragBetween(page, from, to)
    await md.addCommentOnSelection()
    await md.passIdentity(NAME)
    await expect(md.window().locator('.erf-context-box__name')).toHaveText('List')
    await expect(md.window()).not.toContainText('list item where')
    await md.saveNewComment(NOTE, FILE, NAME)

    const written = await fsp.readFile(file, 'utf-8')
    expect(written).toMatch(/"sel":\{"exact":"[^"]*a beta r[^"]*"/)
  })

  test('I-16 a drag across two table cells in a row saves on the row, with the words', async ({ windowWithTestProject, testProject }) => {
    const page = windowWithTestProject
    const file = path.join(testProject.path, FILE)
    const md = await openReview(page)
    await md.modeOn()

    const from = await md.selectWordsIn(md.content().locator('td', { hasText: 'Ada' }), 'Ada')
    const to = await md.selectWordsIn(md.content().locator('td', { hasText: 'Core' }), 'Core')
    await dragBetween(page, from, to)
    await md.addCommentOnSelection()
    await md.passIdentity(NAME)
    await md.saveNewComment(NOTE, FILE, NAME)

    const written = await fsp.readFile(file, 'utf-8')
    expect(written).toContain('"sel":')
    expect(written).toMatch(/"exact":"[^"]*da[^"]*Co/)
  })

  test('I-22 outside Select mode a right-click away from a selection is about what is under the pointer; in Select mode a right-click does nothing and a click selects what is under the pointer', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    const closing = (await md.content().locator('p', { hasText: 'Closing paragraph.' }).boundingBox())!
    const y = closing.y + closing.height / 2

    // Outside Select mode the menu is the basic one (#530 A6): away from the selected words its Copy is greyed out.
    await md.selectWords('p', 3, 'paragraph of')
    await page.mouse.click(closing.x + closing.width - 4, y, { button: 'right' })
    const basic = page.getByRole('menu', { name: 'Preview actions' })
    await expect(basic).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(basic.getByTestId(TEST_IDS.CONTEXT_MENU_ITEM_COPY)).toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('Escape')
    await expect(basic).toHaveCount(0)

    // In Select mode a right-click does nothing at all (owner decision 2): no Select menu, no basic menu. A later
    // hover's label proves the preview handled the press before the menus are counted.
    await md.modeOn()
    await md.selectWords('p', 3, 'paragraph of')
    await page.mouse.click(closing.x + closing.width - 4, y, { button: 'right' })
    await md.target('h1', 1).hover()
    await expect(md.modeTab()).toHaveText('Select mode · H1 heading, line 1 · Esc to leave')
    await expect(md.selectMenu()).toHaveCount(0)
    await expect(basic).toHaveCount(0)
    await expect(md.window()).toHaveCount(0)

    // A left click away from the words selects what is under the pointer – the closing paragraph, not the words:
    // its bubble's Select menu names it.
    await page.mouse.click(closing.x + closing.width - 4, y)
    await expect(md.actionsBubble()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.selectMenu()).toHaveCount(0)
    await md.actionsBubble().click()
    await expect(md.selectMenu()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.selectMenu()).toHaveAccessibleName(/^Paragraph, line \d+$/)
    await page.keyboard.press('Escape')
    await expect(md.selectMenu()).toHaveCount(0)

    // A right-click on a bare word does nothing either: still no menu of any kind.
    await page.evaluate(() => window.getSelection()?.removeAllRanges())
    await page.mouse.click(closing.x + 20, y, { button: 'right' })
    await md.target('p', 3).hover()
    await expect(md.modeTab()).toHaveText('Select mode · Paragraph, line 3 · Esc to leave')
    await expect(md.selectMenu()).toHaveCount(0)
    await expect(basic).toHaveCount(0)
  })

  /** Comment on a target in Select mode and leave the mode on. */
  async function commentOn(md: MarkdownCommentsPage, tag: string, line: number): Promise<void> {
    await md.modeOn()
    await md.addCommentOn(md.target(tag, line))
    await md.saveNewComment(NOTE, FILE, NAME)
  }

  test('C-20 (Markdown) a quieter toolbar: Select mode and an icon count; icons and underlines are the drawer checkbox', async ({
    windowWithTestProject
  }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    // No "Show comment icons" tool in the row; with no comments the count is named "Comments".
    await expect(md.editor.toolbar().getByTestId(TEST_IDS.COMMENT_TOOL_ICONS)).toHaveCount(0)
    await expect(md.listButton()).toHaveAccessibleName('Comments')
    await commentOn(md, 'li', 5)
    await expect(md.listButton()).toHaveAccessibleName('1 comment', { timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.listButton()).toHaveText('1')
    await expect(md.listButton()).toHaveAttribute('data-tip', '1 comment')

    await md.listButton().click()
    await expect(md.listButton()).toHaveAttribute('aria-expanded', 'true')
    await expect(md.drawer()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.icons()).toHaveCount(1)
    await md.iconsCheckbox().uncheck()
    await expect(md.icons()).toHaveCount(0)
    await md.iconsCheckbox().check()
    await expect(md.icons()).toHaveCount(1)
  })

  test('the drawer fills a narrow preview, as in the HTML preview, and goes back beside the page when it is wide', async ({
    windowWithTestProject,
    appWithTestProject
  }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    const setWidth = (width: number): Promise<void> =>
      appWithTestProject.evaluate(async ({ BrowserWindow }, w) => {
        await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
        return BrowserWindow.getAllWindows()[0].setSize(w, 800)
      }, width)
    const widthOf = async (selector: string): Promise<number> => (await page.locator(selector).first().boundingBox())?.width ?? 0
    await setWidth(1800)
    await md.listButton().click()
    await expect(md.drawer()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.drawer()).not.toHaveClass(/erf-comment-drawer--full/)

    await setWidth(900)
    await expect(md.drawer()).toHaveClass(/erf-comment-drawer--full/)
    await expect.poll(async () => Math.round(await widthOf('.markdown-preview') - (await md.drawer().boundingBox())!.width)).toBe(0)

    await setWidth(1800)
    await expect(md.drawer()).not.toHaveClass(/erf-comment-drawer--full/)
  })

  test('C-15 (Markdown) the drawer filter is three cells on one row, and the sort menu orders the rows', async ({
    windowWithTestProject
  }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    await commentOn(md, 'p', 3)
    await md.listButton().click()
    await expect(md.drawer()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })

    await expect(md.filter('open')).toHaveText('Open 1')
    await expect(md.filter('resolved')).toHaveText('Resolved 0')
    await expect(md.filter('cantEdit')).toHaveText("Problems 0")
    // One row, equal widths: every cell shares the first cell's top and width (within a pixel).
    const boxes = await Promise.all((['open', 'resolved', 'cantEdit'] as const).map(which => md.filter(which).boundingBox()))
    for (const box of boxes) {
      expect(Math.abs(box!.y - boxes[0]!.y)).toBeLessThanOrEqual(1)
      expect(Math.abs(box!.width - boxes[0]!.width)).toBeLessThanOrEqual(1)
    }
    await expect(md.drawer().getByRole('radiogroup', { name: 'Show' })).toBeVisible()

    await expect(md.sortButton()).toHaveText(/Sort: File order/)
    await md.sortButton().click()
    const menu = page.getByRole('menu', { name: 'Sort comments' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem')).toHaveText(['File order', 'Changed first', 'Latest activity'])
    await menu.getByRole('menuitem', { name: 'Latest activity' }).click()
    await expect(md.sortButton()).toHaveText(/Sort: Latest activity/)
    await expect(md.sortButton()).toBeFocused()
  })

  test('#509 M33 (Markdown) in Select mode a click on commented words selects them; their bubble opens the Select menu with Open thread first', async ({
    windowWithTestProject
  }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    // Words in the first paragraph, commented from the Selection menu.
    await md.addCommentOnWords('p', 3, 'paragraph of')
    await md.saveNewComment(NOTE, FILE, NAME)
    // The words are "commented" once the list says so: the underline lands after "Comment saved".
    await expect.poll(() => md.markedWords(), { timeout: MD_COMMENT_BUDGET_MS }).toEqual(['paragraph of'])
    await md.modeOn()
    const marked = await md.selectWordsIn(md.content().locator('p', { hasText: 'First paragraph of the review.' }), 'paragraph of')
    await page.evaluate(() => window.getSelection()?.removeAllRanges())
    await page.mouse.click(marked.x, marked.y)
    const menu = md.selectMenu()
    await expect(md.actionsBubble()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(menu).toHaveCount(0)
    await md.actionsBubble().click()
    await expect(menu).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    const items = menu.getByRole('menuitem')
    await expect(items.nth(0)).toHaveText('Open thread')
    await expect(items.nth(1)).toHaveText('Add comment')
    await menu.getByTestId(TEST_IDS.COMMENT_MENU_OPEN_THREAD).click()
    const win = md.window()
    await expect(win).toHaveAttribute('data-view', 'threads', { timeout: MD_COMMENT_BUDGET_MS })
    await expect(win.getByTestId('comment-message').first()).toContainText(NOTE)
    await page.keyboard.press('Escape')
    await expect(win).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
    // A paragraph with no comment: the menu has no Open thread, and Add comment opens a new one.
    await md.openSelectMenuOn(md.content().locator('p', { hasText: 'Closing paragraph.' }))
    await expect(menu.getByTestId(TEST_IDS.COMMENT_MENU_OPEN_THREAD)).toHaveCount(0)
    await menu.getByTestId(TEST_IDS.COMMENT_MENU_ADD).click()
    await expect(win).toHaveAttribute('data-view', 'new', { timeout: MD_COMMENT_BUDGET_MS })
  })
  test('C-13 (Markdown) the stepper walks the open comments: Alt+F9, Resolve and next, then all resolved', async ({
    windowWithTestProject
  }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    await commentOn(md, 'p', 3)
    // "Comment saved" comes with the write's answer; the preview re-renders the written file after it. A click
    // before that picks the paragraph's old line, and the save is refused as "changed after you selected it".
    // The icon is drawn only on the re-rendered paragraph, so it marks the new text as on screen.
    await expect(md.icons()).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    // A second comment, found by its text: the first block moved the lines.
    await md.addCommentOn(md.content().locator('p', { hasText: 'Closing paragraph.' }))
    await expect(md.window()).toHaveAttribute('data-view', 'new', { timeout: MD_COMMENT_BUDGET_MS })
    await md.saveNewComment(NOTE, FILE, NAME)

    // C-13: both comments are in the list (two icons); the first icon opens their threads.
    await expect(md.icons()).toHaveCount(2, { timeout: MD_COMMENT_BUDGET_MS })
    await md.icons().first().click()
    const win = md.window()
    await expect(win).toHaveAttribute('data-view', 'threads', { timeout: MD_COMMENT_BUDGET_MS })
    const stepper = win.getByTestId(TEST_IDS.COMMENT_STEPPER)
    await expect(stepper).toContainText('1 of 2')
    await page.keyboard.press('Alt+F9')
    await expect(stepper).toContainText('2 of 2')
    await expect(win.getByTestId(TEST_IDS.COMMENT_WINDOW_POLITE)).toHaveText(/Comment 2 of 2, on paragraph, line \d+\./)
    await expect(win.getByTestId(TEST_IDS.COMMENT_WINDOW_TITLE)).toBeFocused()
    await page.keyboard.press('Alt+Shift+F9')
    await expect(stepper).toContainText('1 of 2')

    // Resolve and next: one write, then the other comment – the last open one, so no stepper.
    await win.getByTestId(TEST_IDS.COMMENT_RESOLVE_NEXT).click()
    await expect(md.announce()).toHaveText('Comment resolved.', { timeout: MD_COMMENT_BUDGET_MS })
    await expect(stepper).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
    await win.getByTestId(TEST_IDS.COMMENT_RESOLVE).click()
    // #530 T6: a toast says so; Cancel takes focus.
    await expect(page.getByTestId('toast-success').filter({ hasText: 'All open comments are resolved' })).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(win.getByTestId(TEST_IDS.COMMENT_CANCEL)).toBeFocused()
  })

  test('#530 A8 (Markdown) the comment window is the centred modal dialog: inside the window, focus kept, Esc closes it', async ({
    windowWithTestProject
  }) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    await md.modeOn()
    await md.addCommentOn(md.target('p', 3))
    const win = md.window()
    await md.passIdentity(NAME)
    const dialog = page.getByRole('dialog', { name: 'Add comment' })
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    await expect(dialog).toContainText('Your comment')
    // Centred in the app window (±1 px) and wholly inside it – never anchored beside the block, so no pane can cut it off.
    await expectCentredInWindow(page, dialog)
    const field = win.getByTestId(TEST_IDS.COMMENT_NEW_FIELD)
    await expect(field).toBeFocused()
    await field.fill(NOTE)
    // F6 no longer leaves a modal dialog: the keys stay with the field.
    await page.keyboard.press('F6')
    await expect(md.preview()).not.toBeFocused()
    await expect(field).toHaveValue(NOTE)
    await page.keyboard.press('Escape')
    await expect(win).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
  })

  test('024-AC-001 (Markdown) pins sit at their targets and commented words are underlined', async ({
    windowWithTestProject
  }) => {
    const page = windowWithTestProject
    const md = await openReview(page)

    // Words in the first paragraph, from the Selection menu; then the whole closing paragraph, from the Select menu.
    await md.addCommentOnWords('p', 3, 'paragraph of')
    await md.saveNewComment(NOTE, FILE, NAME)
    // The written file is on screen once its icon is (see C-13): a pick before that is refused as changed.
    await expect(md.icons()).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    await md.modeOn()
    // The first block moved the lines: find the paragraph by its text.
    await md.addCommentOn(md.content().locator('p', { hasText: 'Closing paragraph.' }))
    await expect(page.getByRole('dialog', { name: 'Add comment' }).locator('.erf-context-box__name')).toHaveText('Paragraph', { timeout: MD_COMMENT_BUDGET_MS })
    await md.saveNewComment(NOTE, FILE, NAME)
    await md.modeButton().click()
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'false')
    await expect(md.icons()).toHaveCount(2, { timeout: MD_COMMENT_BUDGET_MS })

    // Pins: each icon names its block (aria-details, C-11), and sits where the shared pin rule puts it
    // for that block's box – the HTML overlay's rule (overlayCore/pinLayout) – and takes the hit there.
    const drawn = await page.evaluate(() => {
      const host = document.querySelector('[data-testid="comment-host-overlay"]')!.getBoundingClientRect()
      const box = (r: DOMRect) => ({ left: r.left - host.left, top: r.top - host.top, width: r.width, height: r.height })
      return {
        viewport: { width: host.width, height: host.height },
        pins: [...document.querySelectorAll<HTMLElement>('[data-testid="comment-host-icon"]')].map(icon => {
          const block = document.querySelector(`[aria-details="${icon.id}"]`)
          const r = icon.getBoundingClientRect()
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          return {
            icon: box(r),
            block: block === null ? null : box(block.getBoundingClientRect()),
            text: block?.textContent?.trim() ?? null,
            hit: hit !== null && icon.contains(hit)
          }
        })
      }
    })
    expect(drawn.pins.map(pin => pin.text)).toEqual(['First paragraph of the review.', 'Closing paragraph.'])
    const placed: Box[] = []
    for (const pin of drawn.pins) {
      const expected = placePin(pin.block!, placed, drawn.viewport, PIN_BOX_PX)
      expect(expected, `${pin.text}: the pin rule places no pin`).not.toBeNull()
      placed.push(expected!)
      for (const side of ['left', 'top', 'width', 'height'] as const) {
        expect(Math.abs(pin.icon[side] - expected![side]), `${pin.text}: pin ${side}`).toBeLessThanOrEqual(1)
      }
      expect(pin.hit, `${pin.text}: the pin does not take the hit at its centre`).toBe(true)
    }

    // The underline: the commented words – and only they – carry the comment mark, inside their paragraph,
    // and the mark is drawn as an underline (D-08: a CSS custom highlight in the Markdown Preview).
    await expect.poll(() => md.markedWords(), { timeout: MD_COMMENT_BUDGET_MS }).toEqual(['paragraph of'])
    const mark = await page.evaluate(() => {
      const range = [...CSS.highlights.get('erf-comment')!][0] as Range
      const words = range.getBoundingClientRect()
      const block = range.startContainer.parentElement!.closest('p')!.getBoundingClientRect()
      const rule = [...document.styleSheets]
        .flatMap(sheet => {
          try {
            return [...sheet.cssRules]
          } catch {
            return []
          }
        })
        .find((r): r is CSSStyleRule => r instanceof CSSStyleRule && r.selectorText.includes('::highlight(erf-comment)'))
      return {
        inBlock:
          words.width > 0 &&
          words.left >= block.left - 1 &&
          words.right <= block.right + 1 &&
          words.top >= block.top - 1 &&
          words.bottom <= block.bottom + 1,
        decoration: rule?.style.cssText ?? ''
      }
    })
    expect(mark.inBlock, 'the marked words are not inside their paragraph').toBe(true)
    expect(mark.decoration).toMatch(/text-decoration:\s*underline/)
  })

  test('K-21 (Markdown) the solid, double and dashed bars really draw through ::highlight()', async ({ windowWithTestProject }, testInfo) => {
    const page = windowWithTestProject
    const md = await openReview(page)
    const paragraph = md.target('p', 3)
    const paint = (name: string | null): Promise<void> =>
      paragraph.evaluate((el, highlight) => {
        for (const old of ['erf-comment', 'erf-comment-active', 'erf-comment-changed']) CSS.highlights.delete(old)
        if (highlight === null) return
        const range = document.createRange()
        range.selectNodeContents(el)
        const mark = new Highlight(range)
        mark.priority = -1
        CSS.highlights.set(highlight, mark)
      }, name)
    const barsOf = async (name: string): Promise<BarRows> => {
      await paint(name)
      // Two frames: the highlight is painted on the next one.
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
      // The whole bar: it may hang below the paragraph's box.
      const box = (await paragraph.boundingBox())!
      const still = await page.screenshot({ path: testInfo.outputPath(`k21-${name}.png`), clip: { ...box, height: box.height + 10 } })
      return barRowsIn(still, ACCENT_RGB)
    }

    // Polled: a highlight registered between frames shows on the next paint, and the still must wait for it.
    await expect.poll(async () => (await barsOf('erf-comment')).solid, { message: 'erf-comment draws a solid bar' }).toBeGreaterThanOrEqual(1)
    await expect.poll(async () => (await barsOf('erf-comment-active')).bands, { message: 'erf-comment-active draws two bars' }).toBe(2)
    await expect
      .poll(async () => barsOf('erf-comment-changed'), { message: 'erf-comment-changed draws a dashed bar, never a solid one' })
      .toMatchObject({ solid: 0, dashes: expect.any(Number) })
    expect((await barsOf('erf-comment-changed')).dashes).toBeGreaterThanOrEqual(3)
  })
})

test.describe('Markdown Preview comments – reveal, marks and the drawer (plan step 10)', () => {
  test.afterEach(async ({ windowWithTestProject }) => {
    await setGlobalSetting(windowWithTestProject, 'comments', { identityNoticeSeen: false })
  })

  async function openFile(page: Parameters<typeof setGlobalSetting>[0], name: string): Promise<MarkdownCommentsPage> {
    await setGlobalSetting(page, 'comments', { authorName: NAME, identityNoticeSeen: true })
    const md = new MarkdownCommentsPage(page)
    await new ProjectTreePage(page).fileRow(name).click()
    await md.editor.waitForReady()
    await md.waitForComments()
    return md
  }

  const commentOn = async (md: MarkdownCommentsPage, text: string, file: string): Promise<void> => {
    await md.addCommentOn(md.content().locator('p', { hasText: text }))
    await md.saveNewComment(NOTE, file, NAME)
  }

  const widen = (app: Parameters<Parameters<typeof test>[2]>[0]['appWithTestProject']): Promise<void> =>
    app.evaluate(async ({ BrowserWindow }) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      return BrowserWindow.getAllWindows()[0].setSize(1800, 800)
    })

  test('I-6, K-22, P-F07 (Markdown) Show in preview opens the folded part, scrolls and flashes', async ({ windowWithTestProject, appWithTestProject, testProject }, testInfo) => {
    const page = windowWithTestProject
    await widen(appWithTestProject)
    const file = path.join(testProject.path, FOLD)
    const md = await openFile(page, FOLD)
    await md.modeOn()
    await commentOn(md, 'Intro paragraph.', FOLD)
    await commentOn(md, 'Folded paragraph.', FOLD)
    await md.modeButton().click()
    // An agent folds the second comment's paragraph into a section.
    const written = await fsp.readFile(file, 'utf-8')
    const start = written.lastIndexOf('<!-- erfana:comment v1')
    await fsp.writeFile(
      file,
      `${written.slice(0, start)}<details>\n<summary>More</summary>\n\n${written.slice(start).replace(/\nEnd paragraph\.\n$/, '\n</details>\n\nEnd paragraph.\n')}`
    )
    const section = md.content().locator('details')
    await expect(section).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    await expect.poll(() => section.evaluate(el => (el as HTMLDetailsElement).open)).toBe(false)

    await md.listButton().click()
    const rows = md.drawer().getByTestId(TEST_IDS.COMMENT_DRAWER_ROW_MAIN)
    await expect(rows).toHaveCount(2, { timeout: MD_COMMENT_BUDGET_MS })
    await rows.first().focus()
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => section.evaluate(el => (el as HTMLDetailsElement).open)).toBe(true)
    await expect(section.locator('p', { hasText: 'Folded paragraph.' })).toBeInViewport()
    const flash = page.getByTestId(TEST_IDS.COMMENT_HOST_FLASH)
    await expect(flash).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('i6-flash.png') })
    await expect(flash).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
    await expect(page.getByTestId(TEST_IDS.COMMENT_DRAWER_REVEAL_NOTE)).toHaveCount(0)
  })

  test('I-9 (Markdown) the open window names its target: a selected icon and a quiet outline, gone with the window', async ({ windowWithTestProject }, testInfo) => {
    const page = windowWithTestProject
    const md = await openFile(page, FILE)
    await md.modeOn()
    await commentOn(md, 'Closing paragraph.', FILE)
    await md.modeButton().click()
    await expect(md.icons()).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    await md.icons().click()
    await expect(md.window()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.icons()).toHaveClass(/erf-comment-host__icon--selected/)
    const outline = page.getByTestId(TEST_IDS.COMMENT_HOST_WINDOW_TARGET)
    await expect(outline).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('i9-selected.png') })
    await page.keyboard.press('Escape')
    await expect(md.window()).toHaveCount(0)
    await expect(outline).toHaveCount(0)
    await expect(md.icons()).not.toHaveClass(/--selected/)
  })

  test('I-14 (Markdown) the new words of a Words changed comment wear the dashed bar', async ({ windowWithTestProject, testProject }, testInfo) => {
    const page = windowWithTestProject
    const file = path.join(testProject.path, FILE)
    const md = await openFile(page, FILE)
    await md.addCommentOnWords('p', 3, 'paragraph of')
    await md.saveNewComment(NOTE, FILE, NAME)
    await expect.poll(() => md.markedWords(), { timeout: MD_COMMENT_BUDGET_MS }).toEqual(['paragraph of'])

    const written = await fsp.readFile(file, 'utf-8')
    await fsp.writeFile(file, written.replace('\nFirst paragraph of the review.', '\nFirst version here the review.'))
    const changed = (): Promise<string[]> =>
      page.evaluate(() => [...(CSS.highlights.get('erf-comment-changed') ?? [])].map(range => (range as Range).toString()))
    await expect.poll(changed, { timeout: MD_COMMENT_BUDGET_MS }).toEqual(['version here'])
    const paragraph = md.content().locator('p', { hasText: 'First version here' })
    const box = (await paragraph.boundingBox())!
    await expect
      .poll(async () => (await barRowsIn(await page.screenshot({ path: testInfo.outputPath('i14-now-words.png'), clip: { ...box, height: box.height + 10 } }), ACCENT_RGB)).dashes)
      .toBeGreaterThanOrEqual(3)
  })

  test('I-19 (Markdown) Select mode: the default arrow over the preview (#507), and the tab moves away near the top', async ({ windowWithTestProject }, testInfo) => {
    const page = windowWithTestProject
    const md = await openFile(page, FILE)
    const paragraph = md.target('p', 3)
    await expect(paragraph).toHaveCSS('cursor', /^(auto|text)$/)
    await md.modeOn()
    await expect(paragraph).toHaveCSS('cursor', 'default')
    const pane = (await md.overlay().boundingBox())!
    await page.mouse.move(pane.x + pane.width / 2, pane.y + 10)
    await expect(md.modeTab()).toHaveClass(/--bottom/)
    await page.screenshot({ path: testInfo.outputPath('i19-tab-bottom.png') })
    await page.mouse.move(pane.x + pane.width / 2, pane.y + 200)
    await expect(md.modeTab()).not.toHaveClass(/--bottom/)
    await page.keyboard.press('Escape')
    await expect(paragraph).toHaveCSS('cursor', /^(auto|text)$/)
  })

  // Changed expectation under #530 slice 7 (was "the window stays out of the drawer": the comment window was anchored
  // beside its block). The window is now the centred modal dialog, so the drawer no longer pushes it aside: it opens
  // centred in the app window and wholly inside it, whether or not the drawer is open.
  test('I-20 (Markdown) the drawer sits beside the preview: it covers no icon, and the thread opens as the centred dialog', async ({ windowWithTestProject, appWithTestProject }, testInfo) => {
    const page = windowWithTestProject
    await widen(appWithTestProject)
    const md = await openFile(page, FILE)
    await md.modeOn()
    await commentOn(md, 'First paragraph of the review.', FILE)
    await md.modeButton().click()
    await expect(md.icons()).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    const before = (await md.preview().boundingBox())!
    await md.listButton().click()
    await expect(md.drawer()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    const drawer = (await md.drawer().boundingBox())!
    await expect.poll(async () => (await md.preview().boundingBox())!.width).toBeLessThanOrEqual(before.width - drawer.width + 1)
    const icon = (await md.icons().boundingBox())!
    expect(icon.x + icon.width, 'the icon runs under the drawer').toBeLessThanOrEqual(drawer.x)
    await md.icons().click()
    await expect(md.window()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    const dialog = page.getByRole('dialog', { name: 'Comment thread' })
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    await expectCentredInWindow(page, dialog)
    await page.screenshot({ path: testInfo.outputPath('i20-drawer-beside.png') })
  })
})

test.describe('Markdown Preview comments – focus never gets lost', () => {
  const TALL = 'tall.md'
  const TALL_TEXT = ['# Tall', '', ...Array.from({ length: 150 }, (_, i) => `Paragraph ${i + 1} of the tall review.\n`)].join('\n')
  test.use({ testProjectFiles: { [TALL]: TALL_TEXT } })

  test.afterEach(async ({ windowWithTestProject }) => {
    await setGlobalSetting(windowWithTestProject, 'comments', { identityNoticeSeen: false })
  })

  async function openTall(page: Parameters<typeof setGlobalSetting>[0]): Promise<MarkdownCommentsPage> {
    const md = new MarkdownCommentsPage(page)
    await new ProjectTreePage(page).fileRow(TALL).click()
    await md.editor.waitForReady()
    await expect(md.target('p', 3)).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await md.waitForComments()
    return md
  }

  const scrollToEnd = (md: MarkdownCommentsPage): Promise<void> =>
    md.preview().evaluate(el => {
      el.scrollTop = el.scrollHeight
    })

  test('I-2 (Markdown) a drawer row whose target is off screen scrolls it in, so the window shows and takes focus', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    await setGlobalSetting(page, 'comments', { authorName: NAME, identityNoticeSeen: true })
    const md = await openTall(page)
    await md.modeOn()
    await md.addCommentOn(md.target('p', 3))
    await md.saveNewComment(NOTE, TALL, NAME)
    await expect(md.icons()).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    await scrollToEnd(md)
    await md.listButton().click()
    await expect(md.drawer()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await md.drawer().getByTestId(TEST_IDS.COMMENT_DRAWER_ROW_OPEN).click()
    const win = md.window()
    await expect(win).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(win.getByTestId('comment-window-title')).toBeFocused()
  })

  test('K-5, K-7 (Markdown) with no mouse: the dialog holds focus over a scroll, Esc hands it to the picked block, mode off to the preview', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    await setGlobalSetting(page, 'comments', { authorName: NAME, identityNoticeSeen: true })
    const md = await openTall(page)
    await md.preview().focus()
    await page.keyboard.press(MODE_KEY)
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'true')
    // The keyboard entry picks a block a frame later: Enter selects it (its "…" bubble shows), and Enter again opens
    // the Select menu on it (owner decisions 2026-12-16, #509 D17), Add comment first.
    await expect(md.content().locator('[data-line-start]:focus')).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(md.actionsBubble()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.selectMenu()).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(md.selectMenu().getByTestId(TEST_IDS.COMMENT_MENU_ADD)).toBeFocused({ timeout: MD_COMMENT_BUDGET_MS })
    await page.keyboard.press('Enter')
    const win = md.window()
    await expect(win).toHaveAttribute('data-view', 'new', { timeout: MD_COMMENT_BUDGET_MS })
    const field = win.getByTestId(TEST_IDS.COMMENT_NEW_FIELD)
    await expect(field).toBeFocused()

    // The target scrolls away behind the dialog: the centred dialog neither moves nor folds, and keeps focus.
    const dialog = page.getByRole('dialog', { name: 'Add comment' })
    await expectCentredInWindow(page, dialog)
    await scrollToEnd(md)
    await expect(field).toBeFocused()
    await expectCentredInWindow(page, dialog)
    await page.keyboard.type(NOTE)
    await expect(field).toHaveValue(NOTE)

    // K-5: closed, focus goes back to the picked block; K-7: leaving the mode from there hands it to the preview.
    await page.keyboard.press('Escape')
    await expect(win).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
    await expect(md.content().locator('[data-line-start]:focus')).toHaveCount(1)
    await page.keyboard.press(MODE_KEY)
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'false')
    await expect(md.preview()).toBeFocused()
  })

  test('K-30 (Markdown) the Select-mode frame stays in forced colours', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = await openTall(page)
    await md.modeOn()
    await page.emulateMedia({ forcedColors: 'active' })
    await expect(page.getByTestId(TEST_IDS.COMMENT_HOST_OVERLAY)).toHaveCSS('outline-style', 'solid')
    await page.emulateMedia({ forcedColors: 'none' })
  })
})

test.describe('Markdown Preview comments – the review loop (plan step 13)', () => {
  test.afterEach(async ({ windowWithTestProject }) => {
    await setGlobalSetting(windowWithTestProject, 'comments', { identityNoticeSeen: false })
  })

  async function open(page: Parameters<typeof setGlobalSetting>[0]): Promise<MarkdownCommentsPage> {
    const md = new MarkdownCommentsPage(page)
    await new ProjectTreePage(page).fileRow(FILE).click()
    await md.editor.waitForReady()
    await expect(md.target('p', 3)).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await md.waitForComments()
    return md
  }

  /** Comments on the closing and the first paragraph: the later one first, so line 3 stays line 3. */
  async function twoComments(md: MarkdownCommentsPage): Promise<void> {
    await md.modeOn()
    await md.addCommentOn(md.target('p', 8))
    await md.saveNewComment(`${NOTE} (closing)`, FILE, NAME)
    await expect(md.icons()).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    await md.addCommentOn(md.target('p', 3))
    await md.saveNewComment(NOTE, FILE, NAME)
    await expect(md.icons()).toHaveCount(2, { timeout: MD_COMMENT_BUDGET_MS })
    await md.modeButton().click()
  }

  test('024-AC-039 (Markdown) Resolve all changed comments, review first, then Delete all resolved comments; each one write', async ({
    windowWithTestProject,
    testProject
  }) => {
    const page = windowWithTestProject
    const file = path.join(testProject.path, FILE)
    const md = await open(page)
    await twoComments(md)

    // An agent rewrites the first paragraph: its comment reads Changed.
    // Its line, not the words the comment stored about it: those sit in the block above.
    const rewritten = (await fsp.readFile(file, 'utf-8')).replace(/^First paragraph of the review\.$/m, 'First paragraph, rewritten by an agent.')
    await fsp.writeFile(file, rewritten)
    await md.listButton().click()
    const action = md.drawer().getByTestId(TEST_IDS.COMMENT_BULK_ACTION)
    await expect(action).toHaveText('Resolve all changed comments', { timeout: MD_COMMENT_BUDGET_MS })

    await action.click()
    const items = md.drawer().getByTestId(TEST_IDS.COMMENT_BULK_ITEM)
    await expect(items).toHaveCount(1)
    await expect(items.getByTestId(TEST_IDS.COMMENT_NOW)).toContainText('rewritten by an agent')
    await expect(items.getByTestId(TEST_IDS.COMMENT_WAS)).toContainText('First paragraph of the review.')
    await expect(md.drawer().getByTestId(TEST_IDS.COMMENT_BULK_CANCEL)).toBeFocused()
    await md.drawer().getByTestId(TEST_IDS.COMMENT_BULK_CANCEL).click()
    expect(await fsp.readFile(file, 'utf-8')).toBe(rewritten)

    await action.click()
    await md.drawer().getByTestId(TEST_IDS.COMMENT_BULK_CONFIRM).click()
    // #530 A24: the result is a toast (T3 / T5), not a note in the drawer.
    await expect(toastOfType(page, 'success').filter({ hasText: 'Resolved 1 comment.' })).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    const after = await fsp.readFile(file, 'utf-8')
    expect(after.match(/status: resolved/g)?.length).toBe(1)
    expect(after.match(/status: open/g)?.length).toBe(1)

    await md.filter('resolved').click()
    const remove = md.drawer().getByTestId(TEST_IDS.COMMENT_BULK_ACTION)
    await expect(remove).toHaveText('Delete all resolved comments', { timeout: MD_COMMENT_BUDGET_MS })
    await remove.click()
    await expect(md.drawer().getByTestId(TEST_IDS.COMMENT_BULK_ITEM)).toHaveCount(1)
    await md.drawer().getByTestId(TEST_IDS.COMMENT_BULK_CONFIRM).click()
    // #530 A24: the result is a toast (T3 / T5), not a note in the drawer.
    await expect(toastOfType(page, 'success').filter({ hasText: 'Deleted 1 comment.' })).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    const last = await fsp.readFile(file, 'utf-8')
    expect(last).not.toContain(`${NOTE}\n`)
    expect(last).toContain(`${NOTE} (closing)`)
    expect(last.match(/erfana:comment/g)?.length).toBe(1)
  })

  test('P-F20 (Markdown) Copy text reaches the clipboard, and the window\'s text can be selected', { tag: CLIPBOARD_TAG }, async ({
    windowWithTestProject,
    appWithTestProject
  }) => {
    const page = windowWithTestProject
    const md = await open(page)
    await md.modeOn()
    await md.addCommentOn(md.target('p', 3))
    await md.saveNewComment(NOTE, FILE, NAME)
    await expect(md.icons()).toHaveCount(1, { timeout: MD_COMMENT_BUDGET_MS })
    await md.modeButton().click()
    await md.icons().first().click()
    const win = md.window()
    await expect(win).toHaveAttribute('data-view', 'threads', { timeout: MD_COMMENT_BUDGET_MS })
    await expect(win.getByTestId(TEST_IDS.COMMENT_MESSAGE_TEXT).first()).toHaveCSS('user-select', 'text')
    await win.getByTestId(TEST_IDS.COMMENT_MESSAGE_ACTIONS).first().click()
    await page.getByRole('menuitem', { name: 'Copy text' }).click()
    await expect.poll(() => appWithTestProject.evaluate(({ clipboard }) => clipboard.readText())).toBe(NOTE)
  })

  test('P-F21 (Markdown) the empty drawer turns Select mode on', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = await open(page)
    await md.listButton().click()
    await md.drawer().getByTestId(TEST_IDS.COMMENT_DRAWER_TURN_ON_MODE).click()
    await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'true')
    await expect(md.drawer().getByTestId(TEST_IDS.COMMENT_DRAWER_TURN_ON_MODE)).toHaveCount(0)
  })
})
