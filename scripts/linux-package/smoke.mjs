// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Drives an installed or unpacked Linux Erfana the way a user would and reports
 * one line per step.
 *
 *   node scripts/linux-package/smoke.mjs --app /opt/Erfana/erfana --out .local/linux-smoke \
 *     [--input xdotool|mutter|none] [--desktop] [--app-arg <arg>]…
 *
 * The production build is driven as shipped: its fuses refuse `--inspect`, so
 * this connects over Chromium's own `--remote-debugging-port` and never adds
 * `--no-sandbox`. The app gets a throw-away HOME and user-data folder, so the
 * caller's own Erfana settings and keys are never read or changed.
 *
 * Steps, always: start (with the Chromium sandbox on), open a project, run a
 * terminal command, import a PDF, export a PDF. With `--desktop` also: window
 * focus, drag and drop in the tree, saving a key in the keyring (and reading
 * it after a restart), and the three screenshot buttons.
 *
 * `--input` says who answers the system's own dialogs (the save dialog, the
 * screenshot screen), which no page script can reach: `xdotool` on X11,
 * `mutter` in the private GNOME session (`gnome-session.sh`), or `none` on a
 * desktop in use, where those steps wait for the person and are reported as
 * HAND when nobody answers.
 *
 * Exit code: 0 when no step failed (HAND is not a failure, and is listed), else 1.
 */
/* global window, document */ // used only inside page.evaluate()
import { Buffer } from 'node:buffer'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, URL } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURE_PDF = fileURLToPath(new URL('../../tests/fixtures/documents/hello-world.pdf', import.meta.url))
const START_MS = 60_000
const STEP_MS = 30_000
/** How long a step waits for a person or the input tool to answer a system dialog. */
const DIALOG_MS = 45_000
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])

const { values: options } = parseArgs({
  options: {
    app: { type: 'string' },
    'app-arg': { type: 'string', multiple: true, default: [] },
    out: { type: 'string', default: '.local/linux-smoke' },
    input: { type: 'string', default: 'none' },
    desktop: { type: 'boolean', default: false }
  }
})
if (!options.app) {
  console.error('--app <path to the erfana binary> is required')
  process.exit(2)
}

const out = resolve(options.out)
mkdirSync(out, { recursive: true })
// Not in the system temp folder: Erfana refuses a project there.
const scratch = mkdtempSync(join(out, 'work-'))
const home = join(scratch, 'home')
const project = join(home, 'project')
const userData = join(scratch, 'user-data')
mkdirSync(join(project, 'notes'), { recursive: true })
writeFileSync(join(project, 'readme.md'), '# Smoke project\n\nHello from Linux.\n')
writeFileSync(join(project, 'move-me.md'), '# Move me\n')
copyFileSync(FIXTURE_PDF, join(home, 'hello-world.pdf'))
// A shell that starts at once and asks nothing.
writeFileSync(join(home, '.bashrc'), "PS1='$ '\n")

const results = []
function report(state, step, detail = '') {
  results.push({ state, step, detail })
  console.log(`${state.padEnd(4)} ${step}${detail ? ` – ${detail}` : ''}`)
}

/** A step no script can finish without a person's hand on this desktop. */
class NeedsHand extends Error {}

async function until(what, check, timeoutMs = STEP_MS) {
  const end = Date.now() + timeoutMs
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await delay(200)
  }
}

/** Press keys in whatever window has the keyboard: only where that is a throw-away screen. */
function press(...keys) {
  const run =
    options.input === 'xdotool'
      ? spawnSync('xdotool', ['key', '--delay', '150', ...keys], { encoding: 'utf8' })
      : spawnSync('python3', [join(HERE, 'mutter-keys.py'), ...keys], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`${options.input} failed: ${(run.stderr || run.error?.message || '').trim()}`)
}

/** Answer the system dialog now opening with `keys`, until `done`; without an input tool, wait for a person. */
async function answerDialog(what, keys, done) {
  if (options.input === 'none') {
    console.log(`     (waiting ${DIALOG_MS / 1000} s for a person: ${what})`)
    return until(what, done, DIALOG_MS).catch(() => {
      throw new NeedsHand(what)
    })
  }
  const end = Date.now() + DIALOG_MS
  while (Date.now() < end) {
    await delay(2_500)
    press(...keys)
    const value = await until(what, done, 5_000).catch(() => null)
    if (value) return value
  }
  throw new Error(`timed out waiting for ${what}`)
}

let child = null
let browser = null

