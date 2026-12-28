// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The source code tab: which files open in it, the way to it and back from
 * every kind of preview, its own save, and Wrap lines.
 *
 * Unit tests cover each part alone. Here the parts meet: the real tabs, the
 * real file on disk, and a preview that must show what the source tab saved –
 * and a source tab that must show a comment the preview wrote.
 *
 * Condition-based waits only.
 *
 * @see src/renderer/src/components/Panels/SourceCodePanel.tsx
 * @see src/renderer/src/components/Panels/useOpenPreview.ts
 */
import * as fsp from 'fs/promises'
import * as path from 'path'
import { text } from 'stream/consumers'
import { promisify } from 'util'
import { fromBuffer, type Entry, type Options, type ZipFile } from 'yauzl'
import type { Page } from '@playwright/test'
import { stubDialog } from 'electron-playwright-helpers'
import { test, expect } from './fixtures/index'
import { EditorPanelPage } from './pages/editor-panel.page'
import { HtmlPreviewPage } from './pages/html-preview.page'
import { resetCommentSettings, reviewer, setGlobalSetting } from './pages/html-preview.comments-ui'
import { KeyboardHelper } from './pages/keyboard.helper'
import { MarkdownCommentsPage } from './pages/markdown-comments.page'
import { MonacoPage } from './pages/monaco.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { TabBarPage } from './pages/tab-bar.page'
import { byTestId } from './utils/locators'
import { clickToolbarAction } from './utils/toolbarAction'
import { TEST_IDS } from '../src/renderer/src/constants/testids'

const LONG_LINE = `value = "${'long '.repeat(120)}"`

test.use({
  testProjectFiles: {
    'main.py': `print("hello")\n${LONG_LINE}\n`,
    'notes.md': '# Notes\n\nFirst words.\n\nSecond words.\n',
    'page.html': '<!doctype html><html><head><title>Before</title></head><body><h1>Page</h1></body></html>\n',
    'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="green"/></svg>\n'
  }
})

