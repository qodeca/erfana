// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The portal request against a fake session bus on a real Unix socket. The
 * bus answers with GLib-written messages (`glibMessages.fixture.ts`).
 */
import { createServer, type Server, type Socket } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decodeMessage, messageSize, type DbusMessage } from './dbusWire'
import { DbusCallError, unixSocketPaths } from './dbusConnection'
import { requestPortalScreenshot } from './portalScreenshot'
import { GLIB } from './glibMessages.fixture'

type Script = Partial<Record<string, Buffer[]>>

class FakeBus {
  readonly calls: DbusMessage[] = []
  login = ''
  private readonly server: Server
  private readonly sockets = new Set<Socket>()

  constructor(
    readonly path: string,
    private readonly script: Script,
    private readonly loginAnswer = 'OK 0123456789abcdef\r\n'
  ) {
    this.server = createServer((socket) => this.serve(socket))
  }

  start(): Promise<void> {
    return new Promise((resolve) => this.server.listen(this.path, resolve))
  }

  stop(): Promise<void> {
    for (const socket of this.sockets) socket.destroy()
    return new Promise((resolve) => this.server.close(() => resolve()))
  }

  get openSockets(): number {
    return this.sockets.size
  }

  private serve(socket: Socket): void {
    this.sockets.add(socket)
    socket.on('close', () => this.sockets.delete(socket))
    socket.on('error', () => {})
    let begun = false
    let pending: Buffer = Buffer.alloc(0)
    socket.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk])
      if (!begun) {
        const text = pending.toString('latin1')
        if (this.login === '' && text.includes('\r\n')) {
          this.login = text.slice(0, text.indexOf('\r\n'))
          socket.write(this.loginAnswer)
        }
        const at = text.indexOf('BEGIN\r\n')
        if (at === -1) return
        begun = true
        pending = pending.subarray(at + 'BEGIN\r\n'.length)
      }
      for (let size = messageSize(pending); size !== null && pending.length >= size; size = messageSize(pending)) {
        const call = decodeMessage(pending.subarray(0, size))
        pending = pending.subarray(size)
        this.calls.push(call)
        const answer = Buffer.concat(this.script[call.member ?? ''] ?? [])
        // In two parts, so a message split between reads is always covered.
        socket.write(answer.subarray(0, 20))
        setImmediate(() => socket.write(answer.subarray(20)))
      }
    })
  }
}

const LOGIN: Script = { Hello: [GLIB.hello], AddMatch: [GLIB.addMatch] }

describe.skipIf(process.platform === 'win32')('requestPortalScreenshot', () => {
  let folder: string
  let bus: FakeBus | null = null

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'erf-bus-'))
  })
  afterEach(async () => {
    await bus?.stop()
    bus = null
    rmSync(folder, { recursive: true, force: true })
  })

  async function ask(script: Script, options: { interactive?: boolean; timeoutMs?: number; loginAnswer?: string } = {}) {
    bus = new FakeBus(join(folder, 'bus'), { ...LOGIN, ...script }, options.loginAnswer)
    await bus.start()
    return requestPortalScreenshot({
      interactive: options.interactive ?? false,
      timeoutMs: options.timeoutMs ?? 5_000,
      env: { DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus.path}` },
      uid: 1000,
      token: 'TOKEN00000000000'
    })
  }

  // Regression: a wrong call shape – GNOME would ignore the token and the answer would never be matched.
  it('logs in as this user, subscribes before it asks, and returns the picture', async () => {
    const answer = await ask({ Screenshot: [GLIB.handle, GLIB.ok] }, { interactive: true })

    expect(answer).toEqual({ status: 'taken', filePath: '/home/me/Pictures/Screenshot one.png' })
    expect(bus!.login).toBe('\0AUTH EXTERNAL 31303030') // "1000"
    expect(bus!.calls.map((call) => call.member)).toEqual(['Hello', 'AddMatch', 'Screenshot'])
    expect(bus!.calls[1].body[0]).toContain("path='/org/freedesktop/portal/desktop/request/1_42/TOKEN00000000000'")
    const [parent, options] = bus!.calls[2].body
    expect(parent).toBe('')
    expect({ ...(options as object) }).toEqual({ handle_token: 'TOKEN00000000000', interactive: true })
  })

  // Regression: the answer is lost when it is read only after the method reply.
  it('accepts an answer that arrives before the reply to the call', async () => {
    expect(await ask({ Screenshot: [GLIB.ok, GLIB.handle] })).toMatchObject({ status: 'taken' })
  })

  it('reports a refusal or a closed dialog as declined', async () => {
    const no = Buffer.from(GLIB.ended)
    no.writeUInt32LE(1, no.length - 8) // the body is the code and an empty map
    expect(await ask({ Screenshot: [GLIB.handle, no] })).toEqual({ status: 'declined' })
  })

  // Regression: a desktop that fails (code 2) looked like a user who cancelled, and nothing was shown.
  it('tells a desktop that failed from a user who said no', async () => {
    expect(await ask({ Screenshot: [GLIB.handle, GLIB.ended] })).toEqual({ status: 'failed' })
  })

  // Regression: any program on the bus could answer first and name a file of its choice.
  it('ignores an answer from another program, before and after the reply to the call', async () => {
    const forged = Buffer.from(GLIB.ended)
    const at = forged.indexOf(':1.7')
    expect(at).toBeGreaterThan(0)
    forged.write(':1.9', at)
    expect(await ask({ Screenshot: [forged, GLIB.handle, forged, GLIB.ok] })).toMatchObject({ status: 'taken' })
  })

  it('says the desktop is missing, not that the user was slow, when the bus does not subscribe', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const asked = expect(ask({ AddMatch: [] })).rejects.toThrow(/subscription/i)
      await vi.waitFor(() => expect(bus?.calls.map((call) => call.member)).toContain('AddMatch'))
      await vi.advanceTimersByTimeAsync(5_001)
      await asked
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops waiting at the time limit and closes the connection', async () => {
    expect(await ask({ Screenshot: [GLIB.handle] }, { timeoutMs: 150 })).toEqual({ status: 'timeout' })
    await expect.poll(() => bus!.openSockets).toBe(0)
  })

  it('rejects with the bus error when the desktop has no screenshot portal', async () => {
    await expect(ask({ Screenshot: [GLIB.error] })).rejects.toEqual(
      new DbusCallError('org.freedesktop.DBus.Error.ServiceUnknown')
    )
  })

  it('rejects when the bus refuses the login', async () => {
    await expect(ask({}, { loginAnswer: 'REJECTED EXTERNAL\r\n' })).rejects.toThrow(/refused/)
  })

  it('rejects when there is no bus to reach', async () => {
    await expect(
      requestPortalScreenshot({ interactive: false, timeoutMs: 500, env: {}, uid: 1000 })
    ).rejects.toThrow(/no session bus/)
  })
})

describe('unixSocketPaths', () => {
  it('reads path and abstract addresses, in order, and decodes them', () => {
    expect(unixSocketPaths('unix:path=/run/user/1000/bus,guid=1;unix:abstract=/tmp/dbus%2dX', undefined)).toEqual([
      '/run/user/1000/bus',
      '\0/tmp/dbus-X'
    ])
  })

  it('falls back to the bus in the runtime folder', () => {
    expect(unixSocketPaths(undefined, '/run/user/1000')).toEqual(['/run/user/1000/bus'])
  })

  // Regression: following a TCP address would send the request off this machine.
  it('never returns a network address or a relative path', () => {
    expect(unixSocketPaths('tcp:host=example.com,port=1;unix:path=bus;unix:tmpdir=/tmp', undefined)).toEqual([])
  })
})
