// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// Talks to the `ui-driver` server of .mcp.json. It starts exactly that entry, so the pinned version is the one that runs.

import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { clearTimeout, setTimeout } from 'node:timers'

/** Longer than the longest wait of one driver call (a batch may take 60 seconds). */
const ANSWER_MS = 90_000

/** `call(tool, args)` gives `{ error, text, data }` and does not throw when the driver refuses. */
export async function openDriver(root) {
  const entry = JSON.parse(readFileSync(join(root, '.mcp.json'), 'utf8')).mcpServers['ui-driver']
  const server = spawn(entry.command, entry.args, { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  const waiting = new Map()
  let said = ''
  let next = 1
  let gone
  const fail = (why) => {
    gone = why
    for (const { reject } of waiting.values()) reject(new Error(why))
    waiting.clear()
  }
  server.stderr.on('data', (d) => (said = (said + d).slice(-600)))
  server.stdin.on('error', () => {}) // The exit below says why.
  server.on('error', (e) => fail(`ui-driver did not start: ${e.message}`))
  server.on('exit', () => fail(`ui-driver stopped. ${said.trim()}`))
  createInterface({ input: server.stdout }).on('line', (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    waiting.get(message.id)?.resolve(message)
    waiting.delete(message.id)
  })
  const ask = (method, params) => new Promise((resolve, reject) => {
    if (gone) return reject(new Error(gone))
    const id = next++
    const timer = setTimeout(() => {
      waiting.delete(id)
      reject(new Error(`ui-driver gave no answer to ${method} in ${ANSWER_MS / 1000} seconds`))
    }, ANSWER_MS)
    const end = (then) => (value) => {
      clearTimeout(timer)
      then(value)
    }
    waiting.set(id, { resolve: end(resolve), reject: end(reject) })
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
  const close = async () => {
    server.removeAllListeners('exit')
    if (!server.pid || server.exitCode !== null || server.signalCode !== null) return
    server.stdin.end()
    await new Promise((done) => {
      const late = setTimeout(() => server.kill(), 2000)
      server.once('exit', () => {
        clearTimeout(late)
        done()
      })
    })
  }
  await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'erfana-manual-test', version: '1' } }).catch(async (e) => {
    await close()
    throw e
  })
  server.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  const session = `manual-${process.pid}`
  return {
    async call(name, args = {}) {
      const answer = await ask('tools/call', { name, arguments: { session, ...args } })
      const text = (answer.result?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n')
      return { error: Boolean(answer.error || answer.result?.isError), text: text || (answer.error?.message ?? ''), data: answer.result?.structuredContent ?? {} }
    },
    close
  }
}