/** The text of a Word file: its `word/document.xml`; empty until the whole file is there. */
async function wordText(file: string): Promise<string> {
  const data = await fsp.readFile(file).catch(() => Buffer.alloc(0))
  // A ZIP file is complete once its end record is there, the last thing the export writes
  if (!data.includes('PK\x05\x06')) return ''
  const zip = await promisify<Buffer, Options, ZipFile>(fromBuffer)(data, { lazyEntries: true })
  return new Promise((resolve, reject) => {
    zip.on('error', reject)
    zip.on('end', () => reject(new Error('the Word file has no word/document.xml')))
    zip.on('entry', (entry: Entry) => {
      if (entry.fileName !== 'word/document.xml') return zip.readEntry()
      zip.openReadStream(entry, (error, stream) => (error ? reject(error) : text(stream).then(resolve, reject)))
    })
    zip.readEntry()
  })
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function openSource(page: Page, file: string): Promise<{ panel: EditorPanelPage; monaco: MonacoPage }> {
  const tree = new ProjectTreePage(page)
  await tree.runContextMenuAction(tree.fileRow(file), 'Open as source')
  const panel = new EditorPanelPage(page)
  const monaco = new MonacoPage(page, new KeyboardHelper(page))
  await expect(panel.sourceToolbar()).toBeVisible()
  await monaco.waitForReady()
  return { panel, monaco }
}

test.describe('Source code tab', () => {
  test('a code file opens in it, saves by itself, and has no formatting and no way to a preview', async ({
    windowWithTestProject: page,
    testProject
  }) => {
    await new ProjectTreePage(page).fileRow('main.py').click()
    const panel = new EditorPanelPage(page)
    const monaco = new MonacoPage(page, new KeyboardHelper(page))
    await expect(panel.sourceToolbar()).toBeVisible()
    await monaco.waitForReady()
    await expect(new TabBarPage(page).sourceTab('main.py')).toHaveCount(1)
    await expect(panel.formatButton('bold')).toHaveCount(0)
    await expect(byTestId(page, TEST_IDS.TOOLBAR_BTN_OPEN_PREVIEW)).toHaveCount(0)

    await monaco.appendContent('\nprint("saved by itself")\n')
    await expect
      .poll(() => fsp.readFile(path.join(testProject.path, 'main.py'), 'utf-8'), { timeout: 10_000 })
      .toContain('saved by itself')
    await expect(new TabBarPage(page).dirtyDot('main.py')).toHaveCount(0)
  })

  test('its tab shows the whole name while there is room, and an edit does not make it wider', async ({
    windowWithTestProject: page
  }) => {
    const { monaco } = await openSource(page, 'main.py')
    const tab = new TabBarPage(page).sourceTab('main.py')
    const name = tab.locator('.editor-tab-filename')
    const cut = (): Promise<number> => name.evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(await cut(), 'the name is not cut').toBeLessThanOrEqual(0)

    const before = (await tab.boundingBox())!.width
    await monaco.focus()
    await page.keyboard.insertText('x')
    await expect(new TabBarPage(page).dirtyDot('main.py')).toBeVisible()
    expect((await tab.boundingBox())!.width, 'the unsaved dot takes no width').toBeCloseTo(before, 0)
    expect(await cut()).toBeLessThanOrEqual(0)
  })

  test('the hint of Open as source goes with the tab it was on', async ({ windowWithTestProject: page }) => {
    await new ProjectTreePage(page).fileRow('notes.md').click()
    await expect(new EditorPanelPage(page).previewPane()).toContainText('First words.')
    await button(page, 'Open as source').hover()
    await expect(page.getByRole('tooltip')).toHaveText('Open as source')
    await button(page, 'Open as source').click()
    await expect(new EditorPanelPage(page).sourceToolbar()).toBeVisible()
    await expect(page.getByRole('tooltip').filter({ hasText: 'Open as source' })).toHaveCount(0)
  })

  test('Wrap lines breaks a long line, and a second click puts it back on one', async ({ windowWithTestProject: page }) => {
    await openSource(page, 'main.py')
    const rows = page.locator('.monaco-editor .view-line')
    const wrap = byTestId(page, TEST_IDS.TOOLBAR_BTN_WRAP_LINES)
    await expect(wrap).toHaveAttribute('aria-pressed', 'false')
    await expect(rows).toHaveCount(3)

    await wrap.click()
    await expect(wrap).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => rows.count()).toBeGreaterThan(3)

    await wrap.click()
    await expect(rows).toHaveCount(3)
  })

  test('a Markdown file goes from the tree menu to its source, to its preview and back, in two tabs', async ({
    windowWithTestProject: page
  }) => {
    const { panel } = await openSource(page, 'notes.md')
    const tabs = new TabBarPage(page)
    await expect(tabs.tabsOf('notes.md')).toHaveCount(1)

    await panel.openPreview()
    await expect(panel.previewPane()).toContainText('First words.')
    await panel.openAsSource()
    await expect(tabs.tabsOf('notes.md')).toHaveCount(2)
    await expect(tabs.sourceTab('notes.md')).toHaveCount(1)
  })

  test('the way to the source stands at the same place in every tab, in a wide and in a narrow window', async ({
    windowWithTestProject: page,
    appWithTestProject: app
  }) => {
    const tree = new ProjectTreePage(page)
    const button = page.getByRole('button', { name: /^Open (as source|preview)$/ }).filter({ visible: true })
    const place = async (): Promise<string> => {
      const box = await button.boundingBox()
      return box ? `${Math.round(box.x)},${Math.round(box.y)}` : 'none'
    }
    // 1700: every toolbar has its full row. 1300: the panel is about 536px, where the row of a page is tighter.
    for (const width of [1700, 1300]) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 868), width)
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
      await tree.fileRow('notes.md').click()
      await expect(page.getByTestId(TEST_IDS.EDITOR_PREVIEW)).toBeVisible()
      // The panels follow the window a moment later: wait until the terminal, the last one, fits in it, and the button rests
      await expect
        .poll(async () => {
          const box = await byTestId(page, TEST_IDS.TERMINAL_INSTANCE).filter({ visible: true }).first().boundingBox()
          return box === null ? Infinity : Math.round(box.x + box.width)
        })
        .toBeLessThanOrEqual(width)
      await button.click({ trial: true })
      const first = await place()
      expect(first).not.toBe('none')
      for (const name of ['page.html', 'logo.svg']) {
        await tree.fileRow(name).click()
        await expect(page.locator('.dv-active-tab').filter({ hasText: name })).toBeVisible()
        await expect.poll(place, `${name} at ${width}`).toBe(first)
      }
    }
  })

  test('the words "Auto-saving..." move no button, also where the row is just full', async ({
    windowWithTestProject: page,
    appWithTestProject: app
  }) => {
    const tree = new ProjectTreePage(page)
    const monaco = new MonacoPage(page, new KeyboardHelper(page))
    await tree.runContextMenuAction(tree.fileRow('notes.md'), 'Open as source')
    await monaco.waitForReady()
    const preview = page.getByRole('button', { name: 'Open preview' }).filter({ visible: true })
    // The panel is about 580px, 554px and 536px wide: the full row fits, with less room than the words need
    for (const width of [1400, 1340, 1300]) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 868), width)
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
      await monaco.placeCursorAfter('Second words.')
      await page.keyboard.insertText(' more')
      await expect(byTestId(page, TEST_IDS.MODIFIED_INDICATOR)).toBeVisible()
      const before = await preview.boundingBox()
      await expect(byTestId(page, TEST_IDS.AUTOSAVE_INDICATOR)).toBeAttached({ timeout: 10_000 })
      expect(await preview.boundingBox(), `at ${width}`).toEqual(before)
      await expect(byTestId(page, TEST_IDS.AUTOSAVE_INDICATOR)).toHaveCount(0)
    }
  })

  test('Save above a preview does not bring a deleted file back: it leads to the source tab', async ({
    windowWithTestProject: page,
    testProject
  }) => {
    const file = path.join(testProject.path, 'notes.md')
    const tree = new ProjectTreePage(page)
    const monaco = new MonacoPage(page, new KeyboardHelper(page))
    await tree.fileRow('notes.md').click()
    await button(page, 'Open as source').click()
    await monaco.waitForReady()
    await fsp.rm(file)
    await expect(page.getByText('deleted').filter({ visible: true }).first()).toBeVisible()
    await monaco.placeCursorAfter('Second words.')
    await page.keyboard.insertText(' unsaved')
    await button(page, 'Open preview').click()

    await byTestId(page, TEST_IDS.COMMENT_HOST_PAUSED).getByRole('button', { name: 'Save notes.md' }).click()
    await expect(byTestId(page, TEST_IDS.COMMENT_HOST_PAUSED)).toContainText('notes.md was changed or deleted outside Erfana')
    await byTestId(page, TEST_IDS.COMMENT_HOST_PAUSED).getByRole('button', { name: 'Go to source code' }).click()

    await monaco.waitForReady()
    expect(await monaco.getContent()).toContain('Second words. unsaved')
    await expect(fsp.access(file)).rejects.toThrow()
  })

  test('an SVG picture that cannot be drawn still has the way to its source', async ({
    windowWithTestProject: page,
    testProject
  }) => {
    await fsp.writeFile(path.join(testProject.path, 'broken.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><rect></svg')
    const tree = new ProjectTreePage(page)
    await tree.fileRow('broken.svg').click()
    await expect(page.getByRole('alert').filter({ hasText: 'cannot be decoded' })).toBeVisible()
    await page.getByRole('button', { name: 'Open as source' }).click()
    const monaco = new MonacoPage(page, new KeyboardHelper(page))
    await monaco.waitForReady()
    expect(await monaco.getContent()).toContain('<rect></svg')
  })

  test('an SVG picture shows a change made in its source', async ({ windowWithTestProject: page, testProject }) => {
    await new ProjectTreePage(page).fileRow('logo.svg').click()
    const picture = byTestId(page, TEST_IDS.IMAGE_VIEWER_IMAGE)
    await expect(picture).toBeVisible()
    await button(page, 'Open as source').click()
    const monaco = new MonacoPage(page, new KeyboardHelper(page))
    await monaco.waitForReady()
    await monaco.focus()
    await monaco.setContent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40"><rect width="200" height="40" fill="red"/></svg>')
    // The editor closes a typed "<" by itself, which leaves one ">" after the text: a broken picture
    await page.keyboard.press('Delete')
    await expect
      .poll(() => fsp.readFile(path.join(testProject.path, 'logo.svg'), 'utf-8'), { timeout: 10_000 })
      .toMatch(/^<svg [^>]*width="200".*<\/svg>$/)

    await button(page, 'Open preview').click()
    await expect(picture).toBeVisible()
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 10_000 }).toBe(200)
  })

  test('an HTML page shows a change made in its source', async ({
    windowWithTestProject: page,
    appWithTestProject: app
  }) => {
    await new ProjectTreePage(page).fileRow('page.html').click()
    const preview = new HtmlPreviewPage(page, app)
    const title = async (): Promise<string> =>
      (await preview.snapshot(HtmlPreviewPage.target('page.html')))?.docTitle ?? ''
    await expect.poll(title, { timeout: 15_000 }).toBe('Before')

    await button(page, 'Open as source').click()
    const monaco = new MonacoPage(page, new KeyboardHelper(page))
    await monaco.waitForReady()
    await monaco.focus()
    await monaco.setContent('<!doctype html><html><head><title>Changed in the source</title></head><body></body></html>')
    await expect(new TabBarPage(page).dirtyDot('page.html')).toHaveCount(0, { timeout: 10_000 })

    await button(page, 'Open preview').click()
    await expect.poll(title, { timeout: 15_000 }).toBe('Changed in the source')
  })
})

