// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Starts the spec 025 browser fixture servers (see `../serve.ts`, which wraps
 * them in the Playwright worker fixture, and `../README.md`). Kept free of
 * Playwright, so the device parity recorder (`scripts/device-parity/`) can
 * start the very same servers outside a test run.
 */

import * as path from 'node:path'
import type { SecureContextOptions } from 'node:tls'
import { createSecureContext } from 'node:tls'

import { readCaPem, readCertPair, spkiSha256 } from './certs'
import { createDeviceRoutes, type ProbeReport } from './deviceRoutes'

export { DEVICE_PROBE_REQUEST_KINDS } from './deviceRoutes'
import { HeldResponses } from './heldResponses'
import {
  closeServer,
  createSiteListener,
  createUpgradeListener,
  listen,
  type ListeningServer,
  type RecordedRequest,
  type RouteHandler,
  type Scheme,
  type SiteOptions
} from './siteServer'
import { createStagingRoutes, type StagingControls } from './stagingRoutes'

/**
 * The sealed network of the acceptance intro: `*.test` is local, everything else fails.
 * `127.0.0.1` is excluded as `localhost` is: Chromium maps an IP literal too, and served
 * local folders load from `http://127.0.0.1:<port>/` (ADR 0012 option 4, commit 11).
 */
export const BROWSER_HOST_RESOLVER_RULES = 'MAP *.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'
/** Chromium switches every browser-test launch passes. */
export const BROWSER_CHROMIUM_ARGS: readonly string[] = [`--host-resolver-rules=${BROWSER_HOST_RESOLVER_RULES}`]

export type SiteName = 'static' | 'react18' | 'react19' | 'staging' | 'hostile' | 'quality'

/** `e2e/fixtures/browser/`: this file sits in its `server/` folder. */
const FIXTURE_DIR = path.join(__dirname, '..')

interface SiteDefinition {
  readonly dir: string
  readonly host: string
  readonly kind: 'files' | 'react' | 'staging'
}

const SITE_DEFINITIONS: Readonly<Record<SiteName, SiteDefinition>> = {
  static: { dir: 'apps/static', host: 'app.test', kind: 'files' },
  react18: { dir: 'apps/react18', host: 'react18.test', kind: 'react' },
  react19: { dir: 'apps/react19', host: 'react19.test', kind: 'react' },
  staging: { dir: 'apps/staging', host: 'staging.test', kind: 'staging' },
  hostile: { dir: 'hostile', host: 'hostile.test', kind: 'files' },
  // The engine-switch quality fixtures (e2e/fixtures/quality/README.md, engine PLAN M1).
  quality: { dir: '../quality', host: 'quality.test', kind: 'files' }
}

/** Under this prefix a React app is served as usual, but every source map answers 404. */
export const NO_SOURCE_MAPS_PREFIX = '/nomaps'

export interface UrlOptions {
  /** Host name to use instead of the site's own (any `*.test` name, or `localhost`). */
  readonly host?: string
  /** HTTPS with the valid test certificate instead of HTTP. */
  readonly secure?: boolean
}

export interface SiteHandle {
  readonly name: SiteName
  /** The site's own host name, e.g. `app.test`. */
  readonly host: string
  readonly httpPort: number
  readonly httpsPort: number
  /** `http://<host>:<httpPort>` */
  readonly http: string
  /** `https://<host>:<httpsPort>` */
  readonly https: string
  /** Absolute URL of `pathname` (which starts with `/`) on this site. */
  url(pathname: string, options?: UrlOptions): string
}

export interface CertServerHandle {
  readonly host: string
  readonly port: number
  /** `https://<host>:<port>` */
  readonly origin: string
  url(pathname: string): string
}

export interface SelfSignedServerHandle extends CertServerHandle {
  /**
   * Switches the certificate new connections get: `first` (`selfsigned.pem`,
   * the default) or `second` (`selfsigned-b.pem`, same host, new key) – the
   * "accepted host presents a new certificate" case.
   */
  presentCertificate(which: 'first' | 'second'): void
}