async function start() {
  rmSync(join(userData, 'DevToolsActivePort'), { force: true })
  const env = { ...process.env, HOME: home, SHELL: '/bin/bash' }
  for (const name of ['XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'ELECTRON_RUN_AS_NODE']) delete env[name]
  const log = []
  child = spawn(resolve(options.app), [...options['app-arg'], `--user-data-dir=${userData}`, '--remote-debugging-port=0'], { env, cwd: home, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.on('data', (data) => log.push(data))
  child.stderr.on('data', (data) => log.push(data))
  let gone = null
  child.once('error', (error) => (gone = error.message))
  child.once('exit', (code, signal) => (gone ??= `exit ${code ?? signal}`))
  const port = await until(
    'the app to start',
    () => {
      if (gone) throw new Error(`the app ended: ${gone}\n${Buffer.concat(log).toString('utf8').slice(-2_000)}`)
      const file = join(userData, 'DevToolsActivePort')
      return existsSync(file) && readFileSync(file, 'utf8').split('\n')[0]
    },
    START_MS
  ).finally(() => writeFileSync(join(out, 'app.log'), Buffer.concat(log)))
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const page = await until(
    'the main window',
    async () => {
      for (const candidate of browser.contexts().flatMap((context) => context.pages())) {
        if ((await candidate.getByTestId('activity-bar').count().catch(() => 0)) > 0) return candidate
      }
      return null
    },
    START_MS
  )
  return page
}

async function stop() {
  await browser?.close().catch(() => {})
  browser = null
  if (child === null || child.exitCode !== null) return
  const ended = new Promise((done) => child.once('exit', done))
  child.kill('SIGTERM')
  await Promise.race([ended, delay(8_000)])
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
}

/** Every process below the app: `{ pid, args }`. Chromium joins a child's arguments with spaces. */
function appProcesses() {
  const rows = readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .flatMap((pid) => {
      try {
        const ppid = Number(/^PPid:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1])
        return [{ pid: Number(pid), ppid, args: readFileSync(`/proc/${pid}/cmdline`, 'utf8').split(/[\0 ]/) }]
      } catch {
        return []
      }
    })
  const family = new Set([child.pid])
  for (let grew = true; grew; ) {
    grew = false
    for (const row of rows) if (family.has(row.ppid) && !family.has(row.pid)) grew = Boolean(family.add(row.pid))
  }
  return rows.filter((row) => family.has(row.pid))
}

let page = null
const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) }).catch(() => {})

/** The PNG files the app's screenshot buttons wrote since `before`. */
const pictures = join(tmpdir(), `erfana-${process.getuid()}`)
const captures = () => (existsSync(pictures) ? readdirSync(pictures) : []).filter((name) => name.startsWith('erfana-screenshot-') && name.endsWith('.png'))

async function openTerminal() {
  if ((await page.getByTestId('terminal-instance').count()) === 0) await page.getByTestId('activity-bar-btn-terminal').click()
  await page.getByTestId('terminal-instance').first().waitFor({ state: 'visible', timeout: STEP_MS })
  await page.locator('.xterm-helper-textarea').first().waitFor({ state: 'attached', timeout: STEP_MS })
}

async function capture(button, keys) {
  await openTerminal()
  const before = new Set(captures())
  await page.getByTestId(button).click()
  const name = await answerDialog(`the ${button} picture`, keys, () => captures().find((file) => !before.has(file)))
  const file = join(pictures, name)
  await until('the whole picture', () => statSync(file).size > 1_000)
  if (!readFileSync(file).subarray(0, 4).equals(PNG)) throw new Error('the picture is not a PNG')
  copyFileSync(file, join(out, `${button}.png`))
  rmSync(file, { force: true })
  return `${button}.png, ${statSync(join(out, `${button}.png`)).size} bytes`
}

const STEPS = [
  ['start the app with the sandbox on', async () => {
    page = await start()
    const renderers = appProcesses().filter((row) => row.args.some((arg) => arg === '--type=renderer'))
    if (renderers.length === 0) throw new Error('no renderer process found')
    if (appProcesses().some((row) => row.args.includes('--no-sandbox'))) throw new Error('a process runs with --no-sandbox')
    for (const { pid } of renderers) {
      if (!/^Seccomp:\s+2$/m.test(readFileSync(`/proc/${pid}/status`, 'utf8'))) throw new Error(`renderer ${pid} has no seccomp filter`)
    }
    return `${renderers.length} sandboxed renderer(s), ${await page.title()}`
  }],
  ['open a project', async () => {
    await page.evaluate((projectPath) => window.api.file.openProjectByPath({ projectPath }), project)
    await page.locator('[data-testid^="project-tree-node-file-"]').first().waitFor({ state: 'visible', timeout: STEP_MS })
    await page.getByText('readme.md').first().waitFor({ state: 'visible', timeout: STEP_MS })
    return 'readme.md is in the tree'
  }],
  ['run a terminal command', async () => {
    await openTerminal()
    const marker = join(project, 'from-terminal.txt')
    await delay(1_500) // the shell's first prompt
    await page.locator('.xterm-helper-textarea').first().focus()
    await page.keyboard.type('echo "sum $((40 + 2))" > from-terminal.txt')
    await page.keyboard.press('Enter')
    await until('the command to write its file', () => existsSync(marker) && readFileSync(marker, 'utf8').trim() === 'sum 42')
    return readFileSync(marker, 'utf8').trim()
  }],
  ['import a PDF', async () => {
    const answer = await page.evaluate((filePath) => window.api.import.documentImport({ filePath, options: { ocr: false } }), join(home, 'hello-world.pdf'))
    if (!answer.success) throw new Error(`${answer.errorCode}: ${answer.error}`)
    const text = readFileSync(answer.outputPath, 'utf8')
    if (!/hello/i.test(text)) throw new Error('the imported text is not the text of the PDF')
    return `${answer.outputPath.slice(project.length + 1)}, ${text.length} characters`
  }],
  ['export a PDF', async () => {
    await page.getByText('readme.md').first().click()
    await page.getByTestId('toolbar-btn-export-pdf').click()
    const find = () => [project, home, join(home, 'Documents'), join(home, 'Downloads')]
      .map((folder) => join(folder, 'readme.pdf'))
      .find((file) => existsSync(file) && statSync(file).size > 0)
    const file = await answerDialog('Save in the export dialog', ['Return'], find)
    await until('a whole PDF', () => readFileSync(file).subarray(-32).includes('%%EOF'))
    copyFileSync(file, join(out, 'exported.pdf'))
    return `${statSync(file).size} bytes`
  }]
]

