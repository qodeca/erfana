// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * One short-lived connection to the user's D-Bus session bus: connect, prove
 * who we are, call methods, wait for a signal, close.
 *
 * Only a local Unix socket is used (`unix:path=` or `unix:abstract=`), never a
 * TCP address, so a changed `DBUS_SESSION_BUS_ADDRESS` cannot send the request
 * off this machine.
 *
 * @see https://dbus.freedesktop.org/doc/dbus-specification.html#auth-protocol
 */
import { connect as netConnect, type Socket } from 'node:net'
import { withTimeout } from '../../../utils/withTimeout'
import { decodeMessage, encodeCall, messageSize, MESSAGE_TYPE, type DbusMessage, type MethodCall } from './dbusWire'

const BUS = { destination: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', interface: 'org.freedesktop.DBus' } as const

/** An error reply from the bus or the called service; `code` is the D-Bus error name. */
export class DbusCallError extends Error {
  constructor(readonly code: string) {
    super(`D-Bus error: ${code}`)
    this.name = 'DbusCallError'
  }
}

/** The session bus sockets named by `address`, in order, as `net.connect` paths. */
export function unixSocketPaths(address: string | undefined, runtimeDir: string | undefined): string[] {
  const source = address || (runtimeDir ? `unix:path=${runtimeDir}/bus` : '')
  const paths: string[] = []
  for (const one of source.split(';')) {
    if (!one.startsWith('unix:')) continue
    for (const pair of one.slice('unix:'.length).split(',')) {
      const at = pair.indexOf('=')
      const value = unescapeValue(pair.slice(at + 1))
      if (value === null) continue
      if (pair.slice(0, at) === 'path' && value.startsWith('/')) paths.push(value)
      if (pair.slice(0, at) === 'abstract') paths.push(`\0${value}`)
    }
  }
  return paths
}

function unescapeValue(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

type Waiter = { matches: (message: DbusMessage) => boolean; resolve: (message: DbusMessage) => void; reject: (error: Error) => void }

export class DbusConnection {
  private pending: Buffer = Buffer.alloc(0)
  private serial = 0
  private waiters: Waiter[] = []
  private failure: Error | null = null
  /** This connection's name on the bus (`:1.42`), known after {@link open}. */
  uniqueName = ''

  private constructor(private readonly socket: Socket) {}

  /** Connect to the first socket that answers within `timeoutMs`, and register on the bus. */
  static async open(paths: readonly string[], uid: number, timeoutMs: number): Promise<DbusConnection> {
    let last: Error = new Error('no session bus address')
    for (const path of paths) {
      try {
        const connection = new DbusConnection(await connectTo(path, timeoutMs))
        await connection.start(uid, timeoutMs)
        return connection
      } catch (error) {
        last = error instanceof Error ? error : new Error('connection failed')
      }
    }
    throw last
  }

  private async start(uid: number, timeoutMs: number): Promise<void> {
    try {
      await withTimeout(this.authenticate(uid), timeoutMs, 'Session bus login')
      this.socket.on('data', (chunk: Buffer) => this.receive(chunk))
      const [name] = (await withTimeout(this.call({ ...BUS, member: 'Hello' }), timeoutMs, 'Session bus')).body
      if (typeof name !== 'string') throw new Error('the bus gave no name')
      this.uniqueName = name
    } catch (error) {
      this.close()
      throw error
    }
  }

  /** `EXTERNAL`: the kernel tells the bus which user owns the socket; the uid is sent as hex text. */
  private authenticate(uid: number): Promise<void> {
    return new Promise((resolve, reject) => {
      let text = ''
      const fail = (): void => reject(this.failure ?? new Error('the bus closed the connection'))
      const onData = (chunk: Buffer): void => {
        text += chunk.toString('latin1')
        if (!text.includes('\r\n')) {
          if (text.length > 4096) reject(new Error('the bus sent no login answer'))
          return
        }
        this.socket.off('data', onData)
        this.socket.off('close', fail)
        if (!text.startsWith('OK ')) return reject(new Error('the bus refused the login'))
        this.socket.write('BEGIN\r\n')
        resolve()
      }
      this.socket.on('error', (error) => this.stop(error))
      this.socket.on('close', () => this.stop(new Error('the bus closed the connection')))
      this.socket.on('data', onData)
      this.socket.once('close', fail)
      this.socket.write(`\0AUTH EXTERNAL ${Buffer.from(String(uid)).toString('hex')}\r\n`)
    })
  }

  /** Call a method and wait for its reply. Rejects with {@link DbusCallError} on an error reply. */
  async call(call: Omit<MethodCall, 'serial'>): Promise<DbusMessage> {
    const serial = ++this.serial
    const reply = this.wait((message) => message.replySerial === serial && message.type !== MESSAGE_TYPE.signal)
    this.socket.write(encodeCall({ ...call, serial }))
    const message = await reply
    if (message.type === MESSAGE_TYPE.error) throw new DbusCallError(message.errorName ?? 'unknown')
    return message
  }

  /** Ask the bus for the signals `rule` describes. */
  async subscribe(rule: string): Promise<void> {
    await this.call({ ...BUS, member: 'AddMatch', body: [['s', rule]] })
  }

  /** The next message `matches` accepts. Rejects when the connection ends first. */
  wait(matches: (message: DbusMessage) => boolean): Promise<DbusMessage> {
    if (this.failure !== null) return Promise.reject(this.failure)
    return new Promise((resolve, reject) => this.waiters.push({ matches, resolve, reject }))
  }

  /** End the connection. Everything still waiting is rejected. */
  close(): void {
    this.stop(new Error('the connection was closed'))
    this.socket.destroy()
  }

  private stop(error: Error): void {
    this.failure ??= error
    for (const waiter of this.waiters.splice(0)) waiter.reject(this.failure)
  }

  private receive(chunk: Buffer): void {
    this.pending = this.pending.length === 0 ? chunk : Buffer.concat([this.pending, chunk])
    try {
      for (let size = messageSize(this.pending); size !== null && this.pending.length >= size; size = messageSize(this.pending)) {
        const message = decodeMessage(this.pending.subarray(0, size))
        this.pending = this.pending.subarray(size)
        const at = this.waiters.findIndex((waiter) => waiter.matches(message))
        if (at !== -1) this.waiters.splice(at, 1)[0].resolve(message)
      }
    } catch (error) {
      this.stop(error instanceof Error ? error : new Error('unreadable message'))
      this.socket.destroy()
    }
  }
}

/** A connected socket. One that does not connect in time is destroyed, not left open. */
function connectTo(path: string, timeoutMs: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = netConnect({ path })
    const timer = setTimeout(() => socket.destroy(new Error('the session bus did not answer')), timeoutMs)
    const settle = (): void => {
      clearTimeout(timer)
      socket.off('error', fail)
    }
    const fail = (error: Error): void => {
      settle()
      reject(error)
    }
    socket.once('error', fail)
    socket.once('connect', () => {
      settle()
      resolve(socket)
    })
  })
}
