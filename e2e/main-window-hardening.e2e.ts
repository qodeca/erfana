// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Engine plan S2 – main-window hardening, on the real app (docs/engine/plan/04-security.md § 4.1–4.2, § 6).
 *
 * - G-14: the main window's preferences read back hardened, and the host page has no Node.
 * - G-12: the main window has no sub-frames – the CSP says so, Markdown frame tags render nothing, and a scripted
 *   frame with a src loads no document and creates no guest. Known gap (measured on Electron 44): a scripted srcdoc
 *   frame still loads – CSP frame-src does not cover about:srcdoc and Electron sends no will-frame-navigate for it (#614).
 *
 * Unit forms: `src/main/services/session/mainWindowHardening.test.ts`, the sanitizer guard in
 * `src/shared/markdown/previewPipeline.test.ts` and the lint guard in `src/main/utils/eslintNoSubframeGuard.test.ts`.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/index'
import { MD_COMMENT_BUDGET_MS } from './pages/markdown-comments.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { EXEC_READ_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'

const FILE = 'frames.md'
const TEXT = [
  '# Frames',
  'Before the frames.',
  '<iframe src="https://example.com/"></iframe>',
  '<iframe srcdoc="<p id=&quot;md-inner&quot;>inside</p>"></iframe>',
  '<embed src="frames.md" type="text/html">',
  '<object data="frames.md" type="text/html"></object>',
  '<webview src="https://example.com/"></webview>',
  '<frameset><frame src="frames.md"></frameset>',
  'After the frames.',
  ''
].join('\n\n')

const FRAME_LIKE = 'iframe, frame, frameset, embed, object, webview, portal'

test.use({ testProjectFiles: { [FILE]: TEXT } })

/** The URLs of every sub-frame of the window showing `page`, read in main. */
function subFrameUrls(app: ElectronApplication, page: Page): Promise<string[] | null> {
  return app.evaluate(({ webContents }, url) => {
    const host = webContents.getAllWebContents().find((c) => c.getURL() === url)
    if (host === undefined) return null
    return host.mainFrame.framesInSubtree.filter((f) => f !== host.mainFrame).map((f) => f.url)
  }, page.url())
}

/** How many `webContents` exist, and how many of them are `<webview>` guests. */
function contentsCount(app: ElectronApplication): Promise<{ all: number; guests: number }> {
  return app.evaluate(({ webContents }) => {
    const all = webContents.getAllWebContents()
    return { all: all.length, guests: all.filter((c) => c.getType() === 'webview').length }
  })
}

test.describe('engine plan S2: main-window hardening', () => {
  test('G-14 the main window preferences read back hardened, and the host page has no Node', async ({
    appWithTestProject: app,
    windowWithTestProject: page
  }) => {
    const prefs = await app.evaluate(({ webContents }, url) => {
      const host = webContents.getAllWebContents().find((c) => c.getURL() === url)
      // Not in Electron's typings, but on every webContents: Electron's own guest-view code reads it.
      const read = host as unknown as { getLastWebPreferences?: () => Electron.WebPreferences | null } | undefined
      const p = read?.getLastWebPreferences?.()
      return p === undefined || p === null
        ? null
        : { sandbox: p.sandbox, contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, nodeIntegrationInSubFrames: p.nodeIntegrationInSubFrames }
    }, page.url())
    expect(prefs).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false })

    const host = await page.evaluate(() => {
      const g = globalThis as Record<string, unknown>
      return { require: typeof g.require, process: typeof g.process, module: typeof g.module, Buffer: typeof g.Buffer }
    })
    expect(host).toEqual({ require: 'undefined', process: 'undefined', module: 'undefined', Buffer: 'undefined' })
  })

  test("G-12 the CSP has frame-src 'none' and object-src 'self'", async ({ windowWithTestProject: page }) => {
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
    const directives = (csp ?? '').split(';').map((d) => d.trim())
    expect(directives).toContain("frame-src 'none'")
    expect(directives).toContain("object-src 'self'")
  })

  test('G-12 Markdown frame tags render nothing in the main window', async ({ appWithTestProject: app, windowWithTestProject: page }) => {
    await new ProjectTreePage(page).fileRow(FILE).click()
    const preview = page.locator('.markdown-preview-content')
    await expect(preview).toContainText('After the frames.', { timeout: MD_COMMENT_BUDGET_MS })
    await expect(preview).toContainText('Before the frames.')
    expect(await page.locator(FRAME_LIKE).count()).toBe(0)
    expect(await page.locator('#md-inner, #user-content-md-inner').count()).toBe(0)
    expect(await subFrameUrls(app, page)).toEqual([])
    expect((await contentsCount(app)).guests).toBe(0)
  })

  test('G-12 a scripted frame with a src loads no document and creates no guest', async ({
    appWithTestProject: app,
    windowWithTestProject: page
  }) => {
    const before = await contentsCount(app)
    expect(before.guests).toBe(0)
    // A data: frame (navigated after insertion) and a file: frame of the app's own page. The CSP's
    // frame-src 'none' blocks both: each ends as an empty document with an opaque origin.
    await page.evaluate(async () => {
      const add = (id: string, src: string, navigateLater: boolean): Promise<void> =>
        new Promise<void>((resolve) => {
          const frame = document.createElement('iframe')
          frame.id = id
          if (navigateLater) document.body.appendChild(frame)
          frame.addEventListener('load', () => resolve(), { once: true })
          frame.src = src
          if (!navigateLater) document.body.appendChild(frame)
        })
      await add('s2-data', 'data:text/html,<p>s2-data</p>', true)
      await add('s2-file', location.href.split('#')[0] + '?s2-file', false)
    })
    await installBoundedExec(app)
    const frames = await app.evaluate(
      async ({ webContents }, [url, capMs]) => {
        const exec = (globalThis as unknown as BoundedExecGlobal).__erfanaE2eExec
        const host = webContents.getAllWebContents().find((c) => c.getURL() === url)
        if (host === undefined) return null
        const out: { url: string; origin: string; text: unknown }[] = []
        for (const f of host.mainFrame.framesInSubtree) {
          if (f === host.mainFrame) continue
          out.push({ url: f.url, origin: f.origin, text: await exec(f, 'document.body ? document.body.innerText : ""', capMs as number, 's2-frame') })
        }
        return out
      },
      [page.url(), EXEC_READ_CAP_MS] as const
    )
    expect(frames).not.toBeNull()
    expect(frames!.map((f) => ({ origin: f.origin, text: f.text }))).toEqual([
      { origin: 'null', text: '' },
      { origin: 'null', text: '' }
    ])
    expect(await contentsCount(app)).toEqual(before)
    await page.evaluate(() => {
      document.getElementById('s2-data')?.remove()
      document.getElementById('s2-file')?.remove()
    })
  })

  test('G-12 known gap: a scripted srcdoc frame still loads into the main window', async ({
    appWithTestProject: app,
    windowWithTestProject: page
  }) => {
    // Measured on Electron 44: CSP frame-src does not apply to about:srcdoc, and Electron sends no
    // will-frame-navigate for it, so the frame loads with the app's own origin. Only script already
    // running in the app window can make one: Markdown cannot (sanitizer guard), and renderer code may
    // not (lint guard). Expected to fail until the fix for #614 lands; if this starts passing,
    // drop test.fail and make it a plain G-12 check.
    test.fail(true, 'Known gap #614 (https://github.com/qodeca/erfana/issues/614): a scripted srcdoc frame loads in the main window')
    const before = await contentsCount(app)
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const frame = document.createElement('iframe')
          frame.id = 's2-srcdoc'
          frame.srcdoc = '<p id="s2-marker">inside</p>'
          frame.addEventListener('load', () => resolve(), { once: true })
          document.body.appendChild(frame)
        })
    )
    try {
      expect(await contentsCount(app)).toEqual(before)
      const loaded = await page.evaluate(
        () => (document.getElementById('s2-srcdoc') as HTMLIFrameElement).contentDocument?.getElementById('s2-marker') !== null
      )
      expect(loaded, 'the srcdoc document loaded into the main window').toBe(false)
    } finally {
      await page.evaluate(() => document.getElementById('s2-srcdoc')?.remove())
    }
  })
})
