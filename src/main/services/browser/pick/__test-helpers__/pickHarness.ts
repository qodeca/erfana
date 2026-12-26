// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A {@link BrowserTabPick} over the sample page, a fake page `webContents`
 * and the real routing reducer – effects delivered as `BrowserTabInput`
 * delivers them (`pickMode` to `setMode`, the rest to `onEffect`).
 */
import { EventEmitter } from 'node:events'
import { createManualClock, type TestClock } from '../../../../../shared/clock'
import { INITIAL_ROUTING_STATE, reduceRouting, type RoutingEvent, type RoutingState } from '../../../../../shared/browser/routingState'
import type { PickEvent } from '../../../../../shared/ipc/browser-tab-schema'
import { BrowserTabPick, type BrowserTabPickDeps, type PickContents, type PickRouting } from '../BrowserTabPick'
import type { OutlineBand } from '../pickBand'
import { PickBench, PickFaults } from '../pickSupport'
import type { FakePage } from './fakePage'
import { samplePage } from './samplePage'
import { SELECTION_READ_SCRIPT } from '../pickSelection'

export class FakePickContents extends EventEmitter implements PickContents {
  destroyed = false
  muted = false
  zoom = 1
  url = 'https://app.test/'
  title = 'App'
  /** An opaque 800 × 600 image at scale 2 unless replaced. */
  image = { width: 800, height: 600, scale: 2, alpha: 255 }
  /** The fixed scripts run in an isolated world, in order. */
  readonly scripts: Array<{ worldId: number; code: string }> = []
  /** How many screenshots were taken. */
  captures = 0
  /** How the page answers a frame wait: drawn at once, never (a busy main thread), or with an error (the page went). */
  paint: 'drawn' | 'never' | 'fails' = 'drawn'
  /** Called as a fixed script starts, before it answers (a test reads what had happened by then). */
  onScript: (() => void) | null = null
  /** What the selection read script answers (#530): the harness wires it to the fake page's selection. */
  selection: () => unknown = () => null
  readonly css: string[] = []
  readonly removedCss: string[] = []

  isDestroyed(): boolean {
    return this.destroyed
  }
  isAudioMuted(): boolean {
    return this.muted
  }
  setAudioMuted(m: boolean): void {
    this.muted = m
  }
  executeJavaScriptInIsolatedWorld(worldId: number, scripts: Array<{ code: string }>): Promise<unknown> {
    for (const script of scripts) this.scripts.push({ worldId, code: script.code })
    this.onScript?.()
    if (scripts.some((script) => script.code === SELECTION_READ_SCRIPT)) return Promise.resolve(this.selection())
    if (this.paint === 'never') return new Promise(() => undefined)
    return this.paint === 'fails' ? Promise.reject(new Error('Script failed to execute')) : Promise.resolve(0)
  }
  async capturePage() {
    this.captures++
    const { width, height, scale, alpha } = this.image
    const data = Buffer.alloc(width * scale * height * scale * 4, 255)
    if (alpha !== 255) for (let i = 3; i < data.length; i += 4) data[i] = alpha
    return { toBitmap: () => data, getSize: () => ({ width, height }) }
  }
  getZoomFactor(): number {
    return this.zoom
  }
  getURL(): string {
    return this.url
  }
  getTitle(): string {
    return this.title
  }
  async insertCSS(css: string): Promise<string> {
    this.css.push(css)
    return `css-${this.css.length}`
  }
  async removeInsertedCSS(key: string): Promise<void> {
    this.removedCss.push(key)
  }
  /**
   * A mouse report as `before-mouse-event` gives it (main-side input: globals 0, 0); true when the pick kept it from
   * the page. Erfana's own engine sends no `modifiers`; give them for an engine that does.
   */
  mouse(type: string, x: number, y: number, button = 'left', modifiers?: readonly string[]): boolean {
    let kept = false
    this.emit('before-mouse-event', { preventDefault: () => void (kept = true) }, { type, x, y, globalX: 0, globalY: 0, button, ...(modifiers === undefined ? {} : { modifiers }) })
    return kept
  }

