// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Server side of the device-mode fixtures (#499, `../apps/static/device/`),
 * on the static site (every host it answers: `app.test`, `other.test`,
 * `m.app.test`, …). The WebSocket handshake `/__ws` is answered by
 * `siteServer.ts`.
 *
 * | Route | Behaviour |
 * |---|---|
 * | `POST /__probe-log?page=<name>` | stores the JSON body a device probe posted (`device/probe.js`); 204 |
 * | `GET /__ua-switch` | a tablet (iPad), a phone (other mobile) or a desktop page, chosen by the user agent; `Vary: User-Agent`, cacheable for an hour |
 * | `GET /__ua-redirect` | a mobile user agent gets a 302 to the same origin on `m.app.test`, `/device/probe.html`; others a desktop page |
 * | `GET /__post-echo` | a form that posts to itself; `POST` answers a fixed result page carrying the probe (nothing posted is echoed) |
 */

import { readBody, sendText } from './respond'
import type { RouteHandler } from './siteServer'

/**
 * The request kinds of `device/probe.html`, each told by the path it asks
 * for: the document, its script, stylesheet and image, a `fetch`, the
 * cross-site frame, the dedicated worker's script and its own request, and the
 * WebSocket handshake. `probe.js` and `probe.css` carry no query; every
 * other one carries the page's `?run=`, so a reader takes the requests since
 * the load. The parity recorder and `browser-device-parity.e2e.ts` both read
 * the log through this table.
 */
export const DEVICE_PROBE_REQUEST_KINDS: Readonly<Record<string, (path: string) => boolean>> = Object.freeze({
  document: (p: string) => p.startsWith('/device/probe.html?run='),
  script: (p: string) => p.startsWith('/device/probe.js'),
  stylesheet: (p: string) => p.startsWith('/device/probe.css'),
  image: (p: string) => p.startsWith('/device/pixel.svg'),
  fetch: (p: string) => p.startsWith('/__headers?kind=fetch'),
  iframe: (p: string) => p.startsWith('/device/probe-frame.html'),
  worker: (p: string) => p.startsWith('/device/device-worker.js'),
  workerFetch: (p: string) => p.startsWith('/__headers?kind=worker'),
  websocket: (p: string) => p.startsWith('/__ws')
})

/** What one probe page posted (`device/probe.js`). */
export interface ProbeReport {
  readonly host: string
  /** The `page` query value the probe names itself by (`probe`, `frame`, `worker`, …). */
  readonly page: string
  /** The `run` query value of the posting page, or empty. */
  readonly run: string
  readonly body: unknown
  readonly at: number
}

export interface DeviceRoutes {
  readonly routes: readonly RouteHandler[]
  /** Every probe report, oldest first. */
  readonly probeReports: ProbeReport[]
}

/** The host a mobile user agent is redirected to (`certs/generate.sh` lists it). */
export const MOBILE_HOST = 'm.app.test'
/** How long `/__ua-switch` may be cached, so a test can show the cache is not shared between user agents. */
const UA_SWITCH_MAX_AGE_SECONDS = 3600
const MOBILE_UA = /\b(Mobile|iPhone|iPad|Android)\b/
const TABLET_UA = /\biPad\b/

const PROBE_SCRIPT = '<script src="/device/probe.js"></script><script>__deviceProbe.first("post-result")</script>'

function page(title: string, body: string, head = ''): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>${head}</head><body>${body}</body></html>`
}

function isMobile(userAgent: string | undefined): boolean {
  return MOBILE_UA.test(userAgent ?? '')
}

export function createDeviceRoutes(): DeviceRoutes {
  const probeReports: ProbeReport[] = []

  const probeLog: RouteHandler = async (ctx) => {
    if (ctx.url.pathname !== '/__probe-log') return false
    if (ctx.req.method !== 'POST') {
      sendText(ctx.res, 405, 'POST only', 'text/plain; charset=utf-8')
      return true
    }
    let body: unknown
    try {
      body = JSON.parse(await readBody(ctx.req))
    } catch {
      sendText(ctx.res, 400, 'probe body must be JSON up to 64 KiB', 'text/plain; charset=utf-8')
      return true
    }
    probeReports.push({
      host: ctx.host,
      page: ctx.url.searchParams.get('page') ?? '',
      run: ctx.url.searchParams.get('run') ?? '',
      body,
      at: Date.now()
    })
    ctx.res.writeHead(204, { 'Cache-Control': 'no-store' })
    ctx.res.end()
    return true
  }

  const uaSwitch: RouteHandler = (ctx) => {
    if (ctx.url.pathname !== '/__ua-switch') return false
    const userAgent = ctx.req.headers['user-agent']
    const variant = TABLET_UA.test(userAgent ?? '') ? 'tablet' : isMobile(userAgent) ? 'phone' : 'desktop'
    sendText(ctx.res, 200, page(`ua-switch ${variant}`, `<p id="variant" data-variant="${variant}">${variant} layout</p>`), undefined, {
      Vary: 'User-Agent',
      'Cache-Control': `max-age=${UA_SWITCH_MAX_AGE_SECONDS}`
    })
    return true
  }

  const uaRedirect: RouteHandler = (ctx) => {
    if (ctx.url.pathname !== '/__ua-redirect') return false
    if (!isMobile(ctx.req.headers['user-agent'])) {
      sendText(ctx.res, 200, page('ua-redirect desktop', '<p id="variant" data-variant="desktop">desktop site</p>'))
      return true
    }
    const target = new URL(`/device/probe.html${ctx.url.search}`, ctx.url)
    target.hostname = MOBILE_HOST
    ctx.res.writeHead(302, { Location: target.href, 'Cache-Control': 'no-store', Vary: 'User-Agent' })
    ctx.res.end()
    return true
  }

  const postEcho: RouteHandler = async (ctx) => {
    if (ctx.url.pathname !== '/__post-echo') return false
    if (ctx.req.method === 'POST') {
      await readBody(ctx.req)
      sendText(ctx.res, 200, page('post result', '<p id="posted">Posted</p>', PROBE_SCRIPT))
      return true
    }
    sendText(
      ctx.res,
      200,
      page('post form', '<form method="post" action="/__post-echo"><input name="note" value="device"><button id="send" type="submit">Send</button></form>')
    )
    return true
  }

  return { routes: [probeLog, uaSwitch, uaRedirect, postEcho], probeReports }
}
