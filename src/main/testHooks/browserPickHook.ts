// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The pick-and-send test hooks of the built-in browser (spec 025 commits
 * 14–15, solution design § 12 T3, T14): `globalThis.__erfanaTestHooks.pick`,
 * reached by e2e tests through `app.evaluate`. Test builds only – reached
 * through `./index`. ERFANA_BROWSER_TEST_HOOK_SENTINEL
 *
 * - **Reads**: the node and box of the highlight Erfana asked for, with its
 *   exact label (S-1: tests assert this, not the engine's paint); the targets
 *   a tab's CDP session holds (T14); the pick state and the held capture.
 * - **Faults**: an empty or failed screenshot, a slow or throwing hint
 *   lookup, a failed capture write (025-AC-034, 025-AC-037, 025-AC-060).
 * - **Test colours** (025-AC-034): the live pick outline's line and fill in
 *   unique colours; what Erfana's band draws now (surface bounds, strips and
 *   their colours) – the positive control that the band is up in those
 *   colours – and the page as `capturePage` gives it, so a test shows the
 *   band is absent from the page's own image even while it is drawn.
 * - **Expiry**: run the 025-FR-039 sweep now, on the test clock.
 * - **Bench** (025-AC-049, 025-AC-050): the stage timings, and when each
 *   draw of Erfana's band placed its strips, on `process.hrtime` (the
 *   clock of Chromium's trace) – the hover bench's end mark.
 * - **Send order** (plan D10, QG-4a F1): the page functions and the
 *   `Debugger.pause` / `Debugger.resume` commands each tab's pick pipeline
 *   sent, in order – the proof that no page function goes out while the page
 *   is paused.
 *
 * Never touches a `webContents`' debugger (only `cdp/` may).
 */
import { mainClock } from '../utils/mainClock'
import type { BrowserRuntime } from '../services/browser/browserAppSetup'
import type { PickSummary } from '../services/browser/capture/BrowserCapture'
import type { BrowserTabPick } from '../services/browser/pick/BrowserTabPick'
import type { BandState } from '../services/browser/pick/pickBand'
import type { EngineOutlineState } from '../services/browser/pick/pickEngineOutline'
import { PAGE_FUNCTION_METHODS, sameNode } from '../services/browser/pick/pickCdp'
import type { BenchStage, FaultPair } from '../services/browser/pick/pickSupport'
import { quadBounds, quadFrom, type Box } from '../services/browser/pick/pickGeometry'
import { parsePageViewport } from '../services/browser/pick/pageGeometry'

export interface HookHighlight {
  readonly label: string
  readonly box: Box | null
  readonly sessionKey: string
  readonly backendNodeId: number
  readonly frameId: string
}

/** One draw of Erfana's band, as {@link BrowserPickTestHook.bandDraws} gives it. */
export interface HookBandDraw {
  /** Main's `process.hrtime` in µs, taken right after the strips' bounds and visibility were set. */
  readonly atUs: number
  /** The box outlined: the element's border box in the top-level viewport, CSS px. */
  readonly box: Box
  /** How many strips were placed (at most `BAND_STRIP_COUNT`). */
  readonly strips: number
}

/** Band draws kept per recording; the oldest go first. */
export const BAND_DRAW_RECORDS = 2_000

/** One command in the send-order log, as {@link BrowserPickTestHook.sendOrder} gives it. */
export interface HookSentCommand {
  readonly method: string
  readonly sessionKey: string
}

/** The commands the send-order log keeps: the page functions and the freeze's pause and resume. */
export const SEND_ORDER_METHODS: ReadonlySet<string> = new Set([...PAGE_FUNCTION_METHODS, 'Debugger.pause', 'Debugger.resume'])

/** Commands kept per send-order recording; the oldest go first. */
export const SEND_ORDER_RECORDS = 2_000

