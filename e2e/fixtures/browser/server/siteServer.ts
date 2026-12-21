// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One fixture site: a folder served over HTTP and HTTPS, with the shared test
 * endpoints of `commonRoutes.ts`, optional site routes, origin templating and
 * a request log.
 *
 * **Origin templating.** Ports are assigned by the OS per worker, so a page
 * cannot hard-code another site's address. In `.html` and `.js` files (not in
 * a prebuilt `bundle/`), the server replaces
 * `{{origin <site> <http|https> [host]}}` with that site's origin, for example
 * `{{origin static http other.test}}` → `http://other.test:54321`. An unknown
 * site answers 500 naming the token, so a typo fails loudly.
 *
 * **Request log.** Each entry keeps only the headers a browser identity shows
 * in (#499): `user-agent` and every `sec-ch-ua*` client hint – no cookie, no
 * other header. A WebSocket handshake to `/__ws` is logged the same way
 * (`websocket: true`), then answered and closed at once; any other upgrade is
 * dropped.
 */

import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as http from 'node:http'
import * as https from 'node:https'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import * as path from 'node:path'
import type { SecureContextOptions } from 'node:tls'

import { handleCommonRoute } from './commonRoutes'
import type { HeldResponses } from './heldResponses'
import { sendText } from './respond'

export type Scheme = 'http' | 'https'

export interface RequestContext {
  readonly req: http.IncomingMessage
  readonly res: http.ServerResponse
  /** The request URL, resolved against `<scheme>://<host>`. */
  readonly url: URL
  readonly scheme: Scheme
  /** Host name from the `Host` header, lower case, no port. */
  readonly host: string
}

/** Returns true when it answered the request. */
export type RouteHandler = (ctx: RequestContext) => boolean | Promise<boolean>

/** One request any fixture server saw. */
export interface RecordedRequest {
  readonly site: string
  readonly scheme: Scheme
  readonly host: string
  readonly method: string
  /** Path and query, as sent. */
  readonly path: string
  /** `Date.now()` on arrival. */
  readonly at: number
  /** The identity headers only: `user-agent` and `sec-ch-ua*`, lower-case names. */
  readonly headers: Readonly<Record<string, string>>
  /** True for a WebSocket handshake (`/__ws`). */
  readonly websocket?: true
  /**
   * The request's cookies and fetch metadata – `cookie` and the `sec-fetch-*` headers, lower-case
   * names – kept apart from {@link headers} so the identity goldens stay as they are (G-20 reads them).
   */
  readonly fetchContext: Readonly<Record<string, string>>
}

/** The headers {@link RecordedRequest.fetchContext} keeps. */
export function fetchContextHeaders(headers: http.IncomingHttpHeaders): Record<string, string> {
  const kept: Record<string, string> = {}
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value !== 'string') continue
    if (name === 'cookie' || name.startsWith('sec-fetch-')) kept[name] = value
  }
  return kept
}

/** The headers {@link RecordedRequest.headers} keeps. */
export function identityHeaders(headers: http.IncomingHttpHeaders): Record<string, string> {
  const kept: Record<string, string> = {}
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value !== 'string') continue
    if (name === 'user-agent' || name.startsWith('sec-ch-ua')) kept[name] = value
  }
  return kept
}

/** Resolves `{{origin <site> <scheme> [host]}}`; undefined for an unknown site. */
export type OriginResolver = (site: string, scheme: Scheme, host?: string) => string | undefined

export interface SiteOptions {
  readonly name: string
  /** Absolute folder the site serves. */
  readonly root: string
  readonly log: RecordedRequest[]
  readonly held: HeldResponses
  readonly resolveOrigin: OriginResolver
  /** Site routes, tried after the common `/__*` endpoints and before files. */
  readonly routes?: readonly RouteHandler[]
  /** Maps a request path to the file path to serve; null answers 404. */
  readonly rewritePath?: (pathname: string) => string | null
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.tsx': 'text/plain; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8'
}

const NOT_FOUND_PAGE = '<!doctype html><title>404</title><h1>404 – not found</h1>'
const TEMPLATED_EXTENSIONS = new Set(['.html', '.js'])
const ORIGIN_TOKEN = /\{\{origin ([a-z0-9]+) (https?)(?: ([a-z0-9.-]+))?\}\}/g

/** Maps a URL path into `root`, or null when it escapes it or cannot be decoded. */
export function resolveInsideRoot(root: string, pathname: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const full = path.resolve(root, `.${path.posix.normalize(`/${decoded}`)}`)
  return full === root || full.startsWith(root + path.sep) ? full : null
}

function applyOriginTokens(text: string, resolveOrigin: OriginResolver): string {
  return text.replace(ORIGIN_TOKEN, (token, site: string, scheme: Scheme, host?: string) => {
    const origin = resolveOrigin(site, scheme, host)
    if (origin === undefined) throw new Error(`Unknown fixture site in ${token}`)
    return origin
  })
}

