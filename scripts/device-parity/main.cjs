// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Electron side of `record.mjs` (#499 plan § 6). Plain Electron with no
 * Erfana code: it starts the browser fixture servers (bundled by record.mjs),
 * opens the device probe pages in a sandboxed window, turns on DevTools' OWN
 * device mode for each device at 100% (no fit), reloads, and writes what the
 * page, its frame and worker report and the identity headers of each request
 * kind – each device in its vertical and its horizontal mode. Provenance: Electron and Chromium versions, OS, arch and display
 * scale only – no host name or user. `navigator.platform` is the host's own
 * value and is stored as "$host".
 */
'use strict'
const { app, BrowserWindow, screen, session } = require('electron')
const { X509Certificate } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout, clearTimeout } = require('node:timers')

const servers = require(process.env.DEVICE_PARITY_SERVERS)
const OUT = process.env.DEVICE_PARITY_OUT
const WATCHDOG_MS = 300_000
const WAIT_MS = 20_000
const PARTITION = 'device-parity'
/** DevTools' device list names and modes, the same as `src/shared/browser/deviceProfiles.ts`: each device vertical and horizontal. */
const DEVICES = [
  { id: 'phone', deviceName: 'iPhone 12 Pro', orientation: 'vertical' },
  { id: 'phoneLandscape', deviceName: 'iPhone 12 Pro', orientation: 'horizontal' },
  { id: 'tablet', deviceName: 'iPad Mini', orientation: 'vertical' },
  { id: 'tabletLandscape', deviceName: 'iPad Mini', orientation: 'horizontal' }
]
/** The request kinds of `device/probe.html`, by the path each one asks for (`server/deviceRoutes.ts`). */
const KINDS = servers.DEVICE_PROBE_REQUEST_KINDS

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-device-parity-'))
app.setPath('userData', userData)
app.commandLine.appendSwitch('host-resolver-rules', servers.BROWSER_HOST_RESOLVER_RULES)

const watchdog = setTimeout(() => fail(new Error(`no result after ${WATCHDOG_MS / 1000} s`)), WATCHDOG_MS)

function fail(error) {
  console.error('device parity:', error instanceof Error ? error.stack : error)
  app.exit(1)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
/** One read may take this long; a page mid-navigation can leave executeJavaScript unanswered. */
const READ_MS = 2_000

function bounded(promise, ms, what) {
  let timer
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms} ms`)), ms)
  })
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}

function step(what) {
  if (process.env.DEVICE_PARITY_DEBUG) console.error('device parity:', what)
}

async function waitFor(read, what) {
  const until = Date.now() + WAIT_MS
  for (;;) {
    const value = await bounded(read(), READ_MS, what).catch(() => undefined)
    if (value) return value
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`)
    await sleep(100)
  }
}

/**
 * Accepts a leaf signed by the fixture test CA for the host asked for;
 * everything else gets Chromium's own verdict. The servers send the leaf
 * only, so Chromium reports no issuer – the signature is checked here.
 */
function trustFixtureCaOnly(ses, caPem) {
  const ca = new X509Certificate(caPem)
  ses.setCertificateVerifyProc((request, callback) => {
    let ours = false
    try {
      const leaf = new X509Certificate(request.certificate.data)
      ours = leaf.checkIssued(ca) && leaf.verify(ca.publicKey) && leaf.checkHost(request.hostname) !== undefined
    } catch {
      ours = false
    }
    callback(ours ? 0 : -3)
  })
}

/**
 * Runs in the DevTools front end: DevTools' own device mode for `name` in its `orientation` mode ('vertical' or
 * 'horizontal') at 100% (probe P4: the toggle action is not registered in detached DevTools). A device without
 * that mode fails – never another mode in its place.
 */
function emulateSource(name, orientation) {
  if (orientation !== 'vertical' && orientation !== 'horizontal') throw new Error(`not a DevTools orientation: ${orientation}`)
  return `(async () => {
    const E = await import('./models/emulation/emulation.js')
    const device = E.EmulatedDevices.EmulatedDevicesList.instance().standard().find(d => d.title === ${JSON.stringify(name)})
    if (!device) return { error: 'no such device' }
    const mode = device.modes.find(m => m.orientation === ${JSON.stringify(orientation)})
    if (!mode) return { error: 'no such mode' }
    const model = E.DeviceModeModel.DeviceModeModel.instance()
    model.emulate(E.DeviceModeModel.Type.Device, device, mode, 1)
    const { width, height } = device[mode.orientation]
    return { type: model.type(), device: device.title, orientation: mode.orientation, width, height }
  })()`
}

function hostPlatform(value, platform) {
  if (Array.isArray(value)) return value.map(v => hostPlatform(v, platform))
  if (value === null || typeof value !== 'object') return value
  const out = {}
  for (const [key, inner] of Object.entries(value)) out[key] = key === 'platform' && inner === platform ? '$host' : hostPlatform(inner, platform)
  return out
}

