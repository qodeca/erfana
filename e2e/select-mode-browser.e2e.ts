// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Built-in browser Select mode by keyboard alone (#507 "Keys"; plan D29, D30;
 * QG-4a F3, F4; ac-map 507-3): with the mouse parked on Erfana's toolbar, so
 * the page never sees a pointer, the keys still reach every element.
 *
 * - Down with nothing outlined outlines the page's focused element; the next
 *   Up walks from it to its parent. The tab's polite region says each element
 *   the keys move to (D30) – a pointer hover is never said.
 * - With nothing focused in the page, Down outlines the first element in view
 *   (D29: 16 DIP in from the top-left, the centre when that is the body).
 * - Enter opens the Select menu for the outlined element (one confirm route,
 *   D11); with nothing outlined, Enter outlines the start target first and
 *   then opens the menu (`seedThenConfirm`).
 *
 * #530 slice 9 – the look and the keys:
 *
 * - Left and Right move the outline to the previous and next drawn sibling,
 *   and the ends say so; Alt+Left stays Back.
 * - Tab leaves the page for the next zone while Select mode stays on.
 * - A drag selects text and opens nothing; a click inside the selection opens
 *   the menu for the selected text; a click outside it clears it. A click on a
 *   link opens the menu and never navigates.
 * - Leaving the tab ends Select mode.
 *
 * #530 slice 13 – Add comment on a project page:
 *
 * - A project HTML file opened in the browser (its `file://` address): Add
 *   comment leads the menu; the comment written there is the HTML Preview's
 *   own – the preview lists it on the same element.
 * - An element a script made, not in the file: Add comment is greyed out, with
 *   no reason line.
 * - An `http://` page: no Add comment; the menu starts with Explain.
 *
 * Input goes to the page through main's input hooks; the mouse stays over
 * Erfana's DOM. Condition-based waits only.
 */
import { test, expect } from './fixtures/browserHarness'
import { IS_MAC, PickFlow, PICK_WAIT_MS, selectLabel } from './pages/browser-pick-flow.page'
import type { Box } from './pages/browser-pick.page'
import { selectModeTab } from './pages/select-mode.page'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import { TEST_IDS } from '../src/renderer/src/constants/testids'
import { HtmlPreviewPage } from './pages/html-preview.page'
import { listComments } from './pages/html-preview.comments'
import { openCommentPage, reviewer, setGlobalSetting } from './pages/html-preview.comments-ui'

/** Load the elements page without a pointer, park the mouse on the toolbar, and turn Select mode on from the page. */
async function keyboardOnly(flow: PickFlow, url: string, focus: string | null): Promise<void> {
  await flow.load(url, { pointer: false })
  await flow.eval("window.__e2eMoves = 0; addEventListener('pointermove', () => { window.__e2eMoves += 1 }, true); 0")
  // The mouse rests on Erfana's toolbar: the page never gets a pointer move.
  await flow.pickButton.hover()
  await flow.eval(focus === null ? 'document.activeElement && document.activeElement.blur(); 0' : `document.querySelector(${JSON.stringify(focus)}).focus(); 0`)
  await flow.pickKey()
  await flow.waitForActive(true)
  expect(await flow.highlightLabel(), 'nothing is outlined before a key').toBeNull()
}

