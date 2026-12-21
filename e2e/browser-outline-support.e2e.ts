// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * G-24 on the real engine (engine plan S5; `docs/engine/plan/04-security.md` § 4.7, § 6): what the
 * engine answers the persistent-outline check, through the production allow-list.
 *
 * - Stock Electron has no outline patch: the check's `Overlay.clearPersistentOutlines` must come back
 *   as exactly the "method not found" text `cdpOutlineSupport.ts` reads as `missing` (Electron drops the
 *   `-32601` code), so Select mode keeps the in-page mark. An engine bump that changes the text fails here.
 * - The own engine (`ERFANA_ENGINE=own`) answers `present` when its build carries fix 4, then sets and
 *   clears a pinned outline; a build without fix 4 must answer `missing` the same way.
 * - On both: the read-back test command, a `nodeId` outline and the check outside pick mode are refused
 *   by Erfana before anything is sent.
 *
 * Runs in a probe view (`src/main/testHooks/browserProbeHook.ts`): a page view built like a tab's with its
 * own tab-kind `BrowserCdpSession`, so every command goes through `BrowserCdpSession.send`.
 * Condition-based waits only.
 */
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { browserHook } from './pages/browser-page.page'
import { isMethodNotFound, OUTLINE_PROBE_METHOD } from '../src/main/services/browser/cdp/cdpOutlineSupport'

const PROBE_BOUNDS = { x: 40, y: 40, width: 840, height: 620 } as const
const WAIT_MS = 15_000

interface CdpAnswer {
  ok: boolean
  timedOut: boolean
  error?: string
  result?: unknown
}

/** One probe view: open it, load `url`, and send commands through its tab-kind CDP session. */
async function probeView(app: ElectronApplication, url: string): Promise<{ cdp(method: string, params?: unknown): Promise<CdpAnswer>; hook(name: string): Promise<unknown> }> {
  const id = await browserHook<number>(app, 'probeOpen', { bounds: PROBE_BOUNDS })
  const hook = (name: string, ...args: unknown[]): Promise<unknown> => browserHook(app, name, id, ...args)
  await hook('probeLoad', url)
  await expect
    .poll(async () => hook('probeExec', `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`).catch(() => false), { timeout: WAIT_MS })
    .toBe(true)
  return { cdp: (method, params) => hook('probeCdp', method, params) as Promise<CdpAnswer>, hook }
}

test.describe('G-24: the persistent-outline check on this engine', () => {
  test('the check answers present on the own engine with fix 4, and "method not found" in the exact text Erfana reads otherwise; Erfana refuses the rest itself', async ({
    appWithTestProject: app,
    windowWithTestProject: _window,
    browserServers
  }) => {
    const view = await probeView(app, browserServers.sites.static.url('/probes/page.html'))

    // Outside pick mode the Overlay domain is closed: refused before anything is sent.
    const early = await view.cdp(OUTLINE_PROBE_METHOD)
    expect(early.ok).toBe(false)
    expect(early.error).toBe(`CDP command refused: ${OUTLINE_PROBE_METHOD} (pick mode is off)`)

    await view.hook('probeEnablePick')
    const check = await view.cdp(OUTLINE_PROBE_METHOD)
    test.info().annotations.push({ type: 'G-24 check answer', description: JSON.stringify(check) })
    expect(check.timedOut).toBe(false)
    if (check.ok) {
      expect(process.env.ERFANA_ENGINE, 'only the own engine has the outline patch').toBe('own')
      const body = (await view.cdp('DOM.getDocument', { depth: 0 })).result as { root: { nodeId: number } }
      const found = (await view.cdp('DOM.querySelectorAll', { nodeId: body.root.nodeId, selector: 'body' })).result as { nodeIds: number[] }
      const node = (await view.cdp('DOM.describeNode', { nodeId: found.nodeIds[0] })).result as { node: { backendNodeId: number } }
      const set = await view.cdp('Overlay.setPersistentOutline', { outlineId: 'selected', backendNodeId: node.node.backendNodeId, style: { color: { r: 118, g: 128, b: 255, a: 1 }, width: 2 } })
      expect(set, JSON.stringify(set)).toMatchObject({ ok: true })
      expect(await view.cdp('Overlay.clearPersistentOutlines', { outlineId: 'selected' })).toMatchObject({ ok: true })
    } else {
      expect(check.error).toBe(`'${OUTLINE_PROBE_METHOD}' wasn't found`)
      expect(isMethodNotFound(new Error(check.error), OUTLINE_PROBE_METHOD)).toBe(true)
    }

    // Never sent, whatever the engine: the read-back test command, and a node named by nodeId.
    expect((await view.cdp('Overlay.getPersistentOutlinesForTest')).error).toBe(
      'CDP command refused: Overlay.getPersistentOutlinesForTest (not allowed for the tab kind)'
    )
    expect((await view.cdp('Overlay.setPersistentOutline', { outlineId: 'hover', nodeId: 1 })).error).toBe(
      'CDP command refused: Overlay.setPersistentOutline (unexpected parameter nodeId)'
    )
  })
})
