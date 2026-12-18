// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The layer page's side of `src/preload/menuLayer.ts` (#530 plan slice 12):
 * which surface this page draws (from its URL), and its three calls. Every
 * model main sends is parsed again here with the strict schema before it is
 * drawn, so a page never renders a shape it does not know.
 */
import { LayerModelMessageSchema, type LayerModelMessage, type LayerReport, type LayerSurface } from '../../../shared/ipc/menu-layer-schema'

/** What `src/preload/menuLayer.ts` exposes. */
interface MenuLayerApi {
  ready(): void
  onModel(callback: (message: unknown) => void): void
  report(report: object): void
}

function api(): MenuLayerApi | null {
  return (window as unknown as { menuLayerApi?: MenuLayerApi }).menuLayerApi ?? null
}

/** The surface named by `?surface=`, or `null` for anything else. */
export function surfaceOf(search: string): LayerSurface | null {
  const surface = new URLSearchParams(search).get('surface')
  return surface === 'menu' || surface === 'toast' || surface === 'label' || surface === 'find' ? surface : null
}

/** The last model main sent, replayed to a listener that subscribes after it arrived. */
let last: LayerModelMessage | null = null
const listeners = new Set<(message: LayerModelMessage) => void>()

/**
 * Start hearing main's models for `surface` (malformed or foreign ones are
 * dropped), then tell main the page booted. Call once, before the first render.
 */
export function startLayer(surface: LayerSurface): void {
  api()?.onModel((raw) => {
    const parsed = LayerModelMessageSchema.safeParse(raw)
    if (!parsed.success || parsed.data.surface !== surface) return
    last = parsed.data
    for (const listener of [...listeners]) listener(parsed.data)
  })
  api()?.ready()
}

/** Hear the models; the last one, if any, at once. Returns the unsubscribe. */
export function onLayerModel(listener: (message: LayerModelMessage) => void): () => void {
  listeners.add(listener)
  if (last !== null) listener(last)
  return () => {
    listeners.delete(listener)
  }
}

/** Send one report to main. */
export function reportToMain(report: LayerReport): void {
  api()?.report(report)
}