test.describe('built-in browser Select mode by keyboard alone (D29, D30)', () => {
  test.use({ needsOsFocus: true })

  test('Down selects the focused element, Up and Down move the selection – Down to the first child, and says when there is none – each is said, and one Enter opens the menu for it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const tab = selectModeTab.browser(flow)
    await keyboardOnly(flow, browserServers.sites.static.url('/elements.html'), '#save-button')

    // A label names the id or the classes, never both (025-FR-026): `button#save-button`, not its classes too. Owner
    // decision 2026-12-17: with nothing selected the first arrow selects the focused element – its "…" bubble shows.
    await flow.key('Down')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^button#save-button /)
    await expect(tab.announcer()).toContainText('button#save-button', { timeout: PICK_WAIT_MS })
    await flow.ui.waitForBubble((await flow.highlightBox())!)
    await expect(tab.menu()).toHaveCount(0)

    await flow.key('Up')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^div#outer /)
    await expect(tab.announcer()).toContainText('div#outer', { timeout: PICK_WAIT_MS })

    // Down is always the first child: the button, then its label; the label has nothing inside, and a Down says so.
    await flow.key('Down')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^button#save-button/)
    await flow.key('Down')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^span#save-label /)
    await flow.key('Down')
    await expect(tab.announcer()).toHaveText(/Nothing inside to select/, { timeout: PICK_WAIT_MS })
    expect(await flow.highlightLabel()).toMatch(/^span#save-label /)
    await flow.key('Up')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^button#save-button /)

    // Enter after a move opens the menu for the selection with one press.
    await flow.key('Enter')
    await expect(tab.menu()).toBeVisible({ timeout: PICK_WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^button#save-button, /)
    // The page never saw a pointer: the mouse is still on the toolbar. Read once Esc has closed the menu and the
    // page runs again – frozen under the menu (ADR 0008, amended 2026-12-13) it answers no script.
    await flow.pressInMenu('Escape')
    await expect(tab.menu()).toHaveCount(0, { timeout: PICK_WAIT_MS })
    await flow.waitForFrozen(false)
    expect(await flow.eval<number>('window.__e2eMoves')).toBe(0)
  })

  test('with nothing focused in the page, Down outlines the first element in view and the live region says it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const tab = selectModeTab.browser(flow)
    await keyboardOnly(flow, browserServers.sites.static.url('/elements.html'), null)

    await flow.key('Down')
    let label = ''
    await expect
      .poll(async () => (label = (await flow.highlightLabel()) ?? ''), { timeout: PICK_WAIT_MS, message: 'a start target is outlined' })
      .not.toBe('')
    // A real element of the page, never the document or the body itself.
    expect(label).not.toMatch(/^(html|body)\b/)
    const name = label.replace(/ \d+ × \d+$/, '')
    await expect(tab.announcer()).toContainText(name, { timeout: PICK_WAIT_MS })
  })

  test('Enter with nothing outlined outlines and selects the start target, and Enter again opens the Select menu for it (seedThenConfirm)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const tab = selectModeTab.browser(flow)
    await keyboardOnly(flow, browserServers.sites.static.url('/elements.html'), '#save-button')

    // Owner decisions 2026-12-16: with nothing outlined Enter outlines the start target and selects it – its "…"
    // bubble shows, no menu opens – and Enter again on it opens the menu.
    await flow.key('Enter')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^button#save-button /)
    await flow.ui.waitForBubble((await flow.highlightBox())!)
    await expect(tab.menu()).toHaveCount(0)
    await flow.passClickWindows()
    await flow.key('Enter')
    await expect(tab.menu()).toBeVisible({ timeout: PICK_WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^button#save-button, /)
    // Arrows inside the open menu move between its items and never refine the held capture (D34).
    await flow.pressInMenu('ArrowDown')
    await expect(flow.actions).toHaveAccessibleName(/^button#save-button, /)
    await flow.pressInMenu('Escape')
    await expect(tab.menu()).toHaveCount(0, { timeout: PICK_WAIT_MS })
    // The same element stays outlined, so the next Enter reopens its menu (QG-4b M5).
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^button#save-button/)
  })
})

/** The page's selected text, read in the page. */
function selectedText(flow: PickFlow): Promise<string> {
  return flow.eval<string>('String(getSelection())')
}

/** Load the event-log page from the address bar and turn Select mode on from the page, keyboard focus in it. */
async function selectingOnEvents(flow: PickFlow, url: string): Promise<void> {
  await flow.load(url)
  await flow.waitForPageFocus()
  await flow.pickKey()
  await flow.waitForActive(true)
}

/** A point `dx` CSS px in from the left of `box`, half-way down, in the view's coordinates. */
async function pointIn(flow: PickFlow, box: Box, dx: number): Promise<{ x: number; y: number }> {
  return flow.aim({ x: box.x + dx, y: box.y, width: 1, height: box.height })
}

test.describe('built-in browser Select mode keys and clicks (#530 slice 9)', () => {
  test.use({ needsOsFocus: true })

  test('Left and Right move to the drawn siblings and say the ends; the Back key (Alt+Left, Cmd+[ on macOS) is still Back', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const tab = selectModeTab.browser(flow)
    await flow.load(browserServers.sites.static.url('/page-b.html'), { pointer: false })
    await keyboardOnly(flow, browserServers.sites.static.url('/events.html'), '#link')

    await flow.key('Down')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^a#link /)
    await flow.key('Right')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^img#image /)
    await expect(tab.announcer()).toContainText('img#image', { timeout: PICK_WAIT_MS })
    await flow.key('Left')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^a#link /)
    await flow.key('Left')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^label /)
    // The row's first child: a further Left says so instead of moving, in the label and the polite region.
    await flow.key('Left')
    await expect(tab.announcer()).toHaveText('First element at this level.', { timeout: PICK_WAIT_MS })
    await flow.expectLabel(selectLabel({ note: 'firstSibling' }))
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^label /)
    expect((await flow.state()).capture, 'arrows confirm nothing').toBeNull()

    // The platform's Back key (025-FR-014): Cmd+[ on macOS, Alt+Left elsewhere.
    if (IS_MAC) await flow.key('[', ['meta'])
    else await flow.key('Left', ['alt'])
    await (await flow.panel.page()).waitForLoaded(browserServers.sites.static.url('/page-b.html'))
  })

  test('Tab leaves the page for the next zone; Select mode stays on and the label says to click the page', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await selectingOnEvents(flow, browserServers.sites.static.url('/events.html'))
    await flow.eval('window.__fixture.clear(); 0')
    await flow.key('Tab')
    await expect.poll(async () => (await flow.routing()).focus, { timeout: PICK_WAIT_MS }).not.toBe('page')
    await flow.expectLabel(selectLabel({ place: 'out' }))
    expect((await flow.state()).active).toBe(true)
    expect((await flow.pageLog()).filter((e) => e.type === 'keydown'), 'the page never got the Tab').toEqual([])
  })

  test('a drag selects text and opens nothing; a click inside the selection changes nothing and the bubble after it opens the menu for it; a click outside clears it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await selectingOnEvents(flow, browserServers.sites.static.url('/events.html'))
    // The heading's text by its line boxes: at a narrow page it wraps, and the heading box's middle is then the line
    // boundary – a drag along it ends short of the last word, as a user's would.
    const lines = await flow.eval<Box[]>(
      "(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('h1')); return Array.from(r.getClientRects(), (b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })) })()"
    )
    const firstLine = lines[0]
    const lastLine = lines[lines.length - 1]
    const from = await pointIn(flow, firstLine, 2)
    const to = await pointIn(flow, lastLine, lastLine.width - 2)
    await flow.input([
      { type: 'mouseMove', ...from },
      { type: 'mouseDown', ...from, button: 'left', clickCount: 1 },
      { type: 'mouseMove', x: from.x + 10, y: from.y },
      { type: 'mouseMove', ...to },
      { type: 'mouseUp', ...to, button: 'left', clickCount: 1 }
    ])
    await expect.poll(() => selectedText(flow), { timeout: PICK_WAIT_MS }).toMatch(/^Key and pointer event lo/)
    await expect(flow.actions).toHaveCount(0)
    expect((await flow.state()).capture, 'a drag confirms nothing').toBeNull()

    await flow.passClickWindows()
    const middle = await pointIn(flow, firstLine, firstLine.width / 2)
    // Owner decisions 2026-12-16: a click on the selected words changes nothing – they stay selected – and their "…"
    // bubble, just after the end of their last line, opens the menu for them.
    await flow.click(middle.x, middle.y)
    const words = await flow.ui.selectedWordsLastLine()
    expect(words, 'the words stay selected').not.toBeNull()
    await flow.ui.openBubble(words!, true)
    await expect(flow.actions).toHaveAccessibleName(/^Selected text “Key and pointer event lo/)
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: PICK_WAIT_MS })
    await flow.waitForFrozen(false)

    await flow.passClickWindows()
    const paragraph = await flow.rect('p')
    const outside = await pointIn(flow, paragraph, 8)
    await flow.click(outside.x, outside.y)
    await expect.poll(() => selectedText(flow), { timeout: PICK_WAIT_MS }).toBe('')
    await expect(flow.actions).toHaveCount(0)
    expect((await flow.state()).capture, 'the clearing click confirms nothing').toBeNull()
  })

  test('a small drag on a page button – a wobbly click – never presses it: the page gets the press and the release, but no click', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await selectingOnEvents(flow, browserServers.sites.static.url('/events.html'))
    await flow.eval('window.__fixture.clear(); 0')
    // 6 px along the button: past the 4 px from which a press is a drag, so the page gets the press back and the
    // release goes through; both land on the button, where the page would fire its click.
    const from = await pointIn(flow, await flow.rect('#target-button'), 8)
    await flow.input([
      { type: 'mouseMove', ...from },
      { type: 'mouseDown', ...from, button: 'left', clickCount: 1 },
      { type: 'mouseMove', x: from.x + 6, y: from.y },
      { type: 'mouseUp', x: from.x + 6, y: from.y, button: 'left', clickCount: 1 }
    ])
    // The click would come in the same task as the release: once the release is logged, it would be too.
    await expect.poll(async () => (await flow.pageLog()).some((e) => e.type === 'mouseup'), { timeout: PICK_WAIT_MS }).toBe(true)
    const log = await flow.pageLog()
    expect(log.some((e) => e.type === 'mousedown'), 'the drag\'s press reached the page').toBe(true)
    expect(log.filter((e) => e.type === 'click'), 'the button\'s click handler never ran').toEqual([])
    await expect(flow.actions).toHaveCount(0)
    expect((await flow.state()).capture, 'a drag confirms nothing').toBeNull()
  })

  test('once Select mode ends – by Esc with the button still down, or from the toolbar – a click on the page acts again', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await selectingOnEvents(flow, browserServers.sites.static.url('/events.html'))
    const button = await pointIn(flow, await flow.rect('#target-button'), 8)

    // Pressed in Select mode, Esc ends it, and the pointer then moves past the drag distance and lets go: no drag of
    // Select mode's, so nothing guards the page's clicks afterwards.
    await flow.input([
      { type: 'mouseMove', ...button },
      { type: 'mouseDown', ...button, button: 'left', clickCount: 1 }
    ])
    await flow.key('Escape')
    await flow.waitForActive(false)
    await flow.input([
      { type: 'mouseMove', x: button.x + 6, y: button.y },
      { type: 'mouseUp', x: button.x + 6, y: button.y, button: 'left', clickCount: 1 }
    ])
    await flow.passClickWindows()
    await flow.eval('window.__fixture.clear(); 0')
    await flow.click(button.x, button.y)
    await expect
      .poll(async () => (await flow.pageLog()).filter((e) => e.type === 'click').length, { timeout: PICK_WAIT_MS, message: 'the button is clicked' })
      .toBe(1)

    // Select mode on again from the page, off from the toolbar: the link follows its address.
    await flow.pickKey()
    await flow.waitForActive(true)
    await flow.pickButton.click()
    await flow.waitForActive(false)
    await flow.passClickWindows()
    const link = await pointIn(flow, await flow.rect('#link'), 4)
    await flow.click(link.x, link.y)
    await flow.panel.waitForState({ committedUrl: browserServers.sites.static.url('/page-b.html'), loading: false })
  })

  test('a click on a link opens the menu for it and never navigates', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const url = browserServers.sites.static.url('/events.html')
    await selectingOnEvents(flow, url)
    await flow.eval('window.__fixture.clear(); 0')
    await flow.pickByClick('#link', 'a#link ')
    await expect(flow.actions).toHaveAccessibleName(/^a#link, /)
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: PICK_WAIT_MS })
    await flow.waitForFrozen(false)
    expect(await flow.eval<string>('location.href')).toBe(url)
    expect((await flow.pageLog()).filter((e) => ['pointerdown', 'mousedown', 'mouseup', 'click'].includes(e.type))).toEqual([])
  })

  test('leaving the tab ends Select mode', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await selectingOnEvents(flow, browserServers.sites.static.url('/events.html'))
    // Attached, not visible: where the label is drawn over the page (#530 slice 12) the DOM row is a hidden measure.
    await expect(flow.label).toBeAttached()
    // A second browser tab opens in the same group, so this one stops being shown.
    await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.waitForActive(false)
    await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'false')
  })
})