export interface BrowserFixtureServers {
  readonly sites: Readonly<Record<SiteName, SiteHandle>>
  /** HTTPS servers in front of the staging site with a broken certificate each. */
  readonly certServers: {
    readonly expired: CertServerHandle
    readonly mismatch: CertServerHandle
    readonly selfSigned: SelfSignedServerHandle
  }
  /** Responses held until the test releases them (`/__hold/<key>` on any site). */
  readonly held: HeldResponses
  /** Staging site switches (the basic-auth password). */
  readonly staging: StagingControls
  /** Every request any fixture server saw, oldest first. */
  readonly requests: readonly RecordedRequest[]
  /** What the device probe pages posted to `/__probe-log`, oldest first (#499). */
  readonly probeReports: readonly ProbeReport[]
  /** Empties {@link requests} and {@link probeReports}. */
  clearRequests(): void
  readonly tls: {
    /** The test CA, PEM. */
    readonly caPem: string
    /** Base64 SHA-256 SPKI of the valid leaf, for `--ignore-certificate-errors-spki-list`. */
    readonly validSpkiSha256: string
  }
  readonly chromiumArgs: readonly string[]
  close(): Promise<void>
}

const CERT_SERVER_HOSTS = { expired: 'expired.test', mismatch: 'mismatch.test', selfsigned: 'selfsigned.test' } as const

function tlsOptions(name: Parameters<typeof readCertPair>[0]): SecureContextOptions {
  const pair = readCertPair(name)
  return { cert: pair.cert, key: pair.key }
}

/** Staging pages answer on extensionless paths (`/login`, as the spec names them) from plain files. */
const STAGING_PAGES: Readonly<Record<string, string>> = {
  '/app': '/app.html',
  '/login': '/login.html',
  '/authorize': '/authorize.html'
}

function stagingRewrite(pathname: string): string {
  return STAGING_PAGES[pathname] ?? pathname
}

function siteRoutes(
  name: SiteName,
  definition: SiteDefinition,
  stagingRoutes: readonly RouteHandler[],
  deviceRoutes: readonly RouteHandler[]
): Partial<SiteOptions> {
  if (definition.kind === 'staging') return { routes: stagingRoutes, rewritePath: stagingRewrite }
  if (name === 'static') return { routes: deviceRoutes }
  if (definition.kind !== 'react') return {}
  return {
    rewritePath: (pathname) => {
      if (pathname !== NO_SOURCE_MAPS_PREFIX && !pathname.startsWith(`${NO_SOURCE_MAPS_PREFIX}/`)) return pathname
      return pathname.endsWith('.map') ? null : pathname.slice(NO_SOURCE_MAPS_PREFIX.length) || '/'
    }
  }
}

function makeSiteHandle(name: SiteName, host: string, httpPort: number, httpsPort: number): SiteHandle {
  const origin = (secure: boolean, h: string): string =>
    secure ? `https://${h}:${httpsPort}` : `http://${h}:${httpPort}`
  return {
    name,
    host,
    httpPort,
    httpsPort,
    http: origin(false, host),
    https: origin(true, host),
    url: (pathname, options = {}) => `${origin(options.secure ?? false, options.host ?? host)}${pathname}`
  }
}

function makeCertHandle(host: string, port: number): CertServerHandle {
  const origin = `https://${host}:${port}`
  return { host, port, origin, url: (pathname) => `${origin}${pathname}` }
}

