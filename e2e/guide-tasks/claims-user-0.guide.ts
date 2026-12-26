// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Claim proofs: user-facing documentation claims checked in the real app.
 *
 * Each test proves one ledger entry in docs/user-guide/claims.json (the entry
 * id is in the test title). Controls are found by their user-visible labels;
 * the only stub is the native file picker, which Playwright cannot drive.
 */

import * as fs from 'fs'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { stubDialog } from 'electron-playwright-helpers'
import type { Locator, Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { HtmlPreviewPage, PREVIEW_BUDGET_MS } from '../pages/html-preview.page'
import { focusState } from '../pages/html-preview.focus'
import { realKeys } from '../utils/realKeys'

const REPO_ROOT = path.resolve(__dirname, '..', '..')
const SCANNED_PDF = path.join(REPO_ROOT, 'tests', 'fixtures', 'documents', 'scanned-page.pdf')

/** A project-tree row, by the file or folder name the user sees. */
function treeRow(window: Page, name: string): Locator {
  return window.getByRole('treeitem').filter({ has: window.getByText(name, { exact: true }) })
}

/** Path of the focused element, relative to the project, with `/` separators. */
async function focusedRel(window: Page, projectPath: string): Promise<string | null> {
  const abs = await window.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.path ?? null)
  if (abs === null) return null
  return abs.slice(projectPath.length).replace(/\\/g, '/').replace(/^\//, '')
}

test.describe('Claims: user docs (batch 0)', () => {
  test('getting-started/02 – Electron 46.0.0-beta.7 bundles Node.js 26.15.1', async ({ app }) => {
    const versions = await app.evaluate(() => ({
      node: process.versions.node,
      electron: process.versions.electron
    }))
    expect(versions).toEqual({ node: '26.15.1', electron: '46.0.0-beta.7' })
  })

  test.describe('packaged build', () => {
    // ELECTRON_FORCE_IS_PACKAGED is Electron's own switch: `app.isPackaged` is true, so Erfana takes its packaged paths.
    // Real OS keys, because Playwright's and `sendInputEvent`'s never reach the application menu.
    test.use({
      appEnv: { ELECTRON_FORCE_IS_PACKAGED: '1' },
      needsOsFocus: true,
      testProjectFiles: { 'page.html': '<!doctype html><title>Packaged reload</title><p>A page to load again.</p>\n' }
    })

    test('keyboard-shortcuts/67 – a packaged build binds no F12, and Cmd/Ctrl+R reloads the active HTML preview, never the window', async ({
      appWithTestProject: app,
      windowWithTestProject: window
    }) => {
      type Keys = { __claimKeys: string[] }
      type Marked = { __claimMarker?: true }
      expect(await app.evaluate(({ app: electronApp }) => electronApp.isPackaged)).toBe(true)

      // Every key that reaches the window or a page in it, as `<code>`.
      await app.evaluate(({ app: electronApp, webContents }) => {
        const keys: string[] = ((globalThis as unknown as Keys).__claimKeys = [])
        const record = (contents: Electron.WebContents): void => {
          contents.on('before-input-event', (_event, input) => {
            if (input.type === 'keyDown') keys.push(input.code)
          })
        }
        webContents.getAllWebContents().forEach(record)
        electronApp.on('web-contents-created', (_event, contents) => record(contents))
      })
      const arrived = (code: string): Promise<number> =>
        app.evaluate((_electron, c) => (globalThis as unknown as Keys).__claimKeys.filter((k) => k === c).length, code)
      const real = await realKeys(app)
      /** Press a real key and wait until it has reached the app. */
      const press = async (name: string, code: string): Promise<void> => {
        const before = await arrived(code)
        await real.press(name)
        await expect.poll(() => arrived(code), { message: `${name} reached the app` }).toBeGreaterThan(before)
      }
      const devToolsOpen = (): Promise<boolean> =>
        app.evaluate(({ webContents }) => webContents.getAllWebContents().some((contents) => contents.isDevToolsOpened()))
      const expectWindowKept = async (): Promise<void> => {
        expect(await window.evaluate(() => (window as unknown as Marked).__claimMarker), 'the window was not reloaded').toBe(true)
        await expect(treeRow(window, 'page.html'), 'the project is open').toBeVisible()
      }
      /** When the previewed page began to load: a reload changes it. */
      const preview = new HtmlPreviewPage(window, app)
      const loadedAt = (): Promise<string | null> => preview.eval('String(performance.timeOrigin)', HtmlPreviewPage.target('page.html'))

      try {
        await window.evaluate(() => {
          ;(window as unknown as Marked).__claimMarker = true
        })
        await window.getByRole('tree').locator('[role="treeitem"][tabindex="0"]').focus()

        // No preview open: nothing happens.
        await press('F12', 'F12')
        await press('ctrl+r', 'KeyR')
        await press('ctrl+shift+r', 'KeyR')

        // Opening the page takes longer than DevTools or a window reload needs to start, so the checks below are not early.
        await preview.open('page.html')
        await preview.waitForReady('page.html')
        expect(await devToolsOpen(), 'F12 opened no DevTools').toBe(false)
        await expectWindowKept()

        // The preview is the active tab: its page loads again, whether the focus is in Erfana or in the page.
        for (const [focus, name] of [
          ['Erfana', 'ctrl+r'],
          ['Erfana', 'ctrl+shift+r'],
          ['the page', 'ctrl+r']
        ] as const) {
          if (focus === 'the page') {
            await preview.placeholder('page.html').press('Enter')
            await expect.poll(async () => (await focusState(app, HtmlPreviewPage.target('page.html')))?.preview).toBe(true)
            await press('F12', 'F12')
          }
          const before = await loadedAt()
          expect(before).not.toBeNull()
          await press(name, 'KeyR')
          await expect
            .poll(async () => ((await loadedAt()) ?? before) !== before, {
              timeout: PREVIEW_BUDGET_MS,
              message: `${name} with the focus in ${focus} loads the page again`
            })
            .toBe(true)
          await preview.waitForReady('page.html')
        }
        await expectWindowKept()
        expect(await devToolsOpen(), 'F12 in the page opened no DevTools').toBe(false)
      } finally {
        real.stop()
      }
    })
  })

  test.describe('dialogs', () => {
    test.use({ testProjectFiles: { 'README.md': '# Readme\n' } })

    test('keyboard-shortcuts/73 – Enter on a focused Cancel button cancels', async ({
      windowWithTestProject: window,
      testProject
    }) => {
      const before = fs.readdirSync(testProject.path).sort()
      await window.getByRole('button', { name: 'Create new markdown file' }).click()
      const dialog = window.getByRole('dialog')
      await expect(dialog).toBeVisible({ timeout: 10_000 })
      await dialog.getByRole('textbox').fill('should-not-exist.md')

      const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true })
      await cancel.focus()
      await expect(cancel).toBeFocused()
      await window.keyboard.press('Enter')

      await expect(dialog).toHaveCount(0, { timeout: 10_000 })
      expect(fs.readdirSync(testProject.path).sort()).toEqual(before)
      await expect(treeRow(window, 'should-not-exist.md')).toHaveCount(0)
    })
  })

  test.describe('project tree', () => {
    test.use({
      testProjectFiles: {
        'notes.md': '# Notes\n\nOriginal.\n',
        'README.md': '# Readme\n',
        'docs/guide.md': '# Guide\n'
      }
    })

    test('readme/14 – live git status, drag-and-drop file management and keyboard navigation', async ({
      app,
      window,
      testProject
    }) => {
      test.setTimeout(90_000)
      const cwd = testProject.path
      const git = (...args: string[]): void => {
        execFileSync('git', args, { cwd, stdio: 'ignore' })
      }
      git('init', '--initial-branch=main')
      git('config', 'user.email', 'e2e@erfana.local')
      git('config', 'user.name', 'Erfana E2E')
      git('config', 'commit.gpgsign', 'false')
      git('add', '.')
      git('commit', '-m', 'baseline')

      await stubDialog(app, 'showOpenDialog', { filePaths: [cwd], canceled: false })
      await window.getByRole('button', { name: 'Open project', exact: true }).first().click()
      const notesRow = treeRow(window, 'notes.md')
      await expect(notesRow).toBeVisible({ timeout: 15_000 })
      await expect(notesRow.getByRole('img', { name: 'Modified' })).toHaveCount(0)

      // Live git status: an edit made outside the app shows as Modified, no refresh.
      fs.writeFileSync(path.join(cwd, 'notes.md'), '# Notes\n\nEdited outside Erfana.\n')
      await expect(notesRow.getByRole('img', { name: 'Modified' })).toBeVisible({ timeout: 15_000 })

      // Keyboard navigation: one Tab stop into the tree, arrows move, Enter opens.
      const tree = window.getByRole('tree')
      await tree.locator('[role="treeitem"][tabindex="0"]').focus()
      expect(await focusedRel(window, cwd)).toBe('')
      await window.keyboard.press('ArrowDown')
      expect(await focusedRel(window, cwd)).toBe('docs')
      await window.keyboard.press('End')
      expect(await focusedRel(window, cwd)).toBe('README.md')
      await window.keyboard.press('ArrowUp')
      expect(await focusedRel(window, cwd)).toBe('notes.md')
      await window.keyboard.press('Enter')
      await expect(window.getByRole('button', { name: 'Close notes.md' })).toBeVisible({ timeout: 10_000 })

      // Drag-and-drop: dragging a file onto a folder moves it on disk.
      const source = treeRow(window, 'README.md')
      const target = treeRow(window, 'docs')
      const from = await source.boundingBox()
      const to = await target.boundingBox()
      if (!from || !to) throw new Error('drag source or target is not visible')
      await window.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
      await window.mouse.down()
      await window.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12, { steps: 4 })
      await window.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
      await expect(target).toHaveAttribute('data-drop-target', 'true')
      await window.mouse.up()
      await expect.poll(() => fs.existsSync(path.join(cwd, 'docs', 'README.md')), { timeout: 10_000 }).toBe(true)
      expect(fs.existsSync(path.join(cwd, 'README.md'))).toBe(false)
    })
  })

  test.describe('import', () => {
    test.use({ testProjectFiles: { 'test.md': '# Test\n' } })

    test('readme/15 – import 50+ formats with local OCR (LiteParse)', async ({
      appWithTestProject: app,
      windowWithTestProject: window,
      testProject
    }) => {
      test.setTimeout(120_000)
      const importButton = window.getByRole('button', { name: 'Import a file' })
      await expect(importButton).toBeVisible({ timeout: 10_000 })

      // 50+: record the filters the native picker is opened with, then cancel it.
      await app.evaluate(({ dialog }) => {
        const g = globalThis as unknown as { __claimFilters?: unknown }
        dialog.showOpenDialog = (async (...args: unknown[]) => {
          const options = (args.length > 1 ? args[1] : args[0]) as { filters?: unknown }
          g.__claimFilters = options.filters
          return { canceled: true, filePaths: [] }
        }) as typeof dialog.showOpenDialog
      })
      await importButton.click()
      await expect
        .poll(() => app.evaluate(() => (globalThis as unknown as { __claimFilters?: unknown }).__claimFilters !== undefined))
        .toBe(true)
      const filters = (await app.evaluate(
        () => (globalThis as unknown as { __claimFilters: Array<{ name: string; extensions: string[] }> }).__claimFilters
      ))
      const importable = filters.find((f) => f.name === 'All Importable Files')
      expect(importable).toBeDefined()
      expect(new Set(importable?.extensions).size).toBeGreaterThanOrEqual(50)

      // Local OCR: a scanned PDF with no text layer imports to its recognised text.
      await stubDialog(app, 'showOpenDialog', { filePaths: [SCANNED_PDF], canceled: false })
      await importButton.click()
      const dialog = window.getByRole('dialog', { name: 'Import document' })
      await expect(dialog).toBeVisible({ timeout: 15_000 })
      await expect(dialog.getByLabel('Enable OCR text recognition')).toBeChecked()
      await dialog.getByRole('button', { name: 'Import', exact: true }).click()
      await expect(dialog.getByRole('button', { name: 'Done' })).toBeVisible({ timeout: 90_000 })
      const outPath = path.join(testProject.path, 'import', 'scanned-page.md')
      await expect.poll(() => fs.existsSync(outPath), { timeout: 10_000 }).toBe(true)
      expect(fs.readFileSync(outPath, 'utf-8')).toMatch(/hello\s+world/i)
    })
  })
})
