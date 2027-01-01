// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Starts and stops the test servers in the background. A server is stopped only when it says, at
// /__whoami, that it is ours: never by the port or the program name alone.

import { spawn, spawnSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request as http } from 'node:http'
import { request as https } from 'node:https'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { SERVERS, makeServer } from './servers.mjs'
import { programPath } from './build.mjs'

const SELF = fileURLToPath(import.meta.url)

/** Who answers on the port: our server, `{ name: null }` for a stranger, or null for nobody. */
export function whoIs(name) {
  const { port } = SERVERS[name]
  const secure = name === 'cert'
  return new Promise((done) => {
    // The certificate is made for this test and only this computer answers.
    const req = (secure ? https : http)({ host: '127.0.0.1', port, path: '/__whoami', timeout: 2000, ...(secure && { rejectUnauthorized: false }) }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d))
      res.on('end', () => {
        try {
          const who = JSON.parse(text)
          done(who.name ? who : { name: null })
        } catch {
          done({ name: null })
        }
      })
    })
    req.on('timeout', () => req.destroy())
    req.on('error', (e) => done(e.code === 'ECONNREFUSED' ? null : { name: null }))
    req.end()
  })
}

/** The certificate is good for 30 days. A new one comes earlier, so that it does not end during a round. */
const CERTIFICATE_DAYS = 30
const RENEW_AFTER_DAYS = 25
const DAY = 24 * 60 * 60 * 1000

function isFresh(certificate, now) {
  try {
    return now - Date.parse(new X509Certificate(readFileSync(certificate)).validFrom) <= RENEW_AFTER_DAYS * DAY
  } catch {
    return false // Missing or damaged.
  }
}

export function makeCertificate(base, now = Date.now()) {
  const dir = join(base, '.certs')
  if (isFresh(join(dir, 'cert.pem'), now)) return
  mkdirSync(dir, { recursive: true })
  const openssl = programPath('openssl')
  if (!openssl) throw new Error('needs openssl')
  const r = spawnSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', String(CERTIFICATE_DAYS), '-subj', '/CN=127.0.0.1', '-keyout', 'key.pem', '-out', 'cert.pem'], { cwd: dir, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`openssl: ${r.stderr.trim().split('\n').pop()}`)
}

const pidFile = (base, name) => join(base, '.logs', `${name}.pid`)

/** The process this tool started for the server, or null. The answer on the port is no proof: any program can give it. */
export function startedPid(base, name) {
  const file = pidFile(base, name)
  const pid = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0
  return Number.isInteger(pid) && pid > 1 ? pid : null
}

export async function start(base, name) {
  const { port } = SERVERS[name]
  const now = await whoIs(name)
  if (now?.name === name && now.base === base) return `ok       ${name} already runs on port ${port}`
  if (now) throw new Error(`port ${port} is in use by another program. Close that program; do not stop it by its name.`)
  if (name === 'cert') makeCertificate(base)
  mkdirSync(join(base, '.logs'), { recursive: true })
  const log = join(base, '.logs', `${name}.log`)
  const out = openSync(log, 'a')
  const child = spawn(process.execPath, [SELF, name, base], { detached: true, stdio: ['ignore', out, out], windowsHide: true })
  child.unref()
  writeFileSync(pidFile(base, name), String(child.pid))
  for (let i = 0; i < 50; i++) {
    await sleep(100)
    if ((await whoIs(name))?.name === name) return `ok       ${name} runs on http${name === 'cert' ? 's' : ''}://127.0.0.1:${port}/ – requests are in ${log}`
  }
  throw new Error(`${name} did not start. Read ${log}`)
}

/** Whether the process is there. Signal 0 only asks. */
export function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code !== 'ESRCH'
  }
}

/** Waits until the process is gone: before that, Windows does not let its files be deleted. */
export async function waitUntilGone(pid, name, tries = 50) {
  for (let i = 0; i < tries; i++) {
    if (!isAlive(pid)) return
    await sleep(100)
  }
  throw new Error(`${name} does not stop. Try again.`)
}

/** Stops every server of this base, and throws when one of them still runs. The delete of the base comes after this. */
export async function stopAll(base, deps = { stop, whoIs }) {
  const out = []
  for (const name of Object.keys(SERVERS)) {
    out.push(await deps.stop(base, name))
    if ((await deps.whoIs(name))?.base === base) {
      throw new Error(`the server ${name} on port ${SERVERS[name].port} still uses ${base}, and this tool did not start it. Stop it, then try again. Nothing was deleted.`)
    }
  }
  return out
}

export async function stop(base, name) {
  const who = await whoIs(name)
  if (!who) return `ok       ${name} is not running`
  if (who.name !== name || who.base !== base) return `LEFT     port ${SERVERS[name].port} belongs to another program; not stopped`
  if (who.pid !== startedPid(base, name)) return `LEFT     port ${SERVERS[name].port} answers with a process that this tool did not start; not stopped`
  process.kill(who.pid)
  await waitUntilGone(who.pid, name)
  rmSync(pidFile(base, name), { force: true })
  return `ok       ${name} stopped`
}

if (process.argv[1] === SELF) {
  const [, , name, base] = process.argv
  makeServer(name, base).listen(SERVERS[name].port, '127.0.0.1')
}
