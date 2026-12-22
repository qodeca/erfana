// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * E14 check, driven from inside the app's main process instead of by Playwright.
 *
 * On Erfana's own engine a `<webview>` guest attaches only once its window is
 * visible. A browser tab opened while the window is hidden must still open when
 * the window shows, however long it was hidden. Playwright cannot show this bug:
 * its Electron launcher turns Chromium's background throttling off and its focus
 * emulation keeps the page "visible" after `BrowserWindow.hide()`, so the guest
 * attaches at once (measured on Linux: `document.visibilityState` stayed
 * "visible"). This script is preloaded into the main process (`-r`) and the app
 * runs as shipped:
 *
 *   ERFANA_ENGINE=own npm ci && npx electron-vite build
 *   NODE_ENV=development ERFANA_E2E_FAST_SHELL=1 ERFANA_E2E_TEST_HOOKS=1 \
 *     ERFANA_E14_PROJECT=<folder> ./node_modules/.bin/electron \
 *     -r ./e2e/fixtures/webviewHiddenAttachDriver.cjs . --user-data-dir=<dir> --use-mock-keychain
 *
 * On Linux run it under Xvfb (`xvfb-run -a env -u WAYLAND_DISPLAY … --ozone-platform=x11`).
 *
 * Steps: open the project, check the `<webview>` page host is on, hide the
 * window and wait until the page itself reports "hidden" (a run where it never
 * does is invalid, exit 2), open a browser tab, hold it hidden for
 * ERFANA_E14_HIDDEN_MS (default 20 s – past the window's 5 s attach wait and
 * main's 15 s claim window), show the window, then navigate the tab to a page
 * served from main and require that page to load in a live, attached guest
 * within 15 s.
 *
 * Where it fails: on Windows, where an occluded or hidden window holds back the
 * attach. On Linux under Xvfb the app's guest attached while the page was
 * hidden in every run (5 of 5 on develop and with the fix), so the driver passes
 * there without the fix; a bare `BrowserWindow` with a `<webview>` on the same
 * engine binary does hold the attach until the window shows. Why the app differs
 * is not known. The result's `attachedBeforeShow` says which case a run was.
 *
 * Output: one line `E14_RESULT <json>`; exit 0 when the tab opened (pass), 1 when
 * it did not (fail), 2 when the run itself broke or was invalid.
 */
/* global require, process, setTimeout, clearTimeout -- CommonJS, run inside Electron's main process */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- `-r` preloads CommonJS only
const { app, webContents } = require('electron')
// eslint-disable-next-line @typescript-eslint/no-require-imports -- `-r` preloads CommonJS only
const http = require('http')

const PROJECT = process.env.ERFANA_E14_PROJECT
const HIDDEN_MS = Number(process.env.ERFANA_E14_HIDDEN_MS || 20000)
const OPEN_MS = 15000

/** `executeJavaScript` with a deadline, as in terminalHiddenFloodDriver.cjs. */
const JS_CAP_MS = 30000
const js = (win, code) => {
  let timer
  const cap = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`executeJavaScript did not settle within ${JS_CAP_MS} ms: ${code.slice(0, 80)}`)), JS_CAP_MS)
  })
  // eslint-disable-next-line no-restricted-syntax -- the bounded wrapper itself; see the comment above
  const call = Promise.resolve().then(() => win.webContents.executeJavaScript(code, true))
  return Promise.race([call, cap]).finally(() => clearTimeout(timer))
}

const t0 = Date.now()
const log = (step) => process.stdout.write(`E14_STEP ${step} +${Date.now() - t0} ms\n`)

class UntilTimeout extends Error {}
async function until(check, timeoutMs, label, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > deadline) throw new UntilTimeout(`timed out waiting for ${label}`)
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** A run that cannot say anything about E14 (exit 2), as opposed to a failed check (exit 1). */
class InvalidRun extends Error {}

/** Every guest's attaches and destruction, from now on. */
const guests = { attaches: {}, destroyed: [], firstAttachAt: null }
function watchGuests() {
  const watch = (wc) => {
    wc.on('did-attach', () => {
      guests.attaches[wc.id] = (guests.attaches[wc.id] || 0) + 1
      if (guests.firstAttachAt === null) guests.firstAttachAt = Date.now()
    })
    wc.once('destroyed', () => guests.destroyed.push(wc.id))
  }
  for (const wc of webContents.getAllWebContents()) if (wc.getType() === 'webview') watch(wc)
  app.on('web-contents-created', (_e, wc) => {
    if (wc.getType() === 'webview') watch(wc)
  })
}
const liveGuests = () => webContents.getAllWebContents().filter((wc) => wc.getType() === 'webview' && !wc.isDestroyed())

