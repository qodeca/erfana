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
    const answer = bus.wait(
      (message) => message.type === MESSAGE_TYPE.signal && message.path === requestPath && message.member === 'Response'
    )
    const asked = bus.call({
      ...PORTAL,
      interface: 'org.freedesktop.portal.Screenshot',
      member: 'Screenshot',
      body: [
        ['s', ''],
        ['a{sv}', { handle_token: token, interactive }]
      ]
    })
    // The answer counts whenever it comes; the call matters only when it fails.
    const failed = new Promise<never>((_resolve, reject) => asked.catch(reject))
    return readAnswer(await withTimeout(Promise.race([answer, failed]), timeoutMs, 'Portal screenshot'))
  } catch (error) {
    if (error instanceof TimeoutError) return { status: 'timeout' }
    throw error
  } finally {
    bus.close()
  }
}

/** The signal's body is `(u, a{sv})`: 0 is success, with the picture's `uri`; anything else is a "no". */
function readAnswer(message: DbusMessage): PortalAnswer {
  const [code, results] = message.body
  if (code !== 0) return { status: 'declined' }
  const uri = (results as Record<string, unknown> | undefined)?.uri
  if (typeof uri !== 'string' || !uri.startsWith('file:///')) throw new Error('the portal named no local file')
  return { status: 'taken', filePath: fileURLToPath(uri) }
}
