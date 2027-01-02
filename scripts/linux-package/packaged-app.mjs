// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026-2027 Qodeca sp. z o.o.
/**
 * Starts and stops a packaged Linux Erfana for the package tests (`smoke.mjs`, `update.mjs`, `starts.mjs`).
 *
 * The app runs as shipped: its fuses refuse `--inspect`, so the page is reached over Chromium's own
 * `--remote-debugging-port`, and `--no-sandbox` is never added.
 */
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'

const START_MS = 60_000
/** How long one step of a test may take. */
export const STEP_MS = 30_000

/** Ask `check` again and again until it answers something true; fail after `timeoutMs`. */
export async function until(what, check, timeoutMs = STEP_MS) {
  const end = Date.now() + timeoutMs
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await delay(200)
  }
}

/** One installed or unpacked Erfana with a HOME of its own. Without `userData` the app chooses that folder itself. */
export class PackagedApp {
  #child = null
  #browser = null
  #options
  #output = []

  /** @param {{ binary: string, args?: string[], home: string, userData?: string, log: string }} options */
  constructor(options) {
    this.#options = options
  }

  /** Start the process only, as the menu entry does. `ended()` says how it ended, or null while it runs. */
  launch(...extraArgs) {
    const { binary, args = [], home, userData } = this.#options
    const env = { ...process.env, HOME: home, SHELL: '/bin/bash' }
    for (const name of ['XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'ELECTRON_RUN_AS_NODE']) delete env[name]
    this.#output = []
    const output = this.#output
    this.#child = spawn(resolve(binary), [...args, ...(userData ? [`--user-data-dir=${userData}`] : []), ...extraArgs], { env, cwd: home, stdio: ['ignore', 'pipe', 'pipe'] })
    this.#child.stdout.on('data', (data) => output.push(data))
    this.#child.stderr.on('data', (data) => output.push(data))
    let gone = null
    this.#child.once('error', (error) => (gone = error.message))
    this.#child.once('exit', (code, signal) => (gone ??= `exit ${code ?? signal}`))
    return { ended: () => gone }
  }

  /** Write what the app printed since its last start to the log file, and return it. */
  saveLog() {
    const text = Buffer.concat(this.#output)
    writeFileSync(this.#options.log, text)
    return text.toString('utf8')
  }

  /** The file in which Chromium names its debugging port, once it is there. */
  #portFile() {
    const { home, userData } = this.#options
    const config = join(home, '.config')
    const folders = userData ? [userData] : existsSync(config) ? readdirSync(config).map((name) => join(config, name)) : []
    return folders.map((folder) => join(folder, 'DevToolsActivePort')).find((file) => existsSync(file)) ?? null
  }

  /** Start the app and return its main page. */
  async start() {
    rmSync(this.#portFile() ?? join(this.#options.home, 'DevToolsActivePort'), { force: true })
    const { ended } = this.launch('--remote-debugging-port=0')
    const port = await until(
      'the app to start',
      () => {
        if (ended()) throw new Error(`the app ended: ${ended()}\n${this.saveLog().slice(-2_000)}`)
        const file = this.#portFile()
        return file !== null && readFileSync(file, 'utf8').split('\n')[0]
      },
      START_MS
    ).finally(() => this.saveLog())
    this.#browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    return until(
      'the main window',
      async () => {
        for (const candidate of this.#browser.contexts().flatMap((context) => context.pages())) {
          if ((await candidate.getByTestId('activity-bar').count().catch(() => 0)) > 0) return candidate
        }
        return null
      },
      START_MS
    )
  }

  async stop() {
    await this.#browser?.close().catch(() => {})
    this.#browser = null
    const child = this.#child
    if (child === null || child.exitCode !== null || child.signalCode !== null) return
    const ended = new Promise((done) => child.once('exit', done))
    child.kill('SIGTERM')
    await Promise.race([ended, delay(8_000)])
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await ended
    }
  }

  /** Every process of the app: `{ pid, args }`. Chromium joins a child's arguments with spaces. */
  processes() {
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
    const family = new Set([this.#child.pid])
    for (let grew = true; grew; ) {
      grew = false
      for (const row of rows) if (family.has(row.ppid) && !family.has(row.pid)) grew = Boolean(family.add(row.pid))
    }
    return rows.filter((row) => family.has(row.pid))
  }
}