export interface HookPickState {
  readonly active: boolean
  /**
   * The page is paused under the pick: true only once every frame's
   * `Debugger.pause` has answered – the point main announces "Page paused" –
   * so no page script runs from then on; false only once the resume has
   * finished (page running, sound restored). Not the freeze's start
   * (`BrowserTabPick.isFrozen`), when the page may still run a few ms.
   */
  readonly frozen: boolean
  /**
   * The page answers no script now, or is about to stop: it is held for its selection (owner decision D9), or a
   * freeze has started. True from the moment the hold is asked for, so a test that reads it false may still run a
   * page script.
   */
  readonly held: boolean
  readonly capture: {
    readonly id: string
    readonly index: number
    readonly firstIndex: number
    readonly summary: PickSummary
    /** How the page navigated under the held capture (plan D32), or null. */
    readonly afterNavigation: 'reload' | 'elsewhere' | null
    readonly written: readonly string[]
    readonly pickPoint: { x: number; y: number }
  } | null
}

export interface BrowserPickTestHook {
  /** What the live highlight shows now (node, top-level box, exact label), or null. */
  highlight(tabId: string): HookHighlight | null
  /** The targets the tab's CDP session holds: session key, target id, type, URL. */
  attachedTargets(tabId: string): Array<{ sessionKey: string; targetId: string; type: string; url: string }>
  state(tabId: string): HookPickState
  /**
   * Whether the outlined element is the selected one – so a confirm key opens the menu rather than selects
   * (`PickSelected.keyConfirm`). Its "…" bubble alone does not say so: the bubble of the element selected before
   * stays drawn, and it can sit where a neighbour's would.
   */
  selectedIsOutlined(tabId: string): boolean
  /** The next `count` screenshots come back empty. */
  armEmptyCaptures(count: number): void
  /** The next `count` screenshots fail. */
  armCaptureFailures(count: number): void
  /** The React lookup takes `ms` on the main clock's timers, or throws. */
  armHints(options: { delayMs?: number; throws?: boolean }): void
  /** The next `count` capture writes fail. */
  armWriteFailures(count: number): void
  resetFaults(): void
  /**
   * Draw the live pick outline's line and fill in test colours (0–255
   * channels, alpha 0–1), or in the product colours again with `null`;
   * `resetFaults` clears them too.
   */
  setHighlightColours(pair: FaultPair | null): void
  /** What Erfana's band draws for the tab now, or null (nothing shows, or the engine draws the outline). */
  band(tabId: string): BandState | null
  /**
   * What the engine's own outlines draw now (engine plan A6, `pickEngineOutline.ts`): the check's answer, the
   * `hover` and `selected` outlines as Erfana set them, and whether a capture hid them; null without one.
   */
  engineOutline(tabId: string): EngineOutlineState | null
  /**
   * The top document's layout viewport without its scrollbars (CSS px), from
   * `Page.getLayoutMetrics` – no page script runs, so it answers on a page
   * the pick has paused, where a test's own read would never come back. Null
   * when the page gave no size. `scale` is the visual viewport's scale – the
   * pinch, and the zoom-out of a page wider than an emulated device – and
   * `offsetX`/`offsetY` its pan inside the layout viewport: with the view's
   * zoom and fit they map page CSS px to view DIP, as the pick does.
   */
  layoutView(tabId: string): Promise<{ width: number; height: number; scale: number; offsetX: number; offsetY: number } | null>
  /**
   * The border box of the first element `selector` matches in the top document, in its viewport (CSS px), from the
   * protocol's DOM reads – for a page that answers no script. Null when nothing matches or it has no box.
   */
  elementBox(tabId: string, selector: string): Promise<Box | null>
  /**
   * The tab's page as `capturePage` gives it now, as a base64 PNG. The
   * engine's fallback outline shows in such an image (commit-8 probe); the
   * band never does, which a test checks while the band is drawn.
   */
  pagePng(tabId: string): Promise<string>
  /** Run the expiry sweep of `projectRoot` now; resolves the names deleted. */
  expire(projectRoot: string): Promise<string[]>
  bench(stage: BenchStage): number[]
  clearBench(): void
  /**
   * Record every draw of Erfana's band from now on, of every tab, and forget
   * the draws recorded before (025-AC-049 bench).
   */
  recordBandDraws(): void
  /** The band draws of tab `tabId` recorded since {@link recordBandDraws}, oldest first. */
  bandDraws(tabId: string): HookBandDraw[]
  /**
   * Record, from now on, every {@link SEND_ORDER_METHODS} command each tab's
   * pick pipeline sends, and forget the commands recorded before (plan D10).
   */
  recordSendOrder(): void
  /** The commands tab `tabId` sent since {@link recordSendOrder}, in send order. */
  sendOrder(tabId: string): HookSentCommand[]
}

