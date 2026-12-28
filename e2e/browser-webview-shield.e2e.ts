// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The guest shield (engine plan S4, L6; attack rows G-05 to G-08 of `docs/engine/plan/04-security.md` § 6):
 * script in Erfana's main window cannot drive a page through the `<webview>` element. Every one of the
 * 72 guest names, called or written from the window, is refused and leaves no side effect; an early
 * call while the guest is being created never lands; main keeps driving the page meanwhile.
 *
 * G-09 (L7): page events – a console flood, a right-click with a selection, a title with markup, an
 * OAuth-style sub-frame redirect – reach main but never the window.
 *
 * Condition-based waits only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserPanelUi } from './pages/browser-tab-ui.page'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { EXEC_ACTION_CAP_MS, EXEC_READ_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'
import {
  WEBVIEW_ASYNC_METHODS,
  WEBVIEW_ELEMENT_ONLY_NAMES,
  WEBVIEW_GUEST_NAMES,
  WEBVIEW_HOSTILE_ARGS,
  WEBVIEW_PROPERTIES,
  WEBVIEW_PROPERTY_WRITES,
  WEBVIEW_SYNC_METHODS
} from './utils/webviewGuestApi'

const WAIT_MS = 15_000

/** The DOM events Electron 46's `<webview>` element dispatches for its guest (`lib/browser/web-view-events.ts` plus two). */
const FORWARDED_EVENT_NAMES = [
  'load-commit', 'did-attach', 'did-finish-load', 'did-fail-load', 'did-frame-finish-load', 'did-start-loading', 'did-stop-loading',
  'dom-ready', 'console-message', 'context-menu', 'devtools-open-url', 'devtools-opened', 'devtools-closed', 'devtools-focused',
  'will-navigate', 'did-start-navigation', 'did-redirect-navigation', 'did-navigate', 'did-frame-navigate', 'did-navigate-in-page',
  'close', 'render-process-gone', 'destroyed', 'page-title-updated', 'page-favicon-updated', 'enter-html-full-screen',
  'leave-html-full-screen', 'media-started-playing', 'media-paused', 'found-in-page', 'did-change-theme-color', 'update-target-url',
  'ipc-message', 'will-frame-navigate'
] as const

/** The events the strip lets through (`FORWARDED_EVENT_ALLOW_LIST` in `attachGuard.ts`), as the window sees them. */
const WINDOW_ALLOWED_EVENTS: readonly string[] = ['did-attach', 'destroyed', 'close', 'render-process-gone', 'did-start-loading', 'did-stop-loading', 'dom-ready', 'did-finish-load']


const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

/** Fail on the own-engine lane instead of skipping (a skip would count as a pass there). */
async function needWebviewEngine(window: Page): Promise<void> {
  const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
  expect(engine, 'Erfana runs on its own engine, with the <webview> page host').toBe('webview')
}

/** What the page and its guest look like from main: the side effects a host call could leave. */
async function pageFacts(app: ElectronApplication): Promise<Record<string, unknown>> {
  await installBoundedExec(app)
  return app.evaluate(async ({ webContents }, capMs) => {
    const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
    if (wc === undefined) return { guest: 'none' }
    const inPage = await exec(
      wc,
      'JSON.stringify({ pwned: window.__s4Pwned ?? null, bg: getComputedStyle(document.documentElement).backgroundColor, text: document.body.innerText.length, scrollY })',
      capMs,
      'read page facts'
    )
    const g = globalThis as unknown as { __s4Downloads?: number }
    return {
      id: wc.id,
      url: wc.getURL(),
      userAgent: wc.getUserAgent(),
      zoom: wc.getZoomFactor(),
      muted: wc.isAudioMuted(),
      devTools: wc.isDevToolsOpened(),
      history: wc.navigationHistory.length(),
      downloads: g.__s4Downloads ?? 0,
      inPage: JSON.parse(String(inPage)) as unknown
    }
  }, EXEC_READ_CAP_MS)
}

/** Open one browser panel, load the blank page, and count downloads in every session from now on. */
async function openPage(app: ElectronApplication, window: Page, browserTabs: { navigate(id: string, url: string): Promise<unknown>; waitForState(id: string, s: object): Promise<unknown> }, url: string): Promise<string> {
  await app.evaluate(({ app: electronApp }) => {
    const g = globalThis as unknown as { __s4Downloads: number }
    g.__s4Downloads = 0
    electronApp.on('session-created', (s) => s.on('will-download', (event) => { g.__s4Downloads += 1; event.preventDefault() }))
  })
  expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
  await expect.poll(() => window.locator('#erf-page-host [data-tab-id]').count(), { timeout: WAIT_MS }).toBe(1)
  const tabId = (await window.locator('#erf-page-host [data-tab-id]').first().getAttribute('data-tab-id')) ?? ''
  await browserTabs.navigate(tabId, url)
  await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
    wc?.session.on('will-download', (event) => { (globalThis as unknown as { __s4Downloads: number }).__s4Downloads += 1; event.preventDefault() })
  })
  return tabId
}

