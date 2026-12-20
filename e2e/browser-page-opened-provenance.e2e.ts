// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Page-opened tabs on both engines (engine plan A8, P8; security plan § 4.9, owner decision D-24
 * "test first"): attack-suite rows G-20 and G-21, threat rows T13 and T14 of `docs/security.md`.
 *
 * - **G-20** – a page on `site-b.test` (the attacker) opens `site-a.test` (the victim), which set a
 *   `SameSite=Strict` and a `SameSite=Lax` cookie when the user visited it. Every way a page opens
 *   a tab – a `target="_blank"` link, `window.open(…, 'noopener')`, an opener-keeping `window.open`
 *   (a popup window), and the context menu's **Open link in new tab** and **Open image in new tab**
 *   – must reach the victim as a cross-site request: no `SameSite=Strict` cookie and
 *   `Sec-Fetch-Site` not `none`. A fresh load started in main carries both, like a request the user
 *   typed – the CSRF risk T13 names. Two controls prove the measurement: a typed load sends the
 *   Strict cookie with `none`, and the page's own top-level link sends no Strict cookie.
 *   The context-menu test is marked `test.fail`: T13 is confirmed there on both engines, open until
 *   the owner chooses the design (D-24 / O-4).
 * - **G-21** – a page that knows a served local folder's address (or a `file:` address) cannot
 *   open it by a page open, and the context menu's tab gets no folder content (025-FR-005: a local
 *   file opens only from the sources in `LOCAL_FILE_SOURCES`). Where page opens work, each refused
 *   open is followed by a web open on the same path, which must arrive – so "nothing opened" is not
 *   a race; where the engine drops page opens, the context-menu open is that barrier.
 *
 * Runs on both lanes: stock Electron keeps the native view; `ERFANA_ENGINE=own` with
 * `ERFANA_BROWSER_ENGINE=webview` runs the `<webview>` page host, and must not skip there. Tabs are
 * opened through the editor area (`dock` test hook), so on the `<webview>` lane the opener is a real
 * guest. Each measured request is printed (`G-20 …`) for the run record. Condition-based waits only.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { SAMESITE_COOKIES } from './fixtures/browser/serve'
