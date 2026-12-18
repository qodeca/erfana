// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * #507 "Renaming" in the running app (ac-map 507-10): nothing a screen
 * reader reaches says "Pick element", "Pick mode", "Comment mode", "Stop
 * picking", "Pick this element" or "pick again" – in the built-in browser,
 * the Markdown Preview and the HTML Preview, with Select mode off, on, and
 * with the Select menu open, and in the browser's page menu ("Select this
 * element").
 *
 * The scan reads the window's accessibility tree (`ariaSnapshot`), portals
 * included, so names, descriptions and text all count. The source-level twin
 * is `src/shared/selectMode/noPickWording.test.ts`. Code identifiers, test ids
 * and logs keep their names by decision (D26) and are not checked here.
 * Condition-based waits only.
 */
import { test, expect } from './fixtures/browserHarness'
import { PickFlow, PICK_WAIT_MS } from './pages/browser-pick-flow.page'
import { CommentChrome, openSelectMenu, openCommentPage } from './pages/html-preview.comments-ui'
import { HtmlPreviewPage, PREVIEW_BUDGET_MS } from './pages/html-preview.page'
import { MarkdownCommentsPage, MD_COMMENT_BUDGET_MS } from './pages/markdown-comments.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { SELECT_MODE, bannedPhrasesIn, selectModeTab } from './pages/select-mode.page'
import * as fs from 'fs'
import * as path from 'path'

const STATIC = 'comments/static-design/index.html'
const STATIC_TITLE = '-HPC-STATIC-'
const STATIC_TARGET = HtmlPreviewPage.target(STATIC)
const MD_FILE = 'rename.md'

test.use({
  needsOsFocus: true,
  testProjectFiles: {
    [STATIC]: fs.readFileSync(path.join(__dirname, 'fixtures', 'html-preview-corpus', 'comments', 'static-design', 'index.html'), 'utf-8'),
    [MD_FILE]: '# Rename\n\nA paragraph to select.\n'
  }
})

test.describe('#507 Renaming: no old mode name on screen in any of the three tabs', () => {
  test('built-in browser: the toggle, the status bar, the Select menu and the page menu', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const window = windowWithTestProject
    const flow = await PickFlow.open(appWithTestProject, window)
    await flow.load(browserServers.sites.static.url('/elements.html'))
    const tab = selectModeTab.browser(flow)
    await expect(tab.toggle()).toHaveAccessibleName(SELECT_MODE)
    expect(await bannedPhrasesIn(window), 'Select mode off').toEqual([])

    await tab.on()
    await flow.hover('#save-label', 'span#save-label ')
    expect(await bannedPhrasesIn(window), 'Select mode on').toEqual([])
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Enter'))
    await expect(tab.menu()).toBeVisible({ timeout: PICK_WAIT_MS })
    expect(await bannedPhrasesIn(window), 'the Select menu open').toEqual([])
    await flow.pressInMenu('Escape')
    await expect(tab.menu()).toHaveCount(0, { timeout: PICK_WAIT_MS })

    // Select mode off, then the page's own right-click menu: its item is "Select this element".
    await flow.focusErfana()
    await tab.toggle().click()
    await flow.waitForActive(false)
    const box = await flow.rect('#outer')
    const at = await flow.aim(box)
    const pageMenu = flow.panel.menu('Page actions')
    await expect(async () => {
      if ((await pageMenu.count()) === 0) await flow.click(at.x, at.y, 'right')
      await expect(pageMenu).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: PICK_WAIT_MS })
    await expect(pageMenu.getByRole('menuitem', { name: 'Select this element' })).toBeVisible()
    expect(await bannedPhrasesIn(window), 'the page menu open').toEqual([])
  })

  test('Markdown Preview: the toggle, the mode label and the Select menu', async ({ windowWithTestProject }) => {
    const window = windowWithTestProject
    const md = new MarkdownCommentsPage(window)
    await new ProjectTreePage(window).fileRow(MD_FILE).click()
    await md.editor.waitForReady()
    await md.waitForComments()
    const tab = selectModeTab.markdown(md)
    await expect(tab.toggle()).toHaveAccessibleName(SELECT_MODE)
    expect(await bannedPhrasesIn(window), 'Select mode off').toEqual([])
    await tab.on()
    await expect(md.modeTab()).toContainText(SELECT_MODE)
    expect(await bannedPhrasesIn(window), 'Select mode on').toEqual([])
    // A click selects; the "…" bubble opens the Select menu (owner decisions 2026-12-16).
    await md.openSelectMenuOn(md.target('p', 3))
    await expect(tab.menu()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    expect(await bannedPhrasesIn(window), 'the Select menu open').toEqual([])
  })

  test('HTML Preview: the toggle and the Select menu', async ({ appWithTestProject, windowWithTestProject }) => {
    const app = appWithTestProject
    const window = windowWithTestProject
    const preview = new HtmlPreviewPage(window, app)
    const chrome = new CommentChrome(window, preview, 'index.html')
    const panelId = await openCommentPage(preview, app, STATIC, STATIC_TITLE)
    const tab = selectModeTab.html(chrome, app, panelId, STATIC_TARGET)
    await expect(tab.toggle()).toHaveAccessibleName(SELECT_MODE, { timeout: PREVIEW_BUDGET_MS })
    expect(await bannedPhrasesIn(window), 'Select mode off').toEqual([])
    await tab.on()
    expect(await bannedPhrasesIn(window), 'Select mode on').toEqual([])
    await openSelectMenu(app, 'team-copy', STATIC_TARGET)
    await expect(tab.menu()).toBeVisible({ timeout: PREVIEW_BUDGET_MS })
    expect(await bannedPhrasesIn(window), 'the Select menu open').toEqual([])
  })
})