async function loadAndRead(contents, url, ready) {
  step(`load ${url}`)
  await bounded(contents.loadURL(url), WAIT_MS, url)
  return waitFor(() => contents.executeJavaScript(ready), url)
}

async function recordDevice(contents, devTools, origin, device, log) {
  const run = `run=parity-${device.id}`
  const probeUrl = `${origin}/device/probe.html?${run}`
  step(`load ${probeUrl}`)
  await bounded(contents.loadURL(probeUrl), WAIT_MS, probeUrl)
  step(`emulate ${device.deviceName} ${device.orientation}`)
  const answer = await waitFor(() => devTools.executeJavaScript(emulateSource(device.deviceName, device.orientation)), 'DevTools device mode')
  if (answer.error || answer.device !== device.deviceName || answer.orientation !== device.orientation) {
    throw new Error(`DevTools device mode: ${JSON.stringify(answer)}`)
  }
  // `emulate()` answers before the page has the device's screen; a reload sent earlier runs its first script without it.
  await waitFor(() => contents.executeJavaScript(`screen.width === ${Number(answer.width)} && screen.height === ${Number(answer.height)}`), `the ${device.id} screen`)
  const since = Date.now()
  step('reload')
  contents.reload()
  const probe = await waitFor(
    () =>
      contents.executeJavaScript(
        'window.__probe && window.__probe.done && window.__probe.kinds.frame && window.__probe.kinds.worker && window.__probe.kinds.websocket && window.__probe.kinds.image ? JSON.stringify(window.__probe) : null'
      ),
    'the probe page'
  ).then(JSON.parse)
  // Every request since the reload: probe.js carries no query, the rest carry the run.
  const ofRun = log.filter(r => r.at >= since)
  const headers = {}
  for (const [kind, matches] of Object.entries(KINDS)) {
    const request = ofRun.find(r => matches(r.path))
    if (request === undefined) throw new Error(`no ${kind} request for ${device.id}`)
    headers[kind] = request.headers
  }
  const ready = 'window.__probe && window.__probe.done ? JSON.stringify(window.__probe.load) : null'
  const noViewport = JSON.parse(await loadAndRead(contents, `${origin}/device/no-viewport.html?${run}`, ready))
  const safeArea = JSON.parse(await loadAndRead(contents, `${origin}/device/safe-area.html?${run}`, ready))
  return {
    deviceName: device.deviceName,
    probe: { first: probe.first, load: probe.load },
    frame: { first: probe.kinds.frame.first, load: probe.kinds.frame.load },
    worker: { userAgent: probe.kinds.worker.userAgent, userAgentData: probe.kinds.worker.userAgentData },
    noViewport: { clientWidth: noViewport.clientWidth, innerWidth: noViewport.innerWidth, visualViewportScale: noViewport.visualViewportScale },
    safeArea: safeArea.safeArea,
    headers
  }
}

app.whenReady().then(async () => {
  const fixtures = await servers.startBrowserFixtureServers()
  try {
    const ses = session.fromPartition(PARTITION)
    trustFixtureCaOnly(ses, fixtures.tls.caPem)
    const win = new BrowserWindow({
      width: 1100,
      height: 1100,
      show: true,
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    const contents = win.webContents
    step('first load')
    await bounded(contents.loadURL(fixtures.sites.static.url('/device/probe.html', { secure: true })), WAIT_MS, 'the first load')
    const hostPlatformValue = await bounded(contents.executeJavaScript('navigator.platform'), READ_MS, 'navigator.platform')
    const opened = new Promise(resolve => contents.once('devtools-opened', resolve))
    step('open DevTools')
    contents.openDevTools({ mode: 'detach' })
    await bounded(opened, WAIT_MS, 'DevTools opening')
    const devTools = contents.devToolsWebContents
    if (!devTools) throw new Error('DevTools did not open')
    const origin = fixtures.sites.static.https
    const devices = {}
    for (const device of DEVICES) devices[device.id] = await recordDevice(contents, devTools, origin, device, fixtures.requests)
    const golden = {
      provenance: {
        source: "Chrome DevTools' own device mode in plain Electron, no Erfana code (scripts/device-parity)",
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        os: process.platform,
        arch: process.arch,
        displayScale: screen.getPrimaryDisplay().scaleFactor
      },
      devices: hostPlatform(devices, hostPlatformValue)
    }
    fs.writeFileSync(OUT, JSON.stringify(golden, null, 2) + '\n')
    clearTimeout(watchdog)
    await bounded(fixtures.close(), READ_MS, 'closing the servers')
    fs.rmSync(userData, { recursive: true, force: true })
    app.exit(0)
  } catch (error) {
    console.error('device parity:', error instanceof Error ? error.stack : error)
    await bounded(fixtures.close(), READ_MS, 'closing the servers').catch(() => undefined)
    fail(error)
  }
}, fail)