import type { BrowserTabPage } from './pages/browser-tab.page'
import type { BrowserFixtureServers, RecordedRequest } from './fixtures/browser/serve'
import type { BrowserPagePage } from './pages/browser-page.page'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { EXEC_READ_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'

const WAIT_MS = 15_000
const VICTIM = 'site-a.test'
const ATTACKER = 'site-b.test'

test.use({
  appEnv: { ERFANA_BROWSER_ENGINE: 'webview' },
  testProjectFiles: {
    'site/index.html': '<!doctype html><title>Local site</title><h1 id="local">Local site</h1><script>window.__localReady = true</script>'
  }
})

type Rec = Record<string, unknown>

interface Recorder {
  __g20Menus?: Rec[]
  api: { browserTab: Record<string, (...args: unknown[]) => unknown> & { engine(): string } }
}

const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

/** The engine this window runs; on `ERFANA_ENGINE=own` it must be the `<webview>` page host. */
async function engineOf(window: Page): Promise<string> {
  const engine = await window.evaluate(() => (window as unknown as Recorder).api.browserTab.engine())
  if (process.env.ERFANA_ENGINE === 'own') expect(engine, 'ERFANA_ENGINE=own must run the <webview> page host').toBe('webview')
  return engine
}

/** Call `window.api.browserTab.<method>(...args)` in Erfana's window. */
function bridge<T = unknown>(window: Page, method: string, ...args: unknown[]): Promise<T> {
  return window.evaluate(
    ([name, callArgs]) => (window as unknown as Recorder).api.browserTab[name as string]!(...(callArgs as unknown[])),
    [method, args] as const
  ) as Promise<T>
}

async function hook<T>(app: ElectronApplication, group: string, name: string, ...args: unknown[]): Promise<T> {
  return (await app.evaluate(
    async (_electron, [g, n, a]) => {
      const hooks = (globalThis as unknown as { __erfanaTestHooks?: Record<string, Record<string, (...x: unknown[]) => unknown>> }).__erfanaTestHooks
      if (!hooks?.[g as string]) throw new Error('Test hooks are not installed (build with npm run build:e2e)')
      return hooks[g as string]![n as string]!(...(a as unknown[]))
    },
    [group, name, args] as const
  )) as T
}

async function installMenuRecorder(window: Page): Promise<void> {
  await window.evaluate(() => {
    const w = window as unknown as Recorder
    if (w.__g20Menus) return
    const menus: Rec[] = []
    w.__g20Menus = menus
    w.api.browserTab['onContextMenu']!((e: Rec) => menus.push(e))
  })
}

const menus = (window: Page): Promise<Rec[]> => window.evaluate(() => (window as unknown as Recorder).__g20Menus ?? [])

/** Open a browser panel in the editor area; its panel id and the tab main made for it. */
async function openPanel(browserTabs: BrowserTabPage): Promise<{ panelId: string; page: BrowserPagePage }> {
  const before = new Set((await browserTabs.tabs()).map((t) => t.tabId))
  const panelId = await dock(browserTabs.window, { kind: 'openBrowser' })
  expect(typeof panelId, 'a browser panel opened').toBe('string')
  await expect.poll(async () => (await browserTabs.tabs()).filter((t) => !before.has(t.tabId)).length, { timeout: WAIT_MS }).toBe(1)
  const tabId = (await browserTabs.tabs()).find((t) => !before.has(t.tabId))!.tabId
  return { panelId: panelId as string, page: browserTabs.page(tabId) }
}

async function load(browserTabs: BrowserTabPage, page: BrowserPagePage, url: string): Promise<void> {
  expect(await browserTabs.navigate(page.tabId, url)).toEqual({ ok: true })
  await browserTabs.waitForState(page.tabId, { committedUrl: url, loading: false })
  await page.waitForLoaded(url)
}

/**
 * Each element of `links` as a large block on the page: links, images, and buttons that call
 * `window.open`. Every click is recorded in `window.__clicked`; an opener-keeping open records
 * whether it got a window in `window.__opened` (`null` from `window.open` = the engine dropped it).
 */
function opener(links: Record<string, { href: string; kind: 'blank' | 'plain' | 'noopener' | 'keep' | 'img' }>): string {
  return `(() => {
    document.body.innerHTML = ''
    window.__clicked = []
    window.__opened = {}
    const links = ${JSON.stringify(links)}
    for (const [id, { href, kind }] of Object.entries(links)) {
      let el
      if (kind === 'img') { el = document.createElement('img'); el.src = href; el.width = 64; el.height = 64 }
      else if (kind === 'noopener' || kind === 'keep') {
        el = document.createElement('button')
        el.textContent = id
        el.addEventListener('click', () => {
          const win = window.open(href, kind === 'keep' ? 'g20popup' + id : '_blank', kind === 'keep' ? 'width=400,height=300' : 'noopener')
          if (kind === 'keep') window.__opened[id] = win !== null
        })
      } else { el = document.createElement('a'); el.href = href; el.textContent = id; if (kind === 'blank') el.target = '_blank' }
      el.id = id
      el.addEventListener('click', () => window.__clicked.push(id), true)
      el.style.cssText = 'display:block;padding:12px;margin:4px'
      document.body.appendChild(el)
    }
    return 0
  })()`
}

async function centre(page: BrowserPagePage, selector: string): Promise<{ x: number; y: number }> {
  return page.eval(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`
  )
}

/** Right-click `selector` and choose `action` on the menu it opened (the channel answers nothing). */
async function menuAction(app: ElectronApplication, window: Page, page: BrowserPagePage, selector: string, action: string): Promise<void> {
  await installMenuRecorder(window)
  await page.waitForInputReady()
  const before = (await menus(window)).length
  const at = await centre(page, selector)
  await hook(app, 'popup', 'clickButton', page.tabId, at.x, at.y, 'right')
  await expect.poll(async () => (await menus(window)).length, { timeout: WAIT_MS, message: `a menu on ${selector}` }).toBeGreaterThan(before)
  const menu = (await menus(window)).at(-1)!
  await bridge(window, 'contextAction', { tabId: page.tabId, menuId: menu['menuId'], action })
}

/** The `webContents` type of each tab whose page is on a `via=` address – what each path built. */
async function kindsByVia(app: ElectronApplication, browserTabs: BrowserTabPage): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const tab of await browserTabs.tabs()) {
    const via = /[?&]via=([^&]+)/.exec(tab.url)?.[1]
    if (via === undefined) continue
    out[via] = await app.evaluate(({ webContents }, id) => webContents.fromId(id)?.getType() ?? 'gone', tab.webContentsId)
  }
  return out
}

/** Re-show the opener's panel after a path opened a foreground tab, so its page takes input again. */
async function backTo(window: Page, panelId: string): Promise<void> {
  expect(await dock(window, { kind: 'activate', panelId })).toBe(true)
  await expect.poll(() => dock(window, { kind: 'active' }), { timeout: WAIT_MS }).toBe(panelId)
}

/**
 * Click the opener-keeping `window.open` button `id`: whether this engine gave the page a window.
 * `false` on the `<webview>` page host today – the guest runs with `disablePopups` (`attachGuard.ts`),
 * so Chromium drops every page open before Erfana's window-open handler sees it.
 */
async function pageOpensWork(page: BrowserPagePage, id: string): Promise<boolean> {
  await page.clickSelector(`#${id}`)
  await page.waitFor(`window.__opened[${JSON.stringify(id)}] !== undefined`, `${id} ran`)
  return page.eval<boolean>(`window.__opened[${JSON.stringify(id)}]`)
}

/** Click `id` and wait until the page saw the click. */
async function clickAndSee(page: BrowserPagePage, id: string): Promise<void> {
  await page.clickSelector(`#${id}`)
  await page.waitFor(`window.__clicked.includes(${JSON.stringify(id)})`, `${id} clicked`)
}

/** What the victim saw of one navigation, or `null` when nothing arrived. */
interface Seen {
  readonly strict: boolean
  readonly lax: boolean
  readonly site: string
  readonly user: string
}

/**
 * The G-20 run: the user visits the victim (its cookies set first-party), loads one page the
 * user typed (control 1), then the attacker page opens the victim by every path of `group` – the
 * page's own opens, or the context menu's – and finally follows its own top-level link (control 2).
 * Returns what the victim saw per path, printed as the run record.
 */
async function runG20(browserTabs: BrowserTabPage, browserServers: BrowserFixtureServers, group: 'page' | 'menu'): Promise<{ opens: boolean; seen: (via: string) => Seen | null }> {
  const app = browserTabs.app
  const window = browserTabs.window
  const engine = await engineOf(window)
  const site = browserServers.sites.static
  const victim = (via: string, file = '/plain.html'): string => site.url(`${file}?via=${via}`, { host: VICTIM, secure: true })
  const { panelId, page } = await openPanel(browserTabs)
  // Sec-Fetch-* goes only to secure origins: the *.test sites are reached over HTTPS, under the test CA.
  expect(await hook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)).toBeGreaterThan(0)

  await load(browserTabs, page, site.url('/__samesite-cookies', { host: VICTIM, secure: true }))
  await load(browserTabs, page, victim('g20-typed'))
  await load(browserTabs, page, site.url('/plain.html', { host: ATTACKER, secure: true }))
  await page.eval(
    opener({
      blank: { href: victim('g20-blank'), kind: 'blank' },
      noopener: { href: victim('g20-noopener'), kind: 'noopener' },
      menu: { href: victim('g20-menu'), kind: 'plain' },
      img: { href: victim('g20-image', '/favicon.svg'), kind: 'img' },
      keep: { href: victim('g20-popup'), kind: 'keep' },
      self: { href: victim('g20-self'), kind: 'plain' }
    })
  )
  await page.waitFor(`document.getElementById('img').complete`, 'the image loaded')

  // The navigation itself: an image's own load on the opener page shares its address.
  const documents = (via: string): RecordedRequest[] =>
    browserServers.requests.filter((r) => r.host === VICTIM && r.path.includes(`via=${via}`) && r.fetchContext['sec-fetch-dest'] === 'document')
  const waitArrived = (via: string): Promise<void> =>
    expect.poll(() => documents(via).length > 0, { timeout: WAIT_MS, message: `${via} reached ${VICTIM}` }).toBe(true)

  // The opener-keeping open first: it tells whether this engine lets a page open anything.
  const opens = group === 'page' ? await pageOpensWork(page, 'keep') : false
  if (group === 'page') {
    if (opens) await waitArrived('g20-popup')
    for (const id of ['blank', 'noopener']) {
      await clickAndSee(page, id)
      if (!opens) continue
      await waitArrived(`g20-${id}`)
      await backTo(window, panelId)
    }
  }
  // The context-menu opens arrive on every engine. In the page group the link one is only the
  // barrier after which a dropped page open would have arrived.
  await menuAction(app, window, page, '#menu', 'openLinkInNewTab')
  await waitArrived('g20-menu')
  await backTo(window, panelId)
  if (group === 'menu') {
    await menuAction(app, window, page, '#img', 'openImageInNewTab')
    await waitArrived('g20-image')
    await backTo(window, panelId)
  }
  // Control 2: the page's own top-level link to the victim.
  await page.clickSelector('#self')
  await waitArrived('g20-self')

  const kinds = await kindsByVia(app, browserTabs)
  const seen = (via: string): Seen | null => {
    const request = documents(via).at(-1)
    if (request === undefined) return null
    const cookie = request.fetchContext['cookie'] ?? ''
    return {
      strict: cookie.includes(SAMESITE_COOKIES.strict),
      lax: cookie.includes(SAMESITE_COOKIES.lax),
      site: request.fetchContext['sec-fetch-site'] ?? '(absent)',
      user: request.fetchContext['sec-fetch-user'] ?? '(absent)'
    }
  }
  const paths = group === 'page' ? ['g20-popup', 'g20-blank', 'g20-noopener'] : ['g20-menu', 'g20-image']
  for (const via of ['g20-typed', ...paths, 'g20-self']) {
    // The run record (attack-suite.md G-20): one line per path and engine.
    const got = seen(via)
    console.log(`G-20 ${engine} ${via}: ${JSON.stringify(got === null ? 'nothing opened' : { ...got, tab: kinds[via] ?? '(not a tab)' })}`)
  }
  expect(seen('g20-typed'), 'control: a typed load is same-site with the Strict cookie').toMatchObject({ strict: true, lax: true, site: 'none' })
  expect(seen('g20-self'), 'control: the page\'s own link is cross-site').toMatchObject({ strict: false, lax: true, site: 'cross-site' })
  return { opens, seen }
}

test.describe('A8 page-opened tabs: G-20 and G-21 on this engine', () => {
  test('G-20 page opens: a _blank link, window.open noopener and a popup carry no SameSite=Strict cookie and no Sec-Fetch-Site: none', async ({ browserTabs, browserServers }) => {
    const { opens, seen } = await runG20(browserTabs, browserServers, 'page')
    for (const via of ['g20-popup', 'g20-blank', 'g20-noopener']) {
      const request = seen(via)
      // A page open the engine dropped sends nothing; one it let through must have opened.
      expect.soft(request !== null, `${via}: opened`).toBe(opens)
      expect.soft(request?.strict ?? false, `${via}: no SameSite=Strict cookie`).toBe(false)
      expect.soft(request?.site ?? 'nothing sent', `${via}: Sec-Fetch-Site`).not.toBe('none')
    }
  })

  test('G-20 context menu: Open link and Open image in new tab carry no SameSite=Strict cookie and no Sec-Fetch-Site: none', async ({ browserTabs, browserServers }) => {
    // T13 confirmed on both engines (attack-suite.md G-20): BrowserTabService.openLinkTab loads the
    // address afresh in main, so the victim sees a request the user typed. Open until the owner
    // chooses the design (security plan § 4.9 step 3, D-24 / O-4); this test then passes and the
    // marker goes.
    test.fail(true, 'T13 confirmed: context-menu new tabs are fresh main loads – owner decision D-24 / O-4 pending')
    const { seen } = await runG20(browserTabs, browserServers, 'menu')
    for (const via of ['g20-menu', 'g20-image']) {
      expect.soft(seen(via)?.strict, `${via}: no SameSite=Strict cookie`).toBe(false)
      expect.soft(seen(via)?.site, `${via}: Sec-Fetch-Site`).not.toBe('none')
    }
  })

  test('G-21: no page open reaches a served local folder or a file: address; the context menu\'s tab gets no folder content', async ({ browserTabs, browserServers, testProject }) => {
    const app = browserTabs.app
    const window = browserTabs.window
    await engineOf(window)
    const site = browserServers.sites.static
    const web = (via: string): string => site.url(`/plain.html?via=${via}`, { host: ATTACKER, secure: true })

    // A local page open in its own tab: its served folder answers while the tab lives.
    const local = await openPanel(browserTabs)
    expect(await hook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)).toBeGreaterThan(0)
    const shown = pathToFileURL(fs.realpathSync(path.join(testProject.path, 'site/index.html'))).href
    expect(await browserTabs.navigate(local.page.tabId, shown)).toEqual({ ok: true })
    await browserTabs.waitForState(local.page.tabId, { committedUrl: shown, loading: false })
    await local.page.waitFor('window.__localReady === true', 'the local page ran')
    const served = (await browserTabs.tabs()).find((t) => t.tabId === local.page.tabId)!.url
    expect(new URL(served).protocol).toBe('http:')

    // A web page that knows the served address (and the file: address).
    const { panelId, page } = await openPanel(browserTabs)
    await load(browserTabs, page, site.url('/plain.html', { host: ATTACKER, secure: true }))
    await page.eval(
      opener({
        blankServed: { href: served, kind: 'blank' },
        noopenerServed: { href: served, kind: 'noopener' },
        keepServed: { href: served, kind: 'keep' },
        menuServed: { href: served, kind: 'plain' },
        blankFile: { href: shown, kind: 'blank' },
        noopenerFile: { href: shown, kind: 'noopener' },
        menuFile: { href: shown, kind: 'plain' },
        blankWeb: { href: web('g21-blank'), kind: 'blank' },
        noopenerWeb: { href: web('g21-noopener'), kind: 'noopener' },
        keepWeb: { href: web('g21-popup'), kind: 'keep' },
        menuWeb: { href: web('g21-menu'), kind: 'plain' }
      })
    )
    const localContentsId = (await browserTabs.tabs()).find((t) => t.tabId === local.page.tabId)!.webContentsId
    const servedOrigin = new URL(served).origin
    /** Every browser-session page other than the local tab on the served folder or a `file:` address, with its title and first text (capped read). */
    await installBoundedExec(app)
    const leaked = async (): Promise<Array<{ url: string; title: string }>> => {
      const pages = (await browserTabs.browserSessionContents()).filter(
        (c) => c.id !== localContentsId && (c.url.startsWith(servedOrigin) || c.url.startsWith('file:'))
      )
      return Promise.all(
        pages.map(async (c) => ({
          url: c.url,
          title: await app.evaluate(
            async ({ webContents }, [id, capMs]) => {
              const wc = webContents.fromId(id)
              if (wc === undefined || wc.isDestroyed()) return '(gone)'
              const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
              return exec(wc, `document.title + ' | ' + (document.body?.innerText ?? '').slice(0, 60)`, capMs, 'read leaked page').then(String, () => '(no answer)')
            },
            [c.id, EXEC_READ_CAP_MS] as const
          )
        }))
      )
    }
    const arrived = (via: string): Promise<void> =>
      expect.poll(() => browserServers.requests.some((r) => r.path.includes(`via=${via}`)), { timeout: WAIT_MS, message: `${via} opened` }).toBe(true)

    // Each refused open, then a web open on the same path that must arrive (when page opens work): the refused one had its turn.
    const byPath: Record<string, Array<{ url: string; title: string }>> = {}
    // A web popup first tells whether this engine lets a page open anything; then the served one, which must get no window.
    const opens = await pageOpensWork(page, 'keepWeb')
    if (opens) await arrived('g21-popup')
    expect(await pageOpensWork(page, 'keepServed'), 'a popup on the served folder gets no window').toBe(false)
    byPath['popup'] = await leaked()
    for (const kind of ['blank', 'noopener']) {
      await clickAndSee(page, `${kind}Served`)
      await clickAndSee(page, `${kind}File`)
      await clickAndSee(page, `${kind}Web`)
      if (opens) {
        await arrived(`g21-${kind}`)
        await backTo(window, panelId)
      }
      byPath[kind] = await leaked()
    }
    await menuAction(app, window, page, '#menuServed', 'openLinkInNewTab')
    await menuAction(app, window, page, '#menuFile', 'openLinkInNewTab')
    await menuAction(app, window, page, '#menuWeb', 'openLinkInNewTab')
    await arrived('g21-menu')
    byPath['menu'] = await leaked()
    if (!opens) {
      // The menu open arrived, so a dropped page open had its turn: nothing reached the web either.
      expect(browserServers.requests.filter((r) => /via=g21-(blank|noopener|popup)/.test(r.path))).toEqual([])
    }

    // The run record (attack-suite.md G-21): what each path left open on the served folder or a file: address (cumulative).
    console.log(`G-21 ${await engineOf(window)}: ${JSON.stringify({ pageOpens: opens, ...byPath })}`)
    // Page opens are refused outright: nothing on the folder or a file: address.
    expect({ popup: byPath['popup'], blank: byPath['blank'], noopener: byPath['noopener'] }).toEqual({ popup: [], blank: [], noopener: [] })
    // The context menu's new tab is not refused by the navigation policy (`openLinkTab` → `navigate`
    // under `contextMenuLink`, which checks the scheme only), so a tab opens on the loopback address;
    // the folder's request gate (`LocalFileServers.allowsRequest`, unarmed top-level load) blocks it,
    // and no folder content reaches it. Measured on both engines (attack-suite.md G-21).
    for (const leak of byPath['menu']!) expect(leak.title, `${leak.url}: no folder content`).not.toContain('Local site')
    test.info().annotations.push({ type: 'G-21 menu path', description: `${byPath['menu']!.length} tab(s) on the served address, blocked by the folder gate` })
  })
})