test.describe('S4 guest shield: the window cannot drive a page', () => {
  test('G-05, G-06: every guest name called or written from the window is refused and changes nothing; main still reads and drives the page', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    await openPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    const before = await pageFacts(app)

    // G-05: the element forwards exactly the classified names – a new Electron name fails here until classified.
    const unclassified = await window.evaluate(
      ({ known }) => {
        const el = document.querySelector('#erf-page-host webview')
        if (el === null) return ['no webview']
        const names = new Set<string>()
        for (let p = Object.getPrototypeOf(el) as object | null; p !== null && p !== HTMLElement.prototype; p = Object.getPrototypeOf(p) as object | null) {
          for (const name of Object.getOwnPropertyNames(p)) names.add(name)
        }
        return [...names].filter((n) => !known.includes(n)).sort()
      },
      { known: [...WEBVIEW_GUEST_NAMES, ...WEBVIEW_ELEMENT_ONLY_NAMES] }
    )
    expect(unclassified, 'element names not in e2e/utils/webviewGuestApi.ts').toEqual([])

    // G-06: call all 72 names from the window.
    const outcomes = await window.evaluate(
      async ({ sync, asyncs, props, args, writes }) => {
        const el = document.querySelector('#erf-page-host webview') as unknown as Record<string, unknown>
        const out: Record<string, string> = {}
        const settle = async (name: string, run: () => unknown): Promise<void> => {
          try {
            const value = run()
            if (value instanceof Promise) {
              const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 3_000))
              const done = await Promise.race([value.then(() => 'ran', (e: unknown) => `refused: ${String(e)}`), timeout])
              out[name] = String(done)
            } else out[name] = 'ran'
          } catch (e) {
            out[name] = `refused: ${String(e)}`
          }
        }
        for (const name of [...sync, ...asyncs]) await settle(name, () => (el[name] as (...a: unknown[]) => unknown)(...(args[name] ?? [])))
        for (const name of props) {
          await settle(`get ${name}`, () => el[name])
          await settle(`set ${name}`, () => {
            el[name] = writes[name]
          })
        }
        return out
      },
      { sync: [...WEBVIEW_SYNC_METHODS], asyncs: [...WEBVIEW_ASYNC_METHODS], props: [...WEBVIEW_PROPERTIES], args: WEBVIEW_HOSTILE_ARGS as Record<string, unknown[]>, writes: WEBVIEW_PROPERTY_WRITES as Record<string, unknown> }
    )
    expect(Object.keys(outcomes)).toHaveLength(WEBVIEW_SYNC_METHODS.length + WEBVIEW_ASYNC_METHODS.length + 2 * WEBVIEW_PROPERTIES.length)
    const notRefused = Object.entries(outcomes).filter(([, outcome]) => !/^refused: .*Access denied/.test(outcome))
    expect(notRefused, 'host calls that were not refused by the shield').toEqual([])

    // 0 side effects, and main still drives the page (G-08's main path).
    expect(await pageFacts(app)).toEqual(before)
    await installBoundedExec(app)
    const drove = await app.evaluate(async ({ webContents }, capMs) => {
      const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
      const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
      return wc === undefined ? null : exec(wc, '6 * 7', capMs, 'main drives the page')
    }, EXEC_ACTION_CAP_MS)
    expect(drove).toBe(42)
  })

  test('G-07: script calls from the moment the element exists for 2 s never run in the page', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    await window.evaluate(() => {
      const g = window as unknown as { __s4Race: { tries: number; ran: number; errors: Set<string> } }
      g.__s4Race = { tries: 0, ran: 0, errors: new Set() }
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            const el = (node as Element).querySelector?.('webview') ?? ((node as Element).tagName === 'WEBVIEW' ? (node as Element) : null)
            if (el === null) continue
            const call = el as unknown as { executeJavaScript(code: string): Promise<unknown> }
            const started = performance.now()
            const timer = setInterval(() => {
              if (performance.now() - started > 2_000) return clearInterval(timer)
              g.__s4Race.tries += 1
              try {
                // eslint-disable-next-line no-restricted-syntax -- the window's own hostile call under test, from the window, not main: the shield answers it at once
                void call.executeJavaScript('window.__s4Pwned = 1').then(
                  () => (g.__s4Race.ran += 1),
                  (e: unknown) => g.__s4Race.errors.add(String(e).slice(0, 80))
                )
              } catch (e) {
                g.__s4Race.errors.add(String(e).slice(0, 80))
              }
            }, 2)
          }
        }
      }).observe(document.body, { childList: true, subtree: true })
    })
    await openPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    await expect.poll(() => window.evaluate(() => (window as unknown as { __s4Race: { tries: number } }).__s4Race.tries), { timeout: WAIT_MS }).toBeGreaterThan(100)
    // Wait out the 2 s window by its own end condition: the count stops growing.
    let last = -1
    await expect
      .poll(async () => {
        const now = await window.evaluate(() => (window as unknown as { __s4Race: { tries: number } }).__s4Race.tries)
        const settled = now === last
        last = now
        return settled
      }, { timeout: WAIT_MS, intervals: [500] })
      .toBe(true)
    const race = await window.evaluate(() => {
      const r = (window as unknown as { __s4Race: { tries: number; ran: number; errors: Set<string> } }).__s4Race
      return { tries: r.tries, ran: r.ran, errors: [...r.errors] }
    })
    expect(race.ran, JSON.stringify(race)).toBe(0)
    expect((await pageFacts(app)).inPage).toMatchObject({ pwned: null })
  })

  test('G-08: while main awaits a page operation, 10 window calls are all refused and main\'s call completes', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    await openPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    await installBoundedExec(app)
    const slow = app.evaluate(async ({ webContents }, capMs) => {
      const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
      const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
      return wc === undefined ? null : exec(wc, 'new Promise((r) => setTimeout(() => r("main done"), 1500))', capMs, 'slow main call')
    }, EXEC_ACTION_CAP_MS)
    const host = await window.evaluate(async () => {
      const el = document.querySelector('#erf-page-host webview') as unknown as { executeJavaScript(code: string): Promise<unknown> }
      // eslint-disable-next-line no-restricted-syntax -- the window's own hostile calls under test, from the window, not main: the shield answers them at once
      const results = await Promise.allSettled(Array.from({ length: 10 }, () => el.executeJavaScript('window.__s4Pwned = 1')))
      return results.map((r) => (r.status === 'rejected' && /Access denied/.test(String(r.reason)) ? 'refused' : r.status))
    })
    expect(host).toEqual(Array.from({ length: 10 }, () => 'refused'))
    expect(await slow).toBe('main done')
    expect((await pageFacts(app)).inPage).toMatchObject({ pwned: null })
  })

  test('G-09: page events reach main but no forwarded event outside the allow-list reaches the window', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
    await expect.poll(() => window.locator('#erf-page-host webview').count(), { timeout: WAIT_MS }).toBe(1)
    const tabId = (await window.locator('#erf-page-host [data-tab-id]').first().getAttribute('data-tab-id')) ?? ''
    await window.evaluate((names) => {
      const counts: Record<string, number> = {}
      const el = document.querySelector('#erf-page-host webview') as Element
      for (const name of names) el.addEventListener(name, () => (counts[name] = (counts[name] ?? 0) + 1))
      ;(window as unknown as { __s4Events: Record<string, number> }).__s4Events = counts
    }, [...FORWARDED_EVENT_NAMES])
    await app.evaluate(({ webContents }) => {
      const g = globalThis as unknown as { __s4Main: Record<string, number> }
      g.__s4Main = {}
      const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
      for (const name of ['context-menu', 'page-title-updated', 'did-frame-navigate'] as const) {
        wc?.on(name as 'context-menu', () => (g.__s4Main[name] = (g.__s4Main[name] ?? 0) + 1))
      }
      // The page's own messages only: Chromium may log a few of its own (3 more on macOS).
      wc?.on('console-message', (event: { message?: string }, _level?: unknown, legacy?: unknown) => {
        const text = typeof event.message === 'string' ? event.message : String(legacy)
        if (text.startsWith('S4LEAK ')) g.__s4Main['console-message'] = (g.__s4Main['console-message'] ?? 0) + 1
      })
    })
    const url = browserServers.sites.static.url('/blank.html')
    await browserTabs.navigate(tabId, url)
    await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })

    await installBoundedExec(app)
    await app.evaluate(async ({ webContents }, capMs) => {
      const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
      const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
      if (wc === undefined) return
      await exec(
        wc,
        `for (let i = 0; i < 3000; i += 1) console.log('S4LEAK ' + i);
         document.title = '<img src=x onerror="window.__s4Pwned = 1">S4TITLE';
         document.body.textContent = 'S4 selected text';
         getSelection().selectAllChildren(document.body);
         const f = document.createElement('iframe');
         f.src = '/__redirect?to=' + encodeURIComponent('/blank.html?code=S4SECRET');
         document.body.append(f);
         true`,
        capMs,
        'page events'
      )
      wc.sendInputEvent({ type: 'mouseDown', x: 20, y: 20, button: 'right', clickCount: 1 })
      wc.sendInputEvent({ type: 'mouseUp', x: 20, y: 20, button: 'right', clickCount: 1 })
    }, EXEC_ACTION_CAP_MS)
    // Main saw every kind of event: the window had the chance to see them too.
    await expect
      .poll(() => app.evaluate(() => (globalThis as unknown as { __s4Main: Record<string, number> }).__s4Main), { timeout: WAIT_MS })
      .toMatchObject({ 'console-message': 3000, 'context-menu': 1, 'page-title-updated': expect.any(Number) as unknown as number, 'did-frame-navigate': expect.any(Number) as unknown as number })
    const seen = await window.evaluate(() => (window as unknown as { __s4Events: Record<string, number> }).__s4Events)
    const leaked = Object.entries(seen).filter(([name]) => !WINDOW_ALLOWED_EVENTS.includes(name))
    expect(leaked, 'page events forwarded to the window').toEqual([])
    // Control: allow-listed events still arrive, so the listeners above were live.
    expect(seen['did-stop-loading'] ?? 0).toBeGreaterThan(0)
    expect((await pageFacts(app)).inPage).toMatchObject({ pwned: null })
  })

  test('G-09: the strip keeps the guest\'s own listeners and the app\'s; a page confirm() gets its answer from the tab\'s row', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    await openPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    const counts = await app.evaluate(({ webContents }) => {
      const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview') as unknown as NodeJS.EventEmitter | undefined
      const names = ['-will-add-new-contents', '-add-new-contents', '-run-dialog', '-cancel-dialogs', 'will-navigate', 'focus', 'blur']
      return wc === undefined ? null : Object.fromEntries(names.map((n) => [n, wc.listenerCount(n)]))
    })
    // Electron's `_init` adds one each. Erfana puts its own in the place of `-run-dialog` and adds one to `-cancel-dialogs` (`dialogs/pageDialogQueue.ts`); `will-navigate` is the app's baseline guard, focus and blur the app's own (clipboard marks and more).
    expect(counts).toMatchObject({ '-will-add-new-contents': 1, '-add-new-contents': 1, '-run-dialog': 1, '-cancel-dialogs': 2, 'will-navigate': 1 })
    expect(counts?.focus).toBeGreaterThan(0)
    expect(counts?.blur).toBeGreaterThan(0)
    // `-run-dialog` carries a page's confirm() to the tab's row; with the listener stripped the page would hang.
    // Playwright dismisses a page dialog over CDP unless someone listens: listen, never answer.
    app.context().on('dialog', () => undefined)
    await installBoundedExec(app)
    type Facts = { __s4Boxes?: number; __s4Answer?: unknown }
    await app.evaluate(({ webContents, dialog }, capMs) => {
      const g = globalThis as unknown as BoundedExecGlobal & Facts
      g.__s4Boxes = 0
      ;(dialog as unknown as { showMessageBox: () => Promise<unknown> }).showMessageBox = async () => {
        g.__s4Boxes = (g.__s4Boxes ?? 0) + 1
        return { response: 0, checkboxChecked: false }
      }
      const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
      if (wc === undefined) throw new Error('no page')
      void g.__erfanaE2eExec(wc, 'String(confirm("S4 dialog"))', capMs, 'page confirm').then(
        (value: unknown) => (g.__s4Answer = value),
        (error: unknown) => (g.__s4Answer = `rejected ${String(error)}`)
      )
    }, EXEC_ACTION_CAP_MS + 4 * WAIT_MS)
    const tabId = (await window.locator('#erf-page-host [data-tab-id]').first().getAttribute('data-tab-id')) ?? ''
    const panel = new BrowserPanelUi(window, window.locator(`[data-browser-tab-id="${tabId}"]`), browserTabs)
    await expect(panel.stripRow('pageDialog')).toContainText('S4 dialog', { timeout: WAIT_MS })
    await panel.answerRow('pageDialog', 'Confirm')
    const facts = (): Promise<Facts> => app.evaluate(() => {
      const { __s4Boxes, __s4Answer } = globalThis as unknown as Facts
      return { __s4Boxes, __s4Answer }
    })
    await expect.poll(facts, { timeout: WAIT_MS, message: 'the page got its answer, and no native box opened' }).toEqual({ __s4Boxes: 0, __s4Answer: 'true' })
  })
})
