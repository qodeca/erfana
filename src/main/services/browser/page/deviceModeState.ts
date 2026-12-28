// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The device-mode decisions of one tab, as a pure reducer (#499 plan § 1.1,
 * § 1.4, § 1.5, § 1.8). `PageDeviceMode` feeds it events and turns the
 * effects it returns into sends, placements and reloads; nothing here
 * touches Electron, so every rule is unit-tested on its own.
 *
 * **Preset change** (§ 1.8). `chosen` – what the toolbar shows – is
 * `pending ?? applied`. Choosing the preset already chosen does nothing. On
 * one of Erfana's own pages (dormant) the choice is applied at once and sent
 * at the next navigation start. Otherwise the choice waits as `pending` for
 * one cache-bypassing reload: its navigation start applies the latest
 * choice, a leave prompt's Stay drops it, and a reload that never starts
 * (a POST result) applies it in place when the start timer fires. A choice
 * made while a reload is in flight only replaces `pending`, so rapid
 * changes still cost one reload; choosing `applied` again clears `pending`.
 * Touch and the identity are the values sent before the reload, when the
 * choice changes them (`reload.touch`, `reload.identity`; a `touch` or
 * `identity` effect when a joined choice or Stay changes them again), as
 * Chrome's DevTools does (025-FR-012: "sets the new identity, then
 * reloads"). Both reach the page's renderer on the DevTools channel, which
 * is not ordered with the new document's commit: sent at the navigation
 * start, touch could land after the new document and leave it with
 * `maxTouchPoints` 1 but no `ontouchstart`, and the identity after its
 * parser's first subresource requests, which then carry the old user agent
 * and client hints (Linux e2e, 2026-12-14). The navigation request itself
 * takes the identity in the browser process, so it was never affected.
 *
 * **Mechanism.** Full width is `none`; Phone and Tablet are `device`, or
 * `desktop-fit` (the width-only fallback, toolbar note "Width only") after
 * the device path failed: two counted timeouts of one operation, two verify
 * mismatches, a debugger detach (for the tab's life) or no session at all.
 * The fallback is retried at a navigation start; the note stays until the
 * verify on the new document matches.
 *
 * **Generations** (§ 1.4). Every apply, switch, retry or re-assert raises
 * `generation`; an answer, timeout or verify of an older generation is
 * dropped, so it can neither count as a failure nor clear the note. A scale
 * change raises only `scaleGeneration`, which the scale sends carry: a
 * resize must not drop the verify or the timeout of an apply in flight.
 *
 * **Frozen** (025-FR-028): DevTools closing while the page is frozen for a
 * pick queues its re-assert and verify; they go out on unfreeze, with the
 * queued scale.
 *
 * **Rotation** (#499 addition, plan-landscape § 2.2–§ 2.5). Phone ↔ Phone
 * landscape and Tablet ↔ Tablet landscape change no identity, so – as
 * Chrome's rotate – they apply in place with no reload and keep the zoom
 * (`presetChange` returns `rotate`; a reload in flight keeps its own rule,
 * and a dormant tab applies at the next page load, still keeping the zoom).
 * While DevTools is open it owns the page: the rotation is applied as state
 * and placed, nothing is sent or verified, and DevTools' close re-asserts the
 * chosen profile. On a clean device state (device mechanism, no mismatch, no
 * counted timeout, not retrying) the `rotate` effect places the view and
 * sends Chrome's rotate values; otherwise the full in-place apply sends every
 * value. Width only re-places at the new width.
 * While frozen the rotation is applied as state and placed, and
 * `rotationQueued` sends it on unfreeze – unless a DevTools re-assert is
 * queued too, which sends every value and clears both.
 */
import { DEVICE_PROFILES } from '../../../../shared/browser/deviceProfiles'
import { isRotation, presetChange, widthPreset, type WidthPresetId } from '../../../../shared/browser/widthPresets'
import type { IdentityId } from '../site/browserUserAgent'

/** Why a Phone or Tablet tab shows width only (a fixed enum: logs carry nothing else). */
export type FallbackReason = 'timeout' | 'verify' | 'detached' | 'noSession'

/** How the page is emulated now. */
export type DeviceMechanism = 'none' | 'device' | 'desktop-fit'

/** A device operation `PageDeviceMode` bounds and counts timeouts of. */
export type DeviceOperation = 'apply' | 'scale' | 'reassert'

/** Counted timeouts of one operation that move the tab to width only. */
export const FALLBACK_TIMEOUT_COUNT = 2
/** Verify mismatches in a row that move the tab to width only. */
export const FALLBACK_MISMATCH_COUNT = 2

export interface DeviceModeState {
  readonly applied: WidthPresetId
  readonly pending: WidthPresetId | null
  /** The preset reload in flight: its token, and whether its leave prompt showed. */
  readonly reload: { readonly token: number; readonly promptShown: boolean } | null
  readonly fallback: FallbackReason | null
  /** At a navigation start the device path is tried again; the note stays until the verify matches. */
  readonly retrying: boolean
  /** The debugger detached (or never attached): width only for the tab's life. */
  readonly detachedForLife: boolean
  readonly devToolsOpen: boolean
  readonly frozen: boolean
  /** DevTools closed while frozen: the re-assert and verify wait for the unfreeze. */
  readonly reassertQueued: boolean
  /** A rotation applied while frozen: its sends and verify wait for the unfreeze (#499 addition). */
  readonly rotationQueued: boolean
  readonly generation: number
  /** Raised by every scale change and every {@link DeviceModeState.generation} raise; the scale sends carry it. */
  readonly scaleGeneration: number
  readonly timeouts: Readonly<Partial<Record<DeviceOperation, number>>>
  readonly mismatches: number
  readonly nextToken: number
}

export type DeviceModeEvent =
  | { readonly type: 'choose'; readonly preset: WidthPresetId; readonly dormant: boolean }
  | { readonly type: 'promptShown'; readonly token: number }
  | { readonly type: 'stay'; readonly token: number }
  | { readonly type: 'reloadRepeated'; readonly token: number }
  | { readonly type: 'startTimer'; readonly token: number }
  | { readonly type: 'navigationStart'; readonly attached: boolean }
  | { readonly type: 'committed' }
  | { readonly type: 'verified'; readonly generation: number; readonly match: boolean }
  | { readonly type: 'timeout'; readonly operation: DeviceOperation; readonly generation: number; readonly counted: boolean }
  | { readonly type: 'scaleChanged' }
  | { readonly type: 'detached'; readonly reason: 'detached' | 'noSession' }
  | { readonly type: 'devTools'; readonly open: boolean }
  | { readonly type: 'frozen'; readonly frozen: boolean }
  | { readonly type: 'dormant' }
  /** A pick ended whose capture's facts did not show the profile (DevTools closed meanwhile, or values lost). */
  | { readonly type: 'reassertAfterPick' }

/**
 * What `PageDeviceMode` does, in order:
 * - `endPick`: end pick mode without sending;
 * - `reload`: the preset reload (`BrowserTab.reloadForPreset`), with `startTimer` armed for `token`; when the
 *   choice changes touch or the identity, touch emulation at `touch` and the identity `identity` are sent and
 *   answered (bounded) before the reload goes out;
 * - `touch`: touch emulation on or off now – a choice joined the reload in flight, or Stay dropped it, and
 *   changed the chosen preset's touch;
 * - `identity`: the identity `id` now – a choice joined the reload in flight, or Stay dropped it, and changed
 *   the chosen preset's identity;
 * - `clearTimer`: the start timer goes;
 * - `abandonReload`: the reload never started (a POST result): its leave-page arm, pending address and local-load arm go;
 * - `place`: the frame takes the mode of `applied` and the mechanism;
 * - `rotate`: a rotation in place – place the view, then send the new profile's metrics, the page-scale reset
 *   and the same identity (`DeviceModeSends.rotate`), bounded as `apply`;
 * - `resetZoom`: the site's zoom goes to 100% (025-FR-012);
 * - `sendAll`: every value of the mechanism (device or none), bounded;
 * - `resend`: `operation` again after a counted timeout;
 * - `reassert`: after DevTools closed, or after a pick whose capture's facts did not show the profile – clear,
 *   then set the metrics (no page-scale reset), then touch and identity (probe P4);
 * - `switchToWidthOnly`: best-effort clear of the device values, then the width-only fit;
 * - `leaveWidthOnly`: the width-only fit goes (a retry);
 * - `reapplyWidthOnly`: the width-only fit again after a commit (Chromium drops it);
 * - `verify`: read the facts and report `verified` for `generation`;
 * - `flushScale`: the scale queued while frozen goes out;
 * - `stateChanged`: the toolbar's state changed.
 */
export type DeviceModeEffect =
  | { readonly type: 'endPick' }
  /** `touch` and `identity`: set before the reload goes out, each when the choice changes it (touch on under device mode only). */
  | { readonly type: 'reload'; readonly token: number; readonly touch?: boolean; readonly identity?: IdentityId }
  | { readonly type: 'touch'; readonly on: boolean }
  | { readonly type: 'identity'; readonly id: IdentityId }
  | { readonly type: 'startTimer'; readonly token: number }
  | { readonly type: 'clearTimer' }
  | { readonly type: 'abandonReload' }
  | { readonly type: 'place' }
  /** Places and then sends, so no effect list can put the send before the placement. */
  | { readonly type: 'rotate'; readonly generation: number }
  | { readonly type: 'resetZoom' }
  /**
   * `place`: place the view once the values answered (or timed out). Placed
   * first, a desktop document resized to the device's box and then given the
   * mobile metrics keeps a stray page scale (1.09 at Phone), which the reload
   * then restores from history into the new document – seen in the parity e2e.
   */
  | { readonly type: 'sendAll'; readonly generation: number; readonly place?: true }
  | { readonly type: 'resend'; readonly operation: DeviceOperation; readonly generation: number }
  /** `resetScale`: reset the page scale before the metrics, as Chrome's DevTools does (after DevTools' own device mode). */
  | { readonly type: 'reassert'; readonly generation: number; readonly resetScale: boolean }
  | { readonly type: 'switchToWidthOnly'; readonly reason: FallbackReason }
  | { readonly type: 'leaveWidthOnly' }
  | { readonly type: 'reapplyWidthOnly' }
  | { readonly type: 'verify'; readonly generation: number }
  | { readonly type: 'flushScale' }
  | { readonly type: 'stateChanged' }

export interface DeviceModeStep {
  readonly state: DeviceModeState
  readonly effects: readonly DeviceModeEffect[]
}

export const INITIAL_DEVICE_MODE_STATE: DeviceModeState = Object.freeze({
  applied: 'full',
  pending: null,
  reload: null,
  fallback: null,
  retrying: false,
  detachedForLife: false,
  devToolsOpen: false,
  frozen: false,
  reassertQueued: false,
  rotationQueued: false,
  generation: 0,
  scaleGeneration: 0,
  timeouts: Object.freeze({}),
  mismatches: 0,
  nextToken: 1
})

/** What the toolbar shows: the pending choice, else the applied one. */
export function chosenPreset(state: DeviceModeState): WidthPresetId {
  return state.pending ?? state.applied
}

/** How the page is emulated now. */
export function mechanismOf(state: DeviceModeState): DeviceMechanism {
  if (state.applied === 'full') return 'none'
  return state.fallback !== null && !state.retrying ? 'desktop-fit' : 'device'
}

/** The toolbar note: "Width only" while a Phone or Tablet tab is (or retries from) the fallback. */
export function deviceNoteOf(state: DeviceModeState): 'widthOnly' | undefined {
  return state.applied !== 'full' && state.fallback !== null ? 'widthOnly' : undefined
}

const step = (state: DeviceModeState, ...effects: DeviceModeEffect[]): DeviceModeStep => ({ state, effects })

/** The chosen preset's mechanism – for a pending choice, as `applyPending` will decide it (a retry ends there). */
function mechanismOfChosen(state: DeviceModeState): DeviceMechanism {
  return state.pending === null ? mechanismOf(state) : mechanismOf({ ...state, applied: state.pending, retrying: false })
}

/** Whether the page has touch for the chosen preset: under device mode only. */
function touchOfChosen(state: DeviceModeState): boolean {
  return mechanismOfChosen(state) === 'device'
}

/** The identity the page presents for the chosen preset: its device's under device mode, else the desktop one. */
function identityOfChosen(state: DeviceModeState): IdentityId {
  const device = widthPreset(chosenPreset(state)).device
  return device !== null && mechanismOfChosen(state) === 'device' ? DEVICE_PROFILES[device].identity : 'desktop'
}

/** The `touch` effect when the chosen preset's touch differs between `before` and `after`; none otherwise. */
function touchChange(before: DeviceModeState, after: DeviceModeState): DeviceModeEffect[] {
  const on = touchOfChosen(after)
  return on === touchOfChosen(before) ? [] : [{ type: 'touch', on }]
}

/** The `identity` effect when the chosen preset's identity differs between `before` and `after`; none otherwise. */
function identityChange(before: DeviceModeState, after: DeviceModeState): DeviceModeEffect[] {
  const id = identityOfChosen(after)
  return id === identityOfChosen(before) ? [] : [{ type: 'identity', id }]
}
const bumped = (state: DeviceModeState, patch: Partial<DeviceModeState> = {}): DeviceModeState => ({
  ...state,
  ...patch,
  generation: state.generation + 1,
  scaleGeneration: state.scaleGeneration + 1
})

/** One event's next state and effects. */
export function reduceDeviceMode(state: DeviceModeState, event: DeviceModeEvent): DeviceModeStep {
  switch (event.type) {
    case 'choose':
      return choose(state, event.preset, event.dormant)
    case 'promptShown':
      if (state.reload?.token !== event.token) return step(state)
      return step({ ...state, reload: { ...state.reload, promptShown: true } }, { type: 'clearTimer' })
    case 'stay': {
      // Nothing but touch and the identity was sent, placed or zoomed for the pending choice: only those are undone.
      if (state.reload?.token !== event.token) return step(state)
      const next = { ...state, pending: null, reload: null }
      return step(next, ...touchChange(state, next), ...identityChange(state, next), { type: 'stateChanged' })
    }
    case 'reloadRepeated':
      // Leave repeated the reload: wait again for its navigation start.
      if (state.reload?.token !== event.token) return step(state)
      return step({ ...state, reload: { ...state.reload, promptShown: false } }, { type: 'startTimer', token: event.token })
    case 'startTimer':
      return startTimerFired(state, event.token)
    case 'navigationStart':
      return navigationStart(state, event.attached)
    case 'committed':
      return committed(state)
    case 'verified':
      return verified(state, event.generation, event.match)
    case 'timeout':
      return timedOut(state, event.operation, event.generation, event.counted)
    case 'scaleChanged':
      return step({ ...state, scaleGeneration: state.scaleGeneration + 1 })
    case 'detached':
      return detached(state, event.reason)
    case 'devTools':
      return devTools(state, event.open)
    case 'frozen':
      return frozenChanged(state, event.frozen)
    case 'dormant':
      return step({ ...state, timeouts: {}, mismatches: 0 })
    case 'reassertAfterPick': {
      // While DevTools is open it owns the page (Erfana sends only for a preset the user chooses).
      if (state.devToolsOpen || mechanismOf(state) !== 'device') return step(state)
      const next = bumped(state)
      return step(next, { type: 'reassert', generation: next.generation, resetScale: false }, { type: 'verify', generation: next.generation })
    }
  }
}

function choose(state: DeviceModeState, preset: WidthPresetId, dormant: boolean): DeviceModeStep {
  switch (presetChange(chosenPreset(state), preset, { reloading: state.reload !== null, dormant })) {
    case 'none':
      return step(state)
    case 'dormant': {
      // Sent at the next navigation start; placement and zoom change now (nothing to reload). A rotation keeps the zoom (D4).
      const zoom: DeviceModeEffect[] = isRotation(state.applied, preset) ? [] : [{ type: 'resetZoom' }]
      const next = bumped(state, { applied: preset, pending: null, reload: null, timeouts: {}, mismatches: 0, retrying: false })
      return step(next, { type: 'clearTimer' }, { type: 'place' }, ...zoom, { type: 'stateChanged' })
    }
    case 'joinReload': {
      // One reload for rapid changes: the latest choice wins at its navigation start. Its touch and identity go
      // now when they differ from the choice it replaces, so the new document is created with them.
      const next = { ...state, pending: preset === state.applied ? null : preset }
      return step(next, { type: 'endPick' }, ...touchChange(state, next), ...identityChange(state, next), { type: 'stateChanged' })
    }
    case 'rotate':
      return rotate(state, preset)
    case 'reload': {
      const token = state.nextToken
      const next = { ...state, pending: preset, reload: { token, promptShown: false }, nextToken: token + 1 }
      const touch = touchChange(state, next).length === 0 ? {} : { touch: touchOfChosen(next) }
      const identity = identityChange(state, next).length === 0 ? {} : { identity: identityOfChosen(next) }
      return step(next, { type: 'endPick' }, { type: 'stateChanged' }, { type: 'startTimer', token }, { type: 'reload', token, ...touch, ...identity })
    }
  }
}

/**
 * The same device turned, in place (no reload, no zoom reset): no reload is in flight, so `pending` is null and
 * the chosen preset is `applied`. The fallback and a retry stay, so a retry's note still clears only on a
 * matching verify.
 */
function rotate(state: DeviceModeState, preset: WidthPresetId): DeviceModeStep {
  // Read before the reset below: Chrome's slim sends assume the previous values are in force.
  const clean = mechanismOf(state) === 'device' && state.mismatches === 0 && Object.keys(state.timeouts).length === 0 && !state.retrying
  const next = bumped(state, { applied: preset, pending: null, timeouts: {}, mismatches: 0 })
  if (mechanismOf(next) === 'desktop-fit') return step(next, { type: 'endPick' }, { type: 'place' }, { type: 'stateChanged' })
  // DevTools owns the page while open: a verify would read DevTools' own device and count as a mismatch, so
  // nothing is sent or verified – its close re-asserts the chosen profile (`devTools`).
  if (state.devToolsOpen) return step(next, { type: 'endPick' }, { type: 'place' }, { type: 'stateChanged' })
  // A frozen page answers nothing (ADR 0008): applied and placed now, sent on unfreeze.
  if (state.frozen) return step({ ...next, rotationQueued: true }, { type: 'endPick' }, { type: 'place' }, { type: 'stateChanged' })
  const generation = next.generation
  if (clean) return step(next, { type: 'endPick' }, { type: 'rotate', generation }, { type: 'verify', generation }, { type: 'stateChanged' })
  // Full in-place apply: both documents already have mobile metrics, so placing first is safe here.
  return step(next, { type: 'endPick' }, { type: 'place' }, { type: 'sendAll', generation }, { type: 'verify', generation }, { type: 'stateChanged' })
}

/** Apply the pending choice now: placement, zoom, every value. */
function applyPending(state: DeviceModeState): DeviceModeStep {
  const applied = state.pending ?? state.applied
  const next = bumped(state, { applied, pending: null, reload: null, timeouts: {}, mismatches: 0, retrying: false })
  const leaving: DeviceModeEffect[] = mechanismOf(state) === 'desktop-fit' && mechanismOf(next) !== 'desktop-fit' ? [{ type: 'leaveWidthOnly' }] : []
  return step(next, { type: 'clearTimer' }, ...leaving, ...appliedValues(next), { type: 'stateChanged' })
}

/**
 * The placement, zoom and values of a preset just applied. Under device mode the view is placed once the values
 * answered (see `sendAll`). At Full width it is placed at once, before the values: placed after them, the
 * resize could reach the page after the new document's first script, which then read the old device box's
 * width with the metrics already cleared (`innerWidth` 465 after Tablet, Linux e2e 2026-12-14). Placing first
 * is safe there – the metrics still in force fix the old document's viewport until the clear, so the resize
 * never lays it out at a desktop size; the stray page scale of the `sendAll` note comes only from a desktop
 * document resized to a device box.
 */
function appliedValues(next: DeviceModeState): DeviceModeEffect[] {
  const mechanism = mechanismOf(next)
  if (mechanism === 'desktop-fit') return [{ type: 'place' }, { type: 'resetZoom' }]
  if (mechanism === 'none') return [{ type: 'resetZoom' }, { type: 'place' }, { type: 'sendAll', generation: next.generation }]
  return [{ type: 'resetZoom' }, { type: 'sendAll', generation: next.generation, place: true }]
}

function startTimerFired(state: DeviceModeState, token: number): DeviceModeStep {
  if (state.reload?.token !== token || state.reload.promptShown) return step(state)
  // The reload never started (a POST result, or refused): apply in place, as Chrome's device mode does.
  // The reload is no longer in flight, which the toolbar shows (`presetReloading`).
  if (state.pending === null) return step({ ...state, reload: null }, { type: 'abandonReload' }, { type: 'stateChanged' })
  const applied = applyPending(state)
  const verify: DeviceModeEffect[] = mechanismOf(applied.state) === 'device' ? [{ type: 'verify', generation: applied.state.generation }] : []
  return step(applied.state, { type: 'abandonReload' }, ...applied.effects, ...verify)
}

function navigationStart(state: DeviceModeState, attached: boolean): DeviceModeStep {
  if (state.reload !== null) return applyPending(state)
  const mechanism = mechanismOf(state)
  if (mechanism === 'desktop-fit') {
    if (state.detachedForLife || !attached) return step(state)
    const next = bumped(state, { retrying: true, timeouts: {}, mismatches: 0 })
    return step(next, { type: 'leaveWidthOnly' }, { type: 'sendAll', generation: next.generation, place: true })
  }
  if (mechanism === 'device' && !state.devToolsOpen) {
    const next = bumped(state)
    return step(next, { type: 'sendAll', generation: next.generation })
  }
  return step(state)
}

function committed(state: DeviceModeState): DeviceModeStep {
  const mechanism = mechanismOf(state)
  if (mechanism === 'desktop-fit') return step(state, { type: 'reapplyWidthOnly' })
  if (mechanism === 'device' && !state.devToolsOpen) return step(state, { type: 'verify', generation: state.generation })
  return step(state)
}

function verified(state: DeviceModeState, generation: number, match: boolean): DeviceModeStep {
  if (generation !== state.generation || mechanismOf(state) !== 'device') return step(state)
  if (match) {
    if (!state.retrying) return step({ ...state, mismatches: 0 })
    return step({ ...state, mismatches: 0, retrying: false, fallback: null }, { type: 'stateChanged' })
  }
  // DevTools owns the page while open; its close re-asserts and verifies every value.
  if (state.devToolsOpen) return step(state)
  const mismatches = state.mismatches + 1
  if (state.retrying || mismatches >= FALLBACK_MISMATCH_COUNT) return toWidthOnly(state, 'verify')
  const next = bumped(state, { mismatches })
  return step(next, { type: 'sendAll', generation: next.generation }, { type: 'verify', generation: next.generation })
}

function timedOut(state: DeviceModeState, operation: DeviceOperation, generation: number, counted: boolean): DeviceModeStep {
  const current = operation === 'scale' ? state.scaleGeneration : state.generation
  // A stale answer, or a page that cannot answer now (no document, hung, a dialog, frozen): re-sent at the next navigation start.
  if (generation !== current || !counted || mechanismOf(state) !== 'device') return step(state)
  // DevTools owns the page while open; its close re-asserts every value.
  if (state.devToolsOpen && operation !== 'scale') return step(state)
  const count = (state.timeouts[operation] ?? 0) + 1
  if (count >= FALLBACK_TIMEOUT_COUNT || state.retrying) return toWidthOnly(state, 'timeout')
  const timeouts = { ...state.timeouts, [operation]: count }
  if (operation === 'scale') {
    const next = { ...state, timeouts, scaleGeneration: state.scaleGeneration + 1 }
    return step(next, { type: 'resend', operation, generation: next.scaleGeneration })
  }
  const next = bumped(state, { timeouts })
  return step(next, { type: 'resend', operation, generation: next.generation })
}

function detached(state: DeviceModeState, reason: 'detached' | 'noSession'): DeviceModeStep {
  if (state.detachedForLife) return step(state)
  const marked = { ...state, detachedForLife: true }
  if (state.applied === 'full' || mechanismOf(state) === 'desktop-fit') return step({ ...marked, fallback: reason, retrying: false }, { type: 'stateChanged' })
  return toWidthOnly(marked, reason)
}

/** The exact switch order (§ 1.4): raise the generation, clear the device values best effort, then the width-only fit, then the note. */
function toWidthOnly(state: DeviceModeState, reason: FallbackReason): DeviceModeStep {
  const next = bumped(state, { fallback: reason, retrying: false, timeouts: {}, mismatches: 0 })
  return step(next, { type: 'switchToWidthOnly', reason }, { type: 'place' }, { type: 'stateChanged' })
}

function devTools(state: DeviceModeState, open: boolean): DeviceModeStep {
  // DevTools owns the page while open; its close re-asserts the applied profile, a queued rotation included.
  if (open) return step({ ...state, devToolsOpen: true, reassertQueued: false, rotationQueued: false })
  const next = { ...state, devToolsOpen: false }
  if (mechanismOf(next) !== 'device') return step(next)
  // A frozen page answers nothing (025-FR-028): the re-assert waits for the unfreeze.
  if (state.frozen) return step({ ...next, reassertQueued: true })
  return reassertAfterDevTools(next)
}

/** DevTools' own device mode leaves a page scale of its device behind (1.09 at Phone after iPad Mini): reset it. */
function reassertAfterDevTools(state: DeviceModeState): DeviceModeStep {
  const next = bumped(state, { reassertQueued: false, rotationQueued: false })
  return step(next, { type: 'reassert', generation: next.generation, resetScale: true }, { type: 'verify', generation: next.generation })
}

function frozenChanged(state: DeviceModeState, frozen: boolean): DeviceModeStep {
  if (state.frozen === frozen) return step(state)
  if (frozen) return step({ ...state, frozen: true })
  const next = { ...state, frozen: false }
  if (!state.reassertQueued && !state.rotationQueued) return step(next, { type: 'flushScale' })
  if (state.devToolsOpen || mechanismOf(next) !== 'device') return step({ ...next, reassertQueued: false, rotationQueued: false }, { type: 'flushScale' })
  if (state.reassertQueued) {
    // The re-assert sends every value of the applied profile – a superset of a queued rotation's – at the
    // scale in force, so the queued scale goes with it.
    const reasserted = reassertAfterDevTools(next)
    return step(reasserted.state, { type: 'flushScale' }, ...reasserted.effects)
  }
  const rotated = bumped(next, { rotationQueued: false })
  return step(rotated, { type: 'flushScale' }, { type: 'rotate', generation: rotated.generation }, { type: 'verify', generation: rotated.generation })
}
