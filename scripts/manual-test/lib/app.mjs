// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// Starts and stops the Erfana under test, beside any other Erfana on the computer. It has its own home
// and its own data folder in the round, so the settings, keys and projects of the tester stay untouched.

import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, posix, win32 } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { programPath } from './build.mjs'
import { isAlive } from './serve.mjs'

/**
 * What the app and its terminal need to run. Nothing else is passed on, so no key of the tester's
 * environment reaches the app. The same idea as `e2e/fixtures/isolation.ts`.
 */
const PASSED_ON = new Set([
  'PATH', 'SHELL', 'USER', 'LOGNAME', 'LANG', 'LANGUAGE', 'TERM', 'COLORTERM', 'TZ', 'TMPDIR',
  'DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XDG_SESSION_TYPE', 'XDG_CURRENT_DESKTOP', 'DBUS_SESSION_BUS_ADDRESS',
  'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME', 'OS',
  'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432',
  'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES(X86)', 'COMMONPROGRAMW6432'
])

/** Git Bash on Windows, because the cases use `cat` and `tee`; the tester's own shell elsewhere. */
function testShell(platform, git) {
  if (platform !== 'win32' || !git) return undefined
  for (let dir = win32.dirname(git); dir !== win32.dirname(dir); dir = win32.dirname(dir)) {
    const bash = win32.join(dir, 'bin', 'bash.exe')
    if (existsSync(bash)) return bash
  }
  return undefined
}

/** The environment of the Erfana under test, with the folders of the user moved into `home`. macOS keeps Downloads and the keychain where they are. */
export function appEnv(source, home, platform = process.platform, extra = {}) {
  const env = {}
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && (PASSED_ON.has(name.toUpperCase()) || name.startsWith('LC_'))) env[name] = value
  }
  const { join: j } = platform === 'win32' ? win32 : posix
  return {
    ...env,
    HOME: home,
    ...(platform === 'win32'
      ? { USERPROFILE: home, APPDATA: j(home, 'AppData', 'Roaming'), LOCALAPPDATA: j(home, 'AppData', 'Local') }
      : { XDG_CONFIG_HOME: j(home, '.config'), XDG_CACHE_HOME: j(home, '.cache'), XDG_DATA_HOME: j(home, '.local', 'share'), XDG_STATE_HOME: j(home, '.local', 'state') }),
    ...extra
  }
}

/**
 * The prompt is only `$`: pictures can become public, and the usual one shows the name of the person and the
 * computer. Startup files that exist also stop zsh from asking questions. The Git settings keep
 * the real name out, and the empty helper the saved logins of the person.
 */
const BASH = "PS1='$ '\nPROMPT_COMMAND=\n"
const HOME_FILES = {
  '.zshrc': "unsetopt PROMPT_SP\nPROMPT='$ '\n", '.zshenv': '', '.zprofile': '', '.bashrc': BASH, '.bash_profile': BASH,
  '.gitconfig': '[user]\n\tname = Erfana manual test\n\temail = manual@erfana.test\n[credential]\n\thelper =\n',
  'erfana-manual-test.md': 'A file in the home folder, for the manual tests.\n'
}

function makeHome(home, env) {
  const folders = ['APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME']
  // Without these three, the file dialog of Windows opens a box: "Location is not available".
  for (const dir of [...['Desktop', 'Documents', 'Downloads'].map((n) => join(home, n)), ...folders.map((n) => env[n]).filter((d) => d?.startsWith(home))]) mkdirSync(dir, { recursive: true })
  for (const [name, text] of Object.entries(HOME_FILES)) if (!existsSync(join(home, name))) writeFileSync(join(home, name), text)
}

const pidFile = (round) => join(round, 'app.json')
const dataFolder = (round) => join(round, 'userdata')

/** What `start` wrote down, or null. */
export function started(round) {
  return existsSync(pidFile(round)) ? JSON.parse(readFileSync(pidFile(round), 'utf8')) : null
}

/** The command line of a process, or '' when it is gone. */
function commandLine(pid) {
  const r = process.platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}').CommandLine`], { encoding: 'utf8', windowsHide: true })
    : spawnSync('ps', ['-ww', '-o', 'command=', '-p', String(Number(pid))], { encoding: 'utf8' })
  return (r.stdout ?? '').trim()
}