/** Starts every fixture server. Close them with `close()`; the Playwright fixture below does it per worker. */
export async function startBrowserFixtureServers(): Promise<BrowserFixtureServers> {
  const log: RecordedRequest[] = []
  const held = new HeldResponses()
  const staging = createStagingRoutes()
  const device = createDeviceRoutes()
  const validTls = tlsOptions('valid')
  const ports = new Map<string, { http?: number; https: number }>()
  const started: ListeningServer[] = []

  const resolveOrigin = (site: string, scheme: Scheme, host?: string): string | undefined => {
    const entry = ports.get(site)
    if (!entry) return undefined
    const defaultHost =
      site in SITE_DEFINITIONS
        ? SITE_DEFINITIONS[site as SiteName].host
        : CERT_SERVER_HOSTS[site as keyof typeof CERT_SERVER_HOSTS]
    const port = scheme === 'https' ? entry.https : entry.http
    return port === undefined ? undefined : `${scheme}://${host ?? defaultHost}:${port}`
  }

  const start = async (
    listener: Parameters<typeof listen>[0],
    tls?: SecureContextOptions,
    upgrade?: Parameters<typeof listen>[2]
  ): Promise<ListeningServer> => {
    const server = await listen(listener, tls, upgrade)
    started.push(server)
    return server
  }

  try {
    const handles = {} as Record<SiteName, SiteHandle>
    for (const name of Object.keys(SITE_DEFINITIONS) as SiteName[]) {
      const definition = SITE_DEFINITIONS[name]
      const options: SiteOptions = {
        name,
        root: path.join(FIXTURE_DIR, definition.dir),
        log,
        held,
        resolveOrigin,
        ...siteRoutes(name, definition, staging.routes, device.routes)
      }
      const plain = await start(createSiteListener(options, 'http'), undefined, createUpgradeListener(options, 'http'))
      const secure = await start(createSiteListener(options, 'https'), validTls, createUpgradeListener(options, 'https'))
      ports.set(name, { http: plain.port, https: secure.port })
      handles[name] = makeSiteHandle(name, definition.host, plain.port, secure.port)
    }

    const stagingOptions = (name: string): SiteOptions => ({
      name,
      root: path.join(FIXTURE_DIR, SITE_DEFINITIONS.staging.dir),
      log,
      held,
      resolveOrigin,
      routes: staging.routes,
      rewritePath: stagingRewrite
    })
    const expired = await start(createSiteListener(stagingOptions('expired'), 'https'), tlsOptions('expired'))
    const mismatch = await start(createSiteListener(stagingOptions('mismatch'), 'https'), tlsOptions('mismatch'))
    const selfSignedTls = { first: tlsOptions('selfsigned'), second: tlsOptions('selfsigned-b') }
    const selfSigned = await start(
      createSiteListener(stagingOptions('selfsigned'), 'https'),
      selfSignedTls.first
    )
    ports.set('expired', { https: expired.port })
    ports.set('mismatch', { https: mismatch.port })
    ports.set('selfsigned', { https: selfSigned.port })

    const selfSignedServer = selfSigned.server
    const certServers = {
      expired: makeCertHandle(CERT_SERVER_HOSTS.expired, expired.port),
      mismatch: makeCertHandle(CERT_SERVER_HOSTS.mismatch, mismatch.port),
      selfSigned: {
        ...makeCertHandle(CERT_SERVER_HOSTS.selfsigned, selfSigned.port),
        presentCertificate: (which: 'first' | 'second') => {
          if (!('setSecureContext' in selfSignedServer)) throw new Error('self-signed server is not HTTPS')
          // Validates the pair before swapping, so a bad file fails here, not at the next handshake.
          createSecureContext(selfSignedTls[which])
          selfSignedServer.setSecureContext(selfSignedTls[which])
        }
      }
    }

    const caPem = readCaPem()
    return {
      sites: handles,
      certServers,
      held,
      staging: staging.controls,
      requests: log,
      probeReports: device.probeReports,
      clearRequests: () => {
        log.length = 0
        device.probeReports.length = 0
      },
      tls: { caPem, validSpkiSha256: spkiSha256(readCertPair('valid').cert) },
      chromiumArgs: BROWSER_CHROMIUM_ARGS,
      close: async () => {
        held.releaseAll()
        await Promise.all(started.map(({ server }) => closeServer(server)))
      }
    }
  } catch (error) {
    held.releaseAll()
    await Promise.all(started.map(({ server }) => closeServer(server)))
    throw error
  }
}