/** A page for the tab to load, served from main on a free local port. */
function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<!doctype html><title>E14</title><p>E14</p>')
    })
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/e14.html` }))
  })
}

const TABS = `document.querySelectorAll('#erf-page-host [data-tab-id]')`

async function run(win) {
  if (!PROJECT) throw new InvalidRun('ERFANA_E14_PROJECT is not set')
  await until(() => js(win, `!!document.querySelector('[data-testid="activity-bar"]')`), 30000, 'the app')
  await js(win, `window.api.file.openProjectByPath({ projectPath: ${JSON.stringify(PROJECT)} })`)
  await until(() => js(win, `!!document.querySelector('[data-testid^="project-tree-node-file-"]')`), 30000, 'the project')
  const engine = await js(win, `window.api.browserTab.engine()`)
  if (engine !== 'webview') throw new InvalidRun(`the page host is "${engine}", not "webview" – run on the own engine`)
  log('project open, page host webview')
  watchGuests()
  const { server, url } = await serve()

  win.hide()
  const hidden = await until(() => js(win, `document.visibilityState === 'hidden'`), 5000, 'the page to be hidden').catch((err) => {
    if (err instanceof UntilTimeout) return false
    throw err
  })
  if (!hidden) throw new InvalidRun('the page never reported "hidden" after BrowserWindow.hide() – this run cannot show E14')
  log('window hidden, page hidden')

  const tabsBefore = await js(win, `${TABS}.length`)
  const openedAt = Date.now()
  const opened = await js(win, `window.__erfanaTest.dock({ kind: 'openBrowser' })`)
  if (opened === null) throw new InvalidRun('the dock refused to open a browser panel')
  log('browser tab opened while hidden')
  // The time hidden is what this check is about, so it is a fixed hold, not a wait for a condition.
  let hiddenSamples = 0
  let samples = 0
  const holdUntil = Date.now() + HIDDEN_MS
  while (Date.now() < holdUntil) {
    samples++
    if (await js(win, `document.visibilityState === 'hidden'`)) hiddenSamples++
    await pause(500)
  }
  const whileHidden = { attaches: { ...guests.attaches }, destroyed: [...guests.destroyed], alive: liveGuests().map((wc) => wc.id) }
  log(`held hidden ${HIDDEN_MS} ms: ${JSON.stringify(whileHidden)}`)

  win.show()
  await until(() => js(win, `document.visibilityState === 'visible'`), 5000, 'the page to be visible')
  const shownAt = Date.now()
  log('window shown')

  const result = {
    attachAfterOpenMs: guests.firstAttachAt === null ? null : guests.firstAttachAt - openedAt,
    attachedBeforeShow: guests.firstAttachAt !== null && guests.firstAttachAt < shownAt,
    hiddenMs: HIDDEN_MS, hiddenShare: Math.round((100 * hiddenSamples) / Math.max(1, samples)), whileHidden }
  try {
    const tabId = await until(
      () => js(win, `(() => { const t = ${TABS}; return t.length === ${tabsBefore} + 1 ? t[t.length - 1].getAttribute('data-tab-id') : null })()`),
      OPEN_MS,
      'the tab in the window'
    )
    await until(() => liveGuests().some((wc) => (guests.attaches[wc.id] || 0) > 0), OPEN_MS, 'an attached, live guest')
    await js(win, `window.api.browserTab.navigate({ tabId: ${JSON.stringify(tabId)}, input: ${JSON.stringify(url)}, source: 'address' })`)
    const loaded = await until(
      () => liveGuests().find((wc) => (guests.attaches[wc.id] || 0) > 0 && wc.getURL() === url && !wc.isLoading()),
      OPEN_MS,
      'the page to load in the tab'
    )
    result.pass = true
    result.openedAfterShowMs = Date.now() - shownAt
    result.guestTitle = loaded.getTitle()
  } catch (err) {
    if (!(err instanceof UntilTimeout)) throw err
    result.pass = false
    result.failure = err.message
    result.atEnd = { attaches: { ...guests.attaches }, destroyed: [...guests.destroyed], alive: liveGuests().map((wc) => wc.id) }
  } finally {
    server.close()
  }
  return result
}

// A run that hangs still ends, and says so
setTimeout(() => {
  process.stdout.write('E14_RESULT {"error":"overall timeout"}\n')
  app.exit(2)
}, HIDDEN_MS + 3 * 60000).unref()

let started = false
app.on('browser-window-created', (_event, win) => {
  if (started) return
  started = true
  win.webContents.once('did-finish-load', () => {
    run(win).then(
      (result) => {
        process.stdout.write(`E14_RESULT ${JSON.stringify(result)}\n`)
        setTimeout(() => app.exit(result.pass ? 0 : 1), 500)
      },
      (error) => {
        process.stdout.write(`E14_RESULT ${JSON.stringify({ error: error && error.message, invalid: error instanceof InvalidRun })}\n`)
        setTimeout(() => app.exit(2), 500)
      }
    )
  })
})