async function serveFile(ctx: RequestContext, options: SiteOptions): Promise<void> {
  const pathname = options.rewritePath ? options.rewritePath(ctx.url.pathname) : ctx.url.pathname
  if (pathname === null) {
    sendText(ctx.res, 404, NOT_FOUND_PAGE)
    return
  }
  const target = resolveInsideRoot(options.root, pathname)
  if (target === null) {
    sendText(ctx.res, 400, '<h1>400 – bad path</h1>')
    return
  }
  let file = target
  const stat = await fs.promises.stat(file).catch(() => null)
  if (stat?.isDirectory()) {
    // As a static server does: a folder URL without its slash would resolve the page's relative URLs one level up.
    if (!ctx.url.pathname.endsWith('/')) {
      ctx.res.writeHead(301, { Location: `${ctx.url.pathname}/${ctx.url.search}`, 'Cache-Control': 'no-store' })
      ctx.res.end()
      return
    }
    file = path.join(file, 'index.html')
  }
  const bytes = await fs.promises.readFile(file).catch(() => null)
  if (bytes === null) {
    sendText(ctx.res, 404, NOT_FOUND_PAGE)
    return
  }
  const ext = path.extname(file)
  const inBundle = file.split(path.sep).includes('bundle')
  const body =
    TEMPLATED_EXTENSIONS.has(ext) && !inBundle
      ? applyOriginTokens(bytes.toString('utf8'), options.resolveOrigin)
      : bytes
  ctx.res.writeHead(200, {
    'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
    'Cache-Control': 'no-store'
  })
  ctx.res.end(body)
}

/** The request listener for one site, bound to the scheme of its server. */
export function createSiteListener(
  options: SiteOptions,
  scheme: Scheme
): (req: http.IncomingMessage, res: http.ServerResponse) => void {
  return (req, res) => {
    const hostHeader = req.headers.host ?? 'invalid.test'
    const url = new URL(req.url ?? '/', `${scheme}://${hostHeader}`)
    const ctx: RequestContext = { req, res, url, scheme, host: url.hostname.toLowerCase() }
    options.log.push({
      site: options.name,
      scheme,
      host: ctx.host,
      method: req.method ?? 'GET',
      path: req.url ?? '/',
      at: Date.now(),
      headers: identityHeaders(req.headers),
      fetchContext: fetchContextHeaders(req.headers)
    })
    void route(ctx, options).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      if (!res.headersSent) sendText(res, 500, message, 'text/plain; charset=utf-8')
      else res.destroy()
    })
  }
}

/** The WebSocket handshake answer (RFC 6455 § 4.2.2). */
const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
/** A close frame with no status: FIN + opcode 8, zero length. */
const WEBSOCKET_CLOSE_FRAME = Buffer.from([0x88, 0x00])

/** The upgrade listener for one site: logs a `/__ws` handshake, accepts it and closes at once. */
export function createUpgradeListener(
  options: Pick<SiteOptions, 'name' | 'log'>,
  scheme: Scheme
): (req: http.IncomingMessage, socket: Duplex) => void {
  return (req, socket) => {
    // Node removes the HTTP server's own 'error' listener from an upgraded socket, so without this one a
    // browser that left before the answer (a navigation away from the probe page) makes the answer's
    // write fail with EPIPE or ECONNRESET as an uncaught error, which fails whichever test is running.
    // A peer that is already gone is the expected case here: the handshake is logged and nothing waits
    // on the answer, so the socket is only finished off.
    socket.on('error', () => socket.destroy())
    const url = new URL(req.url ?? '/', `${scheme}://${req.headers.host ?? 'invalid.test'}`)
    const key = req.headers['sec-websocket-key']
    if (url.pathname !== '/__ws' || typeof key !== 'string' || req.headers.upgrade?.toLowerCase() !== 'websocket') {
      socket.destroy()
      return
    }
    options.log.push({
      site: options.name,
      scheme,
      host: url.hostname.toLowerCase(),
      method: req.method ?? 'GET',
      path: req.url ?? '/',
      at: Date.now(),
      headers: identityHeaders(req.headers),
      fetchContext: fetchContextHeaders(req.headers),
      websocket: true
    })
    const accept = createHash('sha1').update(key + WEBSOCKET_GUID).digest('base64')
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    )
    // Closed from this side at once, so closing the server never waits on the browser.
    socket.end(WEBSOCKET_CLOSE_FRAME, () => socket.destroy())
  }
}

async function route(ctx: RequestContext, options: SiteOptions): Promise<void> {
  if (handleCommonRoute(ctx, options.held)) return
  for (const handler of options.routes ?? []) {
    if (await handler(ctx)) return
  }
  await serveFile(ctx, options)
}

export interface ListeningServer {
  readonly server: http.Server | https.Server
  readonly port: number
}

/**
 * Starts an HTTP server, or an HTTPS one when `tls` is given, on an
 * OS-assigned loopback port; `upgrade` answers WebSocket handshakes.
 */
export async function listen(
  listener: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  tls?: SecureContextOptions,
  upgrade?: (req: http.IncomingMessage, socket: Duplex) => void
): Promise<ListeningServer> {
  const server = tls ? https.createServer(tls, listener) : http.createServer(listener)
  if (upgrade) server.on('upgrade', upgrade)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  return { server, port: (server.address() as AddressInfo).port }
}

export function closeServer(server: http.Server | https.Server): Promise<void> {
  return new Promise((resolve) => {
    // Drop keep-alive sockets so close() does not wait on an idle client.
    server.closeAllConnections()
    server.close(() => resolve())
  })
}