const KEY = 'sk-linux-smoke-0123456789abcdef'
const DESKTOP_STEPS = [
  ['the window takes the keyboard focus', async () => {
    await until('the page to have the focus', () => page.evaluate(() => document.hasFocus()))
    return 'document.hasFocus() is true'
  }],
  ['drag a file into a folder', async () => {
    const from = page.locator('[data-testid^="project-tree-node-file-"]', { hasText: 'move-me.md' }).first()
    const to = page.locator('[data-testid^="project-tree-node-folder-"]', { hasText: 'notes' }).first()
    const [a, b] = [await from.boundingBox(), await to.boundingBox()]
    // In small moves, as a hand does: the tree starts a drag only after the pointer has travelled.
    await page.mouse.move(a.x + 60, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + 60, b.y + b.height / 2, { steps: 15 })
    await delay(300)
    await page.mouse.up()
    const confirm = page.getByTestId('dialog-btn-confirm')
    await until('the file to move', async () => {
      if (await confirm.isVisible().catch(() => false)) await confirm.click()
      return existsSync(join(project, 'notes', 'move-me.md')) && !existsSync(join(project, 'move-me.md'))
    })
    return 'move-me.md is now in notes/'
  }],
  ['save a key in the keyring and read it after a restart', async () => {
    const answer = await page.evaluate((key) => window.api.transcription.setApiKey(key), KEY)
    if (answer && answer.success === false) throw new Error(answer.error ?? 'the key was not saved')
    const files = readdirSync(join(home, '.erfana')).filter((name) => name.endsWith('-api-key.enc'))
    if (files.length !== 1) throw new Error(`expected one key file, found ${files.length}`)
    const bytes = readFileSync(join(home, '.erfana', files[0]))
    if (bytes.includes(KEY)) throw new Error('the key is on disk in plain text')
    if (bytes.subarray(0, 3).toString('latin1') !== 'v11') throw new Error(`the key is not encrypted with the keyring (${bytes.subarray(0, 3).toString('latin1')})`)
    await stop()
    page = await start()
    if (!(await page.evaluate(() => window.api.transcription.hasApiKey()))) throw new Error('the key is gone after a restart')
    await page.evaluate((projectPath) => window.api.file.openProjectByPath({ projectPath }), project)
    await page.locator('[data-testid^="project-tree-node-file-"]').first().waitFor({ state: 'visible', timeout: STEP_MS })
    return `${files[0]} is encrypted with the keyring`
  }],
  ['screenshot: whole screen', () => capture('terminal-btn-capture-screen', ['Return'])],
  ['screenshot: window', () => capture('terminal-btn-capture-window', ['Return'])],
  ['screenshot: area', () => capture('terminal-btn-capture-area', ['Return'])]
]

let fatal = false
for (const [step, run] of options.desktop ? [...STEPS, ...DESKTOP_STEPS] : STEPS) {
  if (fatal) {
    report('FAIL', step, 'not run: the app did not start')
    continue
  }
  try {
    report('PASS', step, await run())
  } catch (error) {
    report(error instanceof NeedsHand ? 'HAND' : 'FAIL', step, error.message.split('\n').slice(0, 12).join('\n     '))
    fatal = page === null
    if (page !== null) await page.keyboard.press('Escape').catch(() => {})
  }
  if (page !== null) await shot(`${String(results.length).padStart(2, '0')}-${step.replace(/[^a-z]+/gi, '-').toLowerCase()}`)
}
await stop()
rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })

const count = (state) => results.filter((result) => result.state === state).length
console.log(`linux-smoke: ${count('PASS')} passed, ${count('FAIL')} failed, ${count('HAND')} need a hand, of ${results.length}`)
writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2))
process.exit(count('FAIL') > 0 ? 1 : 0)