/** A project page with an element in the file and one a script adds after load. */
const COMMENT_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>-BRW-COMMENT-</title></head>
<body>
<main id="app">
  <button id="save" style="width: 160px; height: 40px">Save draft</button>
</main>
<script>
  var made = document.createElement('button')
  made.id = 'made'
  made.style.cssText = 'width: 160px; height: 40px'
  made.textContent = 'Made by script'
  document.getElementById('app').appendChild(made)
  window.__commentPageReady = true
</script>
</body>
</html>
`
const COMMENT_REL = 'site/comment.html'
const NOTE = 'Make the save button bold'

/** The `file://` address the bar shows for a project file. */
function projectFileUrl(projectPath: string, rel: string): string {
  return pathToFileURL(fs.realpathSync(path.join(projectPath, rel))).href
}

test.describe('built-in browser Add comment on a project page (#530 slice 13)', () => {
  test.use({ needsOsFocus: true, testProjectFiles: { [COMMENT_REL]: COMMENT_PAGE } })

  // The worker's home outlives the app: put the identity back, so a later spec still sees the identity step.
  test.afterEach(async ({ windowWithTestProject }) => {
    await setGlobalSetting(windowWithTestProject, 'comments', { identityNoticeSeen: false })
  })

  test('a comment added in the browser is written into the file and the HTML Preview lists it on the element', async ({
    appWithTestProject,
    windowWithTestProject,
    testProject
  }) => {
    await setGlobalSetting(windowWithTestProject, 'comments', reviewer('E2E Reviewer'))
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(projectFileUrl(testProject.path, COMMENT_REL))
    await selectModeTab.browser(flow).on()
    await flow.pickByClick('#save', 'button#save')

    const add = flow.actions.getByTestId(TEST_IDS.COMMENT_MENU_ADD)
    await expect(add).toBeEnabled()
    await expect(flow.actions.getByRole('menuitem').first()).toHaveText('Add comment')
    await flow.panel.chooseMenuItem(add)

    const window = windowWithTestProject.getByTestId(TEST_IDS.COMMENT_WINDOW)
    await expect(window).toBeVisible({ timeout: PICK_WAIT_MS })
    await expect(window).toContainText(`${COMMENT_REL}, line 5`)
    await window.getByRole('textbox', { name: 'Your comment' }).fill(NOTE)
    await window.getByTestId(TEST_IDS.COMMENT_SAVE).click()
    await expect(window).toHaveCount(0, { timeout: PICK_WAIT_MS })
    await expect(flow.announcer).toContainText(`Comment saved to ${COMMENT_REL}.`, { timeout: PICK_WAIT_MS })

    const text = fs.readFileSync(path.join(testProject.path, COMMENT_REL), 'utf-8')
    expect(text).toContain(NOTE)
    // Right before the element: the block's own `target:` line quotes the tag too, so the element is the last one.
    expect(text.indexOf(NOTE)).toBeLessThan(text.lastIndexOf('<button id="save"'))

    const preview = new HtmlPreviewPage(windowWithTestProject, appWithTestProject)
    const panelId = await openCommentPage(preview, appWithTestProject, COMMENT_REL, '-BRW-COMMENT-')
    await expect
      .poll(async () => {
        const list = await listComments(windowWithTestProject, panelId)
        if (!list.ok) return null
        const file = list.files.find((f) => f.displayPath === COMMENT_REL)
        return file?.threads.map((t) => ({ elementId: t.elementId, attached: t.attached, text: t.messages[0]?.text })) ?? null
      }, { timeout: PICK_WAIT_MS })
      .toEqual([{ elementId: 'save', attached: true, text: NOTE }])
  })

  test('an element a script made is not in the file: Add comment is greyed out, with no reason line', async ({
    appWithTestProject,
    windowWithTestProject,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(projectFileUrl(testProject.path, COMMENT_REL))
    await selectModeTab.browser(flow).on()
    await flow.pickByClick('#made', 'button#made')

    const add = flow.actions.getByTestId(TEST_IDS.COMMENT_MENU_ADD)
    await expect(add).toHaveAttribute('aria-disabled', 'true')
    await expect(add).toHaveText('Add comment')
    await expect(add).not.toHaveAttribute('aria-describedby')
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: PICK_WAIT_MS })
  })

  test('an http:// page has no Add comment: the menu starts with Explain', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await selectModeTab.browser(flow).on()
    // The button's centre is its label span (elements.html), so the span is what a click there picks.
    await flow.pickByClick('#save-label', 'span#save-label')
    await expect(flow.actions.getByTestId(TEST_IDS.COMMENT_MENU_ADD)).toHaveCount(0)
    await expect(flow.actions.getByRole('menuitem').first()).toHaveText('Explain')
  })
})