/** Main's monotonic clock in µs: the clock Chromium's trace timestamps are on (`e2e/utils/chrome-trace.ts`). */
function hrtimeUs(): number {
  return Number(process.hrtime.bigint() / 1000n)
}

function requireRuntime(getRuntime: () => BrowserRuntime | null): BrowserRuntime {
  const runtime = getRuntime()
  if (runtime === null) throw new Error('The browser runtime is not installed')
  return runtime
}

/**
 * Build the pick hook over the runtime `getRuntime` returns at call time;
 * `nowUs` stamps the band draws (tests pass their own).
 */
export function createBrowserPickTestHook(getRuntime: () => BrowserRuntime | null, nowUs: () => number = hrtimeUs): BrowserPickTestHook {
  const pickOf = (tabId: string): BrowserTabPick => {
    const runtime = requireRuntime(getRuntime)
    const tab = runtime.tabs.list().find((t) => t.id === tabId)
    if (tab === undefined) throw new Error(`No browser tab ${tabId}`)
    const pick = runtime.picks.forTab(tab)
    if (pick === null) throw new Error(`Browser tab ${tabId} has no pick pipeline`)
    return pick
  }
  const faults = () => requireRuntime(getRuntime).picks.faults
  const bandDraws: Array<HookBandDraw & { readonly tabId: string }> = []
  const sent: Array<HookSentCommand & { readonly tabId: string }> = []

  return {
    highlight: (tabId) => {
      const record = pickOf(tabId).highlight.record
      if (record === null) return null
      return { label: record.label, box: record.box, ...record.node }
    },
    attachedTargets: (tabId) => pickOf(tabId).attachedTargets().map((t) => ({ ...t })),
    selectedIsOutlined: (tabId) => {
      const pick = pickOf(tabId)
      const selected = pick.selected.target
      const outlined = pick.highlight.record
      return selected !== null && outlined !== null && sameNode(selected.node, outlined.node)
    },
    state: (tabId) => {
      const pick = pickOf(tabId)
      const capture = pick.capture
      return {
        active: pick.isActive,
        frozen: pick.freeze.isPaused,
        held: pick.hold.holdsPointer || pick.hold.isOn || pick.freeze.isFrozen,
        capture:
          capture === null
            ? null
            : {
                id: capture.id,
                index: capture.index,
                firstIndex: capture.firstIndex,
                summary: capture.summary(),
                afterNavigation: capture.afterNavigation,
                written: [...capture.written],
                pickPoint: { ...capture.moment.pickPoint }
              }
      }
    },
    armEmptyCaptures: (count) => faults().armEmptyCaptures(count),
    armCaptureFailures: (count) => faults().armCaptureFailures(count),
    armHints: ({ delayMs, throws }) => {
      // Counted from the lookup's own start, not from the arming: the pick it is for comes some time later.
      const wait =
        delayMs === undefined ? undefined : (): Promise<void> => new Promise<void>((resolve) => mainClock.setTimeout(resolve, delayMs))
      faults().armHints({ wait, throws })
    },
    armWriteFailures: (count) => faults().armWriteFailures(count),
    resetFaults: () => faults().reset(),
    setHighlightColours: (pair) => faults().setHighlightColours(pair),
    band: (tabId) => {
      const state = pickOf(tabId).highlight.band
      return state === null ? null : { bounds: { ...state.bounds }, strips: state.strips.map((s) => ({ tone: s.tone, rect: { ...s.rect } })), colours: { ...state.colours } }
    },
    engineOutline: (tabId) => {
      const state = pickOf(tabId).highlight.engine?.state
      return state === undefined ? null : JSON.parse(JSON.stringify(state)) as EngineOutlineState
    },
    layoutView: async (tabId) => {
      const metrics = (await pickOf(tabId).reader.call('Page.getLayoutMetrics', undefined, '')) as { cssLayoutViewport?: { clientWidth?: unknown; clientHeight?: unknown } } | null
      const { clientWidth: width, clientHeight: height } = metrics?.cssLayoutViewport ?? {}
      if (typeof width !== 'number' || typeof height !== 'number') return null
      const { scale, offsetX, offsetY } = parsePageViewport(metrics, true)
      return { width, height, scale, offsetX, offsetY }
    },
    elementBox: async (tabId, selector) => {
      const reader = pickOf(tabId).reader
      try {
        const doc = (await reader.call('DOM.getDocument', { depth: 0 }, '')) as { root?: { nodeId?: number } } | null
        // `querySelectorAll`: the one selector read the tab's CDP allow-list lets through (`cdpAllowList.ts`).
        const found = (await reader.call('DOM.querySelectorAll', { nodeId: doc?.root?.nodeId, selector }, '')) as { nodeIds?: number[] } | null
        const nodeId = found?.nodeIds?.[0]
        if (typeof nodeId !== 'number' || nodeId === 0) return null
        const model = (await reader.call('DOM.getBoxModel', { nodeId }, '')) as { model?: { border?: unknown } } | null
        const quad = quadFrom(model?.model?.border)
        return quad === null ? null : quadBounds(quad)
      } catch {
        return null
      }
    },
    pagePng: async (tabId) => {
      const runtime = requireRuntime(getRuntime)
      const tab = runtime.tabs.list().find((t) => t.id === tabId)
      if (tab === undefined) throw new Error(`No browser tab ${tabId}`)
      return (await tab.contents.capturePage()).toPNG().toString('base64')
    },
    expire: (projectRoot) => requireRuntime(getRuntime).picks.store.expire(projectRoot, new Date(mainClock.now())),
    bench: (stage) => [...requireRuntime(getRuntime).picks.bench.read(stage)],
    clearBench: () => requireRuntime(getRuntime).picks.bench.clear(),
    recordBandDraws: () => {
      bandDraws.length = 0
      requireRuntime(getRuntime).picks.bandDrawn = (tabId, box, state) => {
        // Stamped first: the strips were placed just before this call.
        const atUs = nowUs()
        bandDraws.push({ tabId, atUs, box: { ...box }, strips: state.strips.length })
        if (bandDraws.length > BAND_DRAW_RECORDS) bandDraws.shift()
      }
    },
    bandDraws: (tabId) => bandDraws.filter((d) => d.tabId === tabId).map(({ atUs, box, strips }) => ({ atUs, box: { ...box }, strips })),
    recordSendOrder: () => {
      sent.length = 0
      requireRuntime(getRuntime).picks.cdpSent = (tabId, method, sessionKey) => {
        if (!SEND_ORDER_METHODS.has(method)) return
        sent.push({ tabId, method, sessionKey })
        if (sent.length > SEND_ORDER_RECORDS) sent.shift()
      }
    },
    sendOrder: (tabId) => sent.filter((c) => c.tabId === tabId).map(({ method, sessionKey }) => ({ method, sessionKey }))
  }
}
