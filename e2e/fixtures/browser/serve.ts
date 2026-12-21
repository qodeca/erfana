// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Fixture servers for the spec 025 built-in browser tests.
 *
 * Starts every sample app of `04-acceptance.md` § Test fixtures – the static
 * site, the React 18 and React 19 apps, the staging site and the hostile pages –
 * each on an HTTP **and** an HTTPS server (the valid `*.test` test certificate),
 * on ports the OS assigns, so Playwright workers never collide and no test uses
 * 5173. Three more HTTPS servers present the expired, host-mismatch and
 * self-signed certificates in front of the staging site.
 *
 * Host names are `*.test`: launch Electron with {@link BROWSER_CHROMIUM_ARGS}
 * (the sealed-network `--host-resolver-rules` of the acceptance intro), and
 * every `*.test` name reaches 127.0.0.1 while any other host fails at once. A
 * server answers whatever `*.test` name it is reached by, so a test that needs
 * another site (each permission on its own host, a cross-site frame) passes
 * `{ host }` to {@link SiteHandle.url}.
 *
 * ```ts
 * import { test, expect } from './fixtures/browser/serve'
 * test('…', async ({ browserServers }) => {
 *   const url = browserServers.sites.static.url('/frames.html')
 *   const cameraPage = browserServers.sites.static.url('/permissions.html', { host: 'camera.test', secure: true })
 * })
 * ```
 *
 * See `README.md` next to this file for what each app holds. The servers
 * themselves start in `server/fixtureServers.ts`, which has no Playwright
 * import (the device parity recorder starts them too).
 */

import { test as base } from '../index'
import { startBrowserFixtureServers, type BrowserFixtureServers } from './server/fixtureServers'

export { COOKIE_PROBE_VALUE, SAMESITE_COOKIES } from './server/commonRoutes'
export { HeldResponses, type HeldReply } from './server/heldResponses'
export type { RecordedRequest } from './server/siteServer'
export type { ProbeReport } from './server/deviceRoutes'
export { DEVICE_PROBE_REQUEST_KINDS, MOBILE_HOST } from './server/deviceRoutes'
export {
  BROWSER_CHROMIUM_ARGS,
  BROWSER_HOST_RESOLVER_RULES,
  NO_SOURCE_MAPS_PREFIX,
  startBrowserFixtureServers,
  type BrowserFixtureServers,
  type CertServerHandle,
  type SelfSignedServerHandle,
  type SiteHandle,
  type SiteName,
  type UrlOptions
} from './server/fixtureServers'
export {
  BASIC_AUTH,
  OAUTH_CODE,
  OAUTH_USER,
  SESSION_COOKIE,
  STAGING_LOGIN,
  type StagingControls
} from './server/stagingRoutes'

/** Worker-scoped: one set of servers per Playwright worker, closed when the worker ends. */
export const test = base.extend<object, { browserServers: BrowserFixtureServers }>({
  browserServers: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const servers = await startBrowserFixtureServers()
      try {
        await use(servers)
      } finally {
        await servers.close()
      }
    },
    { scope: 'worker' }
  ]
})

export { expect } from '../index'
