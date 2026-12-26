// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * One screenshot through the Linux desktop's own portal
 * (`org.freedesktop.portal.Screenshot`), the only way a Wayland desktop lets a
 * program take a picture.
 *
 * `interactive: true` opens the desktop's screenshot screen, where the user
 * picks an area, a window or a screen. `interactive: false` takes all screens
 * at once; the desktop asks the user for permission the first time.
 *
 * The answer is a signal on a request object whose path follows from this
 * connection's name and a token, so the subscription is made before the call:
 * an answer can arrive ahead of the call's own reply.
 *
 * @see https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.Screenshot.html
 */
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { TimeoutError, withTimeout } from '../../../utils/withTimeout'
import { DbusConnection, unixSocketPaths } from './dbusConnection'
import { MESSAGE_TYPE, type DbusMessage } from './dbusWire'

const PORTAL = { destination: 'org.freedesktop.portal.Desktop', path: '/org/freedesktop/portal/desktop' } as const
const REQUEST_INTERFACE = 'org.freedesktop.portal.Request'
/** Connecting and subscribing are answered by the bus itself, at once. */
const BUS_TIMEOUT_MS = 5_000

export type PortalAnswer =
  | { status: 'taken'; filePath: string }
  /** The user closed the dialog, or refused the permission. */
  | { status: 'declined' }
  /** The desktop ended the request itself: it failed, or (plain mode) the user refused the permission. */
  | { status: 'failed' }
  | { status: 'timeout' }

export interface PortalScreenshotRequest {
  interactive: boolean
  /** How long the user may take to answer. */
  timeoutMs: number
  env?: Readonly<Record<string, string | undefined>>
  uid?: number
  token?: string
}

/**
 * Ask for one screenshot. Rejects when there is no session bus or no portal;
 * every answer the user can give resolves.
 */
export async function requestPortalScreenshot({
  interactive,
  timeoutMs,
  env = process.env,
  uid = process.getuid?.() ?? 0,
  token = `erfana${randomBytes(8).toString('hex')}`
}: PortalScreenshotRequest): Promise<PortalAnswer> {
  const paths = unixSocketPaths(env.DBUS_SESSION_BUS_ADDRESS, env.XDG_RUNTIME_DIR)
  const bus = await DbusConnection.open(paths, uid, BUS_TIMEOUT_MS)
  try {
    const requestPath = `${PORTAL.path}/request/${bus.uniqueName.slice(1).replaceAll('.', '_')}/${token}`
    await withTimeout(
      bus.subscribe(`type='signal',interface='${REQUEST_INTERFACE}',member='Response',path='${requestPath}'`),
      BUS_TIMEOUT_MS,
      'Portal subscription'
    )
    const answer = await withTimeout(ask(bus, requestPath, token, interactive), timeoutMs, 'Portal screenshot').catch(
      (error: unknown) => {
        if (error instanceof TimeoutError) return null
        throw error
      }
    )
    return answer === null ? { status: 'timeout' } : readAnswer(answer)
  } finally {
    bus.close()
  }
}

/**
 * Make the call and wait for its answer. Any program on the bus can send a
 * signal, so only the one from the program that replied to the call counts –
 * the bus itself fills in the sender. The answer may arrive ahead of that reply.
 */
async function ask(bus: DbusConnection, requestPath: string, token: string, interactive: boolean): Promise<DbusMessage> {
  const portal: { name?: string } = {}
  const early: DbusMessage[] = []
  const answer = bus.wait((message) => {
    if (message.type !== MESSAGE_TYPE.signal || message.path !== requestPath || message.member !== 'Response') return false
    if (portal.name === undefined) early.push(message)
    return portal.name !== undefined && message.sender === portal.name
  })
  answer.catch(() => {}) // Not awaited when the answer came early or the call failed.
  const reply = await bus.call({
    ...PORTAL,
    interface: 'org.freedesktop.portal.Screenshot',
    member: 'Screenshot',
    body: [
      ['s', ''],
      ['a{sv}', { handle_token: token, interactive }]
    ]
  })
  if (reply.sender === undefined) throw new Error('the portal gave no name')
  portal.name = reply.sender
  return early.find((message) => message.sender === portal.name) ?? answer
}

/** The signal's body is `(u, a{sv})`: 0 is success, with the picture's `uri`; 1 is the user's "no"; 2 is any other end. */
function readAnswer(message: DbusMessage): PortalAnswer {
  const [code, results] = message.body
  if (code === 1) return { status: 'declined' }
  if (code !== 0) return { status: 'failed' }
  const uri = (results as Record<string, unknown> | undefined)?.uri
  if (typeof uri !== 'string' || !uri.startsWith('file:///')) throw new Error('the portal named no local file')
  return { status: 'taken', filePath: fileURLToPath(uri) }
}