/** A process that this user may not signal belongs to somebody else, so it is not the Erfana that they started. */
function mayBeOurs(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A process number is used again after its program ended. It is ours only while its command names our data folder. */
export function runs(round, read = commandLine, lives = mayBeOurs) {
  const app = started(round)
  if (!app) return null
  const command = read(app.pid)
  // Silence is no proof that it ended: a second Erfana would start beside it.
  if (!command && lives(app.pid)) throw new Error(`cannot read what process ${app.pid} is, so it is not clear if the Erfana of this round runs. Try again, or close Erfana and delete ${pidFile(round)}`)
  return command.includes(dataFolder(round)) ? app.pid : null
}

const filesOf = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort()

/**
 * What the build in `out/` is made of. Throws for a build that is older than the code: its results would be told
 * about code that never ran. The version in the title cannot show this, because it stays the same between releases.
 */
export function buildMark(root) {
  const out = join(root, 'out')
  // All three parts: a build that stopped in the middle leaves an old part beside a new one.
  const parts = ['main/index.js', 'preload/index.js', 'renderer/index.html'].map((f) => join(out, f))
  const missing = parts.find((f) => !existsSync(f))
  if (missing) throw new Error(`there is no build in out/, or not all of it: ${missing} is missing. Run: npm run build`)
  const built = Math.min(...parts.map((f) => statSync(f).mtimeMs))
  const newer = filesOf(join(root, 'src')).find((f) => !/\.test\.tsx?$|\.md$/.test(f) && statSync(f).mtimeMs > built)
  if (newer) throw new Error(`the build in out/ is older than ${newer}. Run: npm run build`)
  const hash = createHash('sha256')
  for (const f of filesOf(out)) hash.update(f.slice(out.length).replaceAll('\\', '/')).update(readFileSync(f))
  return hash.digest('hex').slice(0, 16)
}

/** An update can put another program at the same place. */
export function programMark(installed) {
  const { file } = program(null, installed)
  return `${file} ${statSync(file).size} ${statSync(file).mtimeMs}`
}

/** The program to start: the build in `out/`, or an installed app given by its path. */
function program(root, installed) {
  if (!installed) {
    return { file: createRequire(join(root, 'package.json'))('electron'), args: [root] }
  }
  const file = installed.endsWith('.app') ? join(installed, 'Contents', 'MacOS', 'Erfana') : installed
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`there is no program ${file}`)
  return { file, args: [] }
}

export function start(root, round, { installed, crash } = {}) {
  const running = runs(round)
  if (running) throw new Error(`the Erfana of this round already runs, process ${running}. Stop it first: npm run manual -- app stop`)
  const { file, args } = program(root, installed)
  const home = join(round, 'home')
  const shell = testShell(process.platform, programPath('git'))
  const env = appEnv(process.env, home, process.platform, { ...(shell && { SHELL: shell }), ...(crash && { ERFANA_E2E_FORCE_CRASH: '1' }) })
  makeHome(home, env)
  const out = openSync(join(round, 'app.log'), 'a')
  const child = spawn(file, [...args, `--user-data-dir=${dataFolder(round)}`], { cwd: root, env, detached: true, stdio: ['ignore', out, out] })
  child.on('error', () => {}) // No process number: reported below.
  if (!child.pid) throw new Error(`${file} did not start`)
  child.unref()
  writeFileSync(pidFile(round), JSON.stringify({ pid: child.pid, build: installed ?? 'out/', at: new Date().toISOString() }))
  return { pid: child.pid, home }
}

/** Asks the app to close, as the system does. `force` ends it: what is not saved is lost. */
export async function stop(round, { force = false } = {}, tries = 50) {
  const pid = runs(round)
  if (!pid) {
    rmSync(pidFile(round), { force: true })
    return 'ok       the Erfana of this round does not run'
  }
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), ...(force ? ['/T', '/F'] : [])], { windowsHide: true })
  else process.kill(pid, force ? 'SIGKILL' : 'SIGTERM')
  for (let i = 0; i < tries; i++) {
    await sleep(200)
    if (!isAlive(pid)) {
      rmSync(pidFile(round), { force: true })
      return `ok       the Erfana of this round is closed (process ${pid})`
    }
  }
  throw new Error(`Erfana, process ${pid}, still runs. Look at its window: it can ask about unsaved text or a busy terminal. Answer it, or end it with: npm run manual -- app stop --force`)
}

/** What makes results on this computer doubtful, one line for each. */
export function screenNotes(env = process.env, platform = process.platform) {
  const notes = []
  if (platform === 'win32' && /^rdp/i.test(env.SESSIONNAME ?? '')) notes.push('NOTE     this is a Remote Desktop session: the pointer does not rest, and nothing can be dragged in from Explorer')
  if (env.SSH_CONNECTION) notes.push('NOTE     this shell came over SSH: the driver needs a shell of the person who is signed in at the screen')
  if (platform === 'linux') {
    const type = env.XDG_SESSION_TYPE || 'unknown'
    notes.push(`NOTE     the Linux session is ${type}${type === 'wayland' ? ': the driver cannot place windows, and some input can be refused' : ''}`)
  }
  return notes
}