test.describe('Export of a file with unsaved words', () => {
  test('the preview saves the source tab first, so the newest words are in the Word file', async ({
    windowWithTestProject: page,
    appWithTestProject: app,
    testProject
  }) => {
    const { panel, monaco } = await openSource(page, 'notes.md')
    await button(page, 'Open preview').click()
    await expect(panel.previewToolbar()).toBeVisible()
    await new TabBarPage(page).sourceTab('notes.md').click()
    await monaco.waitForReady()

    const target = path.join(testProject.path, 'out.docx')
    await stubDialog(app, 'showSaveDialog', { filePath: target, canceled: false })
    await monaco.appendContent('\nNewest words.\n')
    await button(page, 'Open preview').click()
    await clickToolbarAction(page, panel.previewToolbar(), TEST_IDS.TOOLBAR_BTN_EXPORT_DOCX)

    await expect.poll(() => wordText(target), { timeout: 20_000 }).toContain('Newest words.')
    expect(await fsp.readFile(path.join(testProject.path, 'notes.md'), 'utf-8')).toContain('Newest words.')
  })
})

test.describe('Source and preview of one Markdown file, both ways', () => {
  test.afterEach(async ({ windowWithTestProject: page }) => {
    await resetCommentSettings(page)
  })

  test('typing reaches the preview, a comment reaches the source, and typing after it keeps the comment', async ({
    windowWithTestProject: page,
    testProject
  }) => {
    const file = path.join(testProject.path, 'notes.md')
    const onDisk = (): Promise<string> => fsp.readFile(file, 'utf-8')
    await setGlobalSetting(page, 'comments', reviewer('Reviewer'))
    const { panel, monaco } = await openSource(page, 'notes.md')
    await monaco.placeCursorAfter('Second words.')
    await page.keyboard.insertText(' From source.')
    await expect.poll(onDisk, { timeout: 10_000 }).toContain('Second words. From source.')

    await panel.openPreview()
    const md = new MarkdownCommentsPage(page)
    await md.waitForComments()
    await expect(panel.previewPane()).toContainText('Second words. From source.')
    await md.modeOn()
    await md.addCommentOn(md.target('p', 3))
    await md.saveNewComment('Two way', 'notes.md', 'Reviewer')

    await panel.openAsSource()
    await monaco.waitForReady()
    await expect.poll(() => monaco.getContent(), { timeout: 10_000 }).toContain('Two way')
    await expect(panel.conflictNotification()).toHaveCount(0)

    await monaco.placeCursorAfter('Second words. From source.')
    await page.keyboard.insertText(' After the comment.')
    await expect.poll(onDisk, { timeout: 10_000 }).toContain('From source. After the comment.')
    expect(await onDisk()).toContain('Two way')
  })
})