  /** The page scrolls as Erfana's own engine reports it: on `input-event` only. */
  scroll(type: string): void {
    this.emit('input-event', {}, { type })
  }
}

export interface PickHarness {
  readonly page: FakePage
  readonly contents: FakePickContents
  readonly pick: BrowserTabPick
  readonly events: PickEvent[]
  readonly clock: TestClock
  readonly faults: PickFaults
  readonly bench: PickBench
  readonly routing: PickRouting & { dispatched: RoutingEvent[] }
  state(): RoutingState
}

export function pickHarness(
  options: {
    projectRoot?: string | null
    crossSite?: boolean
    viewSize?: { width: number; height: number } | null
    band?: OutlineBand
    heldInPage?: boolean
    /** The shrink-to-fit scale (#497); absent leaves the dep out. */
    fitScale?: number
    /** Device mode's touch suspension (#499); absent leaves the dep out. */
    suspendTouch?: (suspended: boolean) => Promise<void>
    /** The capture's device facts (#499); absent leaves the dep out. */
    captureDevice?: BrowserTabPickDeps['captureDevice']
    /** The device-size image (#499); absent leaves the dep out. */
    deviceImage?: BrowserTabPickDeps['deviceImage']
    /** Told when pick mode ended (#499); absent leaves the dep out. */
    pickEnded?: () => void
    /** Told when the page froze or ran again (#499); absent leaves the dep out. */
    deviceFrozen?: (frozen: boolean) => void
    /** Told of each zoom of the page; absent leaves the dep out. */
    watchZoom?: BrowserTabPickDeps['watchZoom']
    /** Add comment's target (#530 slice 13); absent leaves the dep out. */
    commentTarget?: BrowserTabPickDeps['commentTarget']
    /** The main frame's document address (#530 QG-7 S4); absent reads the fake page's address. */
    documentUrl?: () => string | null
  } = {}
): PickHarness {
  const contents = new FakePickContents()
  const events: PickEvent[] = []
  const clock = createManualClock(Date.UTC(2026, 10, 2, 21, 5, 9))
  const faults = new PickFaults()
  const bench = new PickBench()
  let state: RoutingState = { ...INITIAL_ROUTING_STATE, pageLoaded: true, focus: 'page' }
  let pick: BrowserTabPick | undefined
  const routing: PickHarness['routing'] = {
    dispatched: [],
    state: () => state,
    dispatch(event) {
      this.dispatched.push(event)
      const { state: next, effects } = reduceRouting(state, event)
      state = next
      for (const effect of effects) {
        if (effect.type === 'pickMode') pick?.setMode(effect.on)
        else pick?.onEffect(effect)
      }
      return effects
    }
  }
  const page = samplePage({
    crossSite: options.crossSite,
    beforeFrames: (p) => {
      pick = new BrowserTabPick({
        tabId: 'tab-1',
        contents,
        cdp: p.cdp,
        routing,
        viewOrigin: () => ({ x: 0, y: 0 }),
        widthPreset: () => ({ kind: 'preset', name: 'Full width' }),
        projectRoot: () => options.projectRoot ?? null,
        clock,
        viewSize: options.viewSize === undefined ? undefined : () => options.viewSize ?? null,
        viewPerCssPx: options.fitScale === undefined ? undefined : () => contents.getZoomFactor() * (options.fitScale ?? 1),
        suspendTouch: options.suspendTouch,
        captureDevice: options.captureDevice,
        deviceImage: options.deviceImage,
        pickEnded: options.pickEnded,
        deviceFrozen: options.deviceFrozen,
        watchZoom: options.watchZoom,
        commentTarget: options.commentTarget,
        documentAddress: { current: options.documentUrl ?? (() => contents.getURL()) },
        events: { pick: (e) => events.push(e) },
        faults,
        bench,
        band: options.band,
        heldInPage: () => options.heldInPage === true
      })
    }
  })
  contents.selection = () => page.selection
  return { page, contents, pick: pick!, events, clock, faults, bench, routing, state: () => state }
}

/** Let every pending promise and microtask settle. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}
