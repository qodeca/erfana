// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The device-mode reducer (#499 plan § 1.1, § 1.4, § 1.5, § 1.8): the
 * review's cases – rapid changes, return to applied while pending, Stay,
 * Leave after did-stop-loading, POST in place, late answers dropped by
 * generation – and the fallback rules.
 */
import { describe, expect, it } from 'vitest'
import {
  chosenPreset,
  deviceNoteOf,
  INITIAL_DEVICE_MODE_STATE,
  mechanismOf,
  reduceDeviceMode,
  type DeviceModeEffect,
  type DeviceModeEvent,
  type DeviceModeState
} from './deviceModeState'
import type { WidthPresetId } from '../../../../shared/browser/widthPresets'

/** Run `events` from `state`; the effects of every step, in order. */
function run(state: DeviceModeState, ...events: DeviceModeEvent[]): { state: DeviceModeState; effects: DeviceModeEffect[] } {
  const effects: DeviceModeEffect[] = []
  for (const event of events) {
    const next = reduceDeviceMode(state, event)
    state = next.state
    effects.push(...next.effects)
  }
  return { state, effects }
}

const types = (effects: readonly DeviceModeEffect[]): string[] => effects.map((e) => e.type)
const choose = (preset: WidthPresetId, dormant = false): DeviceModeEvent => ({ type: 'choose', preset, dormant })
const navStart: DeviceModeEvent = { type: 'navigationStart', attached: true }

/** A tab at `preset`, applied through a reload. */
function at(preset: Exclude<WidthPresetId, 'full'>): DeviceModeState {
  return run(INITIAL_DEVICE_MODE_STATE, choose(preset), navStart).state
}

describe('deviceModeState – preset change', () => {
  it('choosing the preset already on does nothing', () => {
    expect(reduceDeviceMode(INITIAL_DEVICE_MODE_STATE, choose('full'))).toEqual({ state: INITIAL_DEVICE_MODE_STATE, effects: [] })
    const phone = at('phone')
    expect(reduceDeviceMode(phone, choose('phone')).effects).toEqual([])
  })

  it('a choice ends pick mode and starts one reload with its start timer; nothing is placed or sent yet', () => {
    const { state, effects } = run(INITIAL_DEVICE_MODE_STATE, choose('phone'))
    expect(types(effects)).toEqual(['endPick', 'stateChanged', 'startTimer', 'reload'])
    expect(chosenPreset(state)).toBe('phone')
    expect(state.applied).toBe('full')
    expect(mechanismOf(state)).toBe('none')
  })

  it('the navigation start applies it: timer cleared, zoom reset, everything sent, then placed', () => {
    const chosen = run(INITIAL_DEVICE_MODE_STATE, choose('phone')).state
    const { state, effects } = run(chosen, navStart)
    expect(types(effects)).toEqual(['clearTimer', 'resetZoom', 'sendAll', 'stateChanged'])
    // Placed only once the values answered: placed first, the old desktop document keeps a stray page scale.
    expect(effects.find((e) => e.type === 'sendAll')).toMatchObject({ place: true })
    expect(state).toMatchObject({ applied: 'phone', pending: null, reload: null })
    expect(mechanismOf(state)).toBe('device')
  })

  it('Full width is placed at once at the navigation start, before its values, so the new document never starts in the device box', () => {
    const chosen = run(at('tablet'), choose('full')).state
    const { state, effects } = run(chosen, navStart)
    expect(types(effects)).toEqual(['clearTimer', 'resetZoom', 'place', 'sendAll', 'stateChanged'])
    expect(effects.find((e) => e.type === 'sendAll')).not.toHaveProperty('place')
    expect(state).toMatchObject({ applied: 'full', pending: null, reload: null })
    expect(mechanismOf(state)).toBe('none')
  })

  it('rapid changes coalesce: three quick changes give one reload, and the last choice wins', () => {
    const { state, effects } = run(INITIAL_DEVICE_MODE_STATE, choose('phone'), choose('tablet'), choose('phone'), choose('tablet'))
    expect(types(effects).filter((t) => t === 'reload')).toHaveLength(1)
    expect(run(state, navStart).state.applied).toBe('tablet')
  })

  it('returning to the applied preset while pending clears the pending choice; the reload in flight changes nothing', () => {
    const phone = at('phone')
    const back = run(phone, choose('tablet'), choose('phone')).state
    expect(back.pending).toBeNull()
    expect(chosenPreset(back)).toBe('phone')
    expect(back.reload).not.toBeNull()
    const started = run(back, navStart).state
    expect(started.applied).toBe('phone')
    expect(started.reload).toBeNull()
  })

  it('Stay drops the choice, sends back only the identity sent before the reload, and leaves the applied preset', () => {
    const phone = at('phone')
    const asked = run(phone, choose('tablet'))
    const token = (asked.effects.find((e) => e.type === 'reload') as { token: number }).token
    const { state, effects } = run(asked.state, { type: 'promptShown', token }, { type: 'stay', token })
    expect(effects).toEqual([{ type: 'clearTimer' }, { type: 'identity', id: 'phone' }, { type: 'stateChanged' }])
    expect(state).toMatchObject({ applied: 'phone', pending: null, reload: null })
    // A later timer or a stale Stay of that token does nothing.
    expect(run(state, { type: 'startTimer', token }, { type: 'stay', token }).effects).toEqual([])
  })

  it('prompt → did-stop-loading → Leave: the shown prompt stops the timer, and Leave applies the new preset at the navigation start', () => {
    const phone = at('phone')
    const asked = run(phone, choose('tablet'))
    const token = (asked.effects.find((e) => e.type === 'reload') as { token: number }).token
    // did-stop-loading is not an event here: it never clears the pending choice.
    const shown = run(asked.state, { type: 'promptShown', token }, { type: 'startTimer', token })
    expect(shown.state.pending).toBe('tablet')
    const left = run(shown.state, { type: 'reloadRepeated', token }, navStart)
    expect(types(left.effects)).toEqual(['startTimer', 'clearTimer', 'resetZoom', 'sendAll', 'stateChanged'])
    expect(left.state.applied).toBe('tablet')
  })

  it('a choice during the prompt only replaces the pending choice', () => {
    const asked = run(at('phone'), choose('tablet'))
    const token = (asked.effects.find((e) => e.type === 'reload') as { token: number }).token
    const { state, effects } = run(asked.state, { type: 'promptShown', token }, choose('full'))
    expect(types(effects).filter((t) => t === 'reload')).toEqual([])
    expect(state.pending).toBe('full')
  })

  it('a choice that changes touch or the identity carries each on its reload, sent before the reload goes out; one that keeps it carries none', () => {
    const reloadOf = (effects: readonly DeviceModeEffect[]) => effects.find((e) => e.type === 'reload')
    expect(reloadOf(run(INITIAL_DEVICE_MODE_STATE, choose('phone')).effects)).toEqual({ type: 'reload', token: 1, touch: true, identity: 'phone' })
    expect(reloadOf(run(INITIAL_DEVICE_MODE_STATE, choose('tabletLandscape')).effects)).toEqual({ type: 'reload', token: 1, touch: true, identity: 'tablet' })
    expect(reloadOf(run(at('phone'), choose('full')).effects)).toMatchObject({ type: 'reload', touch: false, identity: 'desktop' })
    const toTablet = reloadOf(run(at('phone'), choose('tablet')).effects)
    expect(toTablet).toMatchObject({ type: 'reload', identity: 'tablet' })
    expect(toTablet).not.toHaveProperty('touch')
    expect(reloadOf(run(at('tablet'), choose('phoneLandscape')).effects)).toEqual({ type: 'reload', token: 2, identity: 'phone' })
    // Without a session every Phone or Tablet tab is width only: no touch and the desktop identity, so nothing to send before the reload.
    const noSession = run(INITIAL_DEVICE_MODE_STATE, { type: 'detached', reason: 'noSession' }).state
    expect(reloadOf(run(noSession, choose('phone')).effects)).toEqual({ type: 'reload', token: 1 })
    expect(types(run(noSession, choose('phone')).effects)).not.toContain('touch')
  })

  it('a width-only tab keeps the desktop identity for a pending choice: nothing to send before its reload', () => {
    const widthOnly = run(at('phone'), { type: 'detached', reason: 'detached' }).state
    expect(mechanismOf(widthOnly)).toBe('desktop-fit')
    expect(run(widthOnly, choose('tablet')).effects.find((e) => e.type === 'reload')).toEqual({ type: 'reload', token: 2 })
    expect(run(widthOnly, choose('full')).effects.find((e) => e.type === 'reload')).toEqual({ type: 'reload', token: 2 })
  })

  it('a joined choice or Stay that changes the chosen touch sends it at once; one that keeps it sends nothing', () => {
    const asked = run(INITIAL_DEVICE_MODE_STATE, choose('phone'))
    const token = (asked.effects.find((e) => e.type === 'reload') as { token: number }).token
    const toFull = run(asked.state, choose('full'))
    expect(toFull.effects).toEqual([{ type: 'endPick' }, { type: 'touch', on: false }, { type: 'identity', id: 'desktop' }, { type: 'stateChanged' }])
    expect(run(toFull.state, choose('tablet')).effects).toContainEqual({ type: 'touch', on: true })
    expect(types(run(asked.state, choose('tablet')).effects)).not.toContain('touch')
    // Stay undoes the pending choice's touch and identity; at Phone → Tablet there is no touch to undo.
    const stayed = run(asked.state, { type: 'promptShown', token }, { type: 'stay', token })
    expect(stayed.effects).toEqual([{ type: 'clearTimer' }, { type: 'touch', on: false }, { type: 'identity', id: 'desktop' }, { type: 'stateChanged' }])
    const fromPhone = run(at('phone'), choose('tablet'))
    const phoneToken = (fromPhone.effects.find((e) => e.type === 'reload') as { token: number }).token
    expect(types(run(fromPhone.state, { type: 'stay', token: phoneToken }).effects)).not.toContain('touch')
  })

  it('a joined choice that changes the chosen identity sends it at once; one of the same device, turned, sends none', () => {
    const asked = run(INITIAL_DEVICE_MODE_STATE, choose('phone'))
    expect(run(asked.state, choose('tablet')).effects).toEqual([{ type: 'endPick' }, { type: 'identity', id: 'tablet' }, { type: 'stateChanged' }])
    // A landscape preset presents its portrait device's identity (025-NFR-001).
    expect(types(run(asked.state, choose('phoneLandscape')).effects)).not.toContain('identity')
    // Back to the applied preset: the identity in force again.
    const fromPhone = run(at('phone'), choose('tablet'))
    expect(run(fromPhone.state, choose('phone')).effects).toContainEqual({ type: 'identity', id: 'phone' })
  })

  it('POST result: the start timer with no prompt applies in place, then verifies', () => {
    const asked = run(INITIAL_DEVICE_MODE_STATE, choose('phone'))
    const token = (asked.effects.find((e) => e.type === 'reload') as { token: number }).token
    const { state, effects } = run(asked.state, { type: 'startTimer', token })
    expect(types(effects)).toEqual(['abandonReload', 'clearTimer', 'resetZoom', 'sendAll', 'stateChanged', 'verify'])
    expect(state.applied).toBe('phone')
    // Full width in place verifies nothing.
    const full = run(state, choose('full'))
    const fullToken = (full.effects.find((e) => e.type === 'reload') as { token: number }).token
    expect(types(run(full.state, { type: 'startTimer', token: fullToken }).effects)).toEqual(['abandonReload', 'clearTimer', 'resetZoom', 'place', 'sendAll', 'stateChanged'])
  })

  it('a reload back to the applied preset that never starts is abandoned, and the toolbar is told it is over', () => {
    const asked = run(at('phone'), choose('tablet'), choose('phone'))
    const token = asked.state.reload!.token
    const { state, effects } = run(asked.state, { type: 'startTimer', token })
    expect(types(effects)).toEqual(['abandonReload', 'stateChanged'])
    expect(state).toMatchObject({ applied: 'phone', pending: null, reload: null })
  })

  it('a navigation start before the timer applies; a navigation that replaced the reload applies too', () => {
    const asked = run(INITIAL_DEVICE_MODE_STATE, choose('tablet'))
    const token = (asked.effects.find((e) => e.type === 'reload') as { token: number }).token
    const started = run(asked.state, navStart, { type: 'startTimer', token })
    expect(started.state.applied).toBe('tablet')
    expect(types(started.effects).filter((t) => t === 'sendAll')).toHaveLength(1)
  })

  it('dormant (an empty tab or an Erfana page): applied at once, placed and zoom reset, nothing reloaded or sent', () => {
    const { state, effects } = run(INITIAL_DEVICE_MODE_STATE, choose('phone', true))
    expect(types(effects)).toEqual(['clearTimer', 'place', 'resetZoom', 'stateChanged'])
    expect(state.applied).toBe('phone')
    expect(types(run(state, navStart).effects)).toEqual(['sendAll'])
  })

  it('a later navigation start re-sends while DevTools is closed, and not while it is open', () => {
    const phone = at('phone')
    expect(types(run(phone, navStart).effects)).toEqual(['sendAll'])
    const open = run(phone, { type: 'devTools', open: true }).state
    expect(run(open, navStart).effects).toEqual([])
    // A preset the user chooses still sends while DevTools is open.
    const chosen = run(open, choose('tablet'), navStart)
    expect(types(chosen.effects)).toContain('sendAll')
    expect(run(INITIAL_DEVICE_MODE_STATE, navStart).effects).toEqual([])
  })

  it('a commit verifies the device values, and does nothing at Full width', () => {
    const phone = at('phone')
    expect(run(phone, { type: 'committed' }).effects).toEqual([{ type: 'verify', generation: phone.generation }])
    expect(run(INITIAL_DEVICE_MODE_STATE, { type: 'committed' }).effects).toEqual([])
    expect(run(run(phone, { type: 'devTools', open: true }).state, { type: 'committed' }).effects).toEqual([])
  })
})

describe('deviceModeState – reliability', () => {
  const timeout = (state: DeviceModeState, counted = true): DeviceModeEvent => ({ type: 'timeout', operation: 'apply', generation: state.generation, counted })

  it('a stale-generation timeout or verify is dropped', () => {
    const phone = at('phone')
    const later = run(phone, navStart).state
    expect(later.generation).toBe(phone.generation + 1)
    expect(run(later, timeout(phone), timeout(phone)).effects).toEqual([])
    expect(run(later, { type: 'verified', generation: phone.generation, match: false }).effects).toEqual([])
  })

  it('a scale change raises only the scale generation: an apply timeout or a verify in flight still counts', () => {
    const phone = at('phone')
    const resized = run(phone, { type: 'scaleChanged' }, { type: 'scaleChanged' }).state
    expect(resized.generation).toBe(phone.generation)
    expect(resized.scaleGeneration).toBe(phone.scaleGeneration + 2)
    expect(types(run(resized, timeout(phone)).effects)).toEqual(['resend'])
    const mismatch = run(resized, { type: 'verified', generation: phone.generation, match: false })
    expect(types(mismatch.effects)).toEqual(['sendAll', 'verify'])
    expect(mismatch.state.mismatches).toBe(1)
  })

  it('a scale timeout counts against the scale generation only; a stale one is dropped', () => {
    const phone = at('phone')
    const resized = run(phone, { type: 'scaleChanged' }).state
    const scaleTimeout = (generation: number): DeviceModeEvent => ({ type: 'timeout', operation: 'scale', generation, counted: true })
    expect(run(resized, scaleTimeout(phone.scaleGeneration)).effects).toEqual([])
    const first = run(resized, scaleTimeout(resized.scaleGeneration))
    expect(first.effects).toEqual([{ type: 'resend', operation: 'scale', generation: resized.scaleGeneration + 1 }])
    expect(first.state.generation).toBe(phone.generation)
    expect(mechanismOf(run(first.state, scaleTimeout(first.state.scaleGeneration)).state)).toBe('desktop-fit')
  })

  it('a resize during a retry does not leave the note forever: the verify on the new document still clears it', () => {
    const fallen = run(at('phone'), { type: 'verified', generation: at('phone').generation, match: false }).state
    const failed = run(fallen, { type: 'verified', generation: fallen.generation, match: false }).state
    expect(mechanismOf(failed)).toBe('desktop-fit')
    const retry = run(failed, navStart, { type: 'committed' }, { type: 'scaleChanged' })
    const verify = retry.effects.find((e) => e.type === 'verify') as { generation: number }
    const { state } = run(retry.state, { type: 'verified', generation: verify.generation, match: true })
    expect(deviceNoteOf(state)).toBeUndefined()
  })

  it('timeouts while hung, frozen, in a dialog or before a document are not counted', () => {
    const phone = at('phone')
    const { state, effects } = run(phone, timeout(phone, false), timeout(phone, false), timeout(phone, false))
    expect(effects).toEqual([])
    expect(mechanismOf(state)).toBe('device')
  })

  it('one counted timeout re-sends; the second of the same operation switches to width only in order', () => {
    const phone = at('phone')
    const first = run(phone, timeout(phone))
    expect(types(first.effects)).toEqual(['resend'])
    const second = run(first.state, timeout(first.state))
    expect(types(second.effects)).toEqual(['switchToWidthOnly', 'place', 'stateChanged'])
    expect(second.state.generation).toBeGreaterThan(first.state.generation)
    expect(mechanismOf(second.state)).toBe('desktop-fit')
    expect(deviceNoteOf(second.state)).toBe('widthOnly')
    // In width only nothing more is counted.
    expect(run(second.state, timeout(second.state)).effects).toEqual([])
  })

  it('a retry at the navigation start leaves width only, keeps the note until the verify on the new document matches', () => {
    const phone = at('phone')
    const fallen = run(phone, timeout(phone), { type: 'timeout', operation: 'apply', generation: phone.generation + 1, counted: true }).state
    expect(mechanismOf(fallen)).toBe('desktop-fit')
    expect(types(run(fallen, { type: 'committed' }).effects)).toEqual(['reapplyWidthOnly'])
    const retry = run(fallen, navStart)
    expect(types(retry.effects)).toEqual(['leaveWidthOnly', 'sendAll'])
    expect(mechanismOf(retry.state)).toBe('device')
    expect(deviceNoteOf(retry.state)).toBe('widthOnly')
    const ok = run(retry.state, { type: 'verified', generation: retry.state.generation, match: true })
    expect(deviceNoteOf(ok.state)).toBeUndefined()
    expect(types(ok.effects)).toEqual(['stateChanged'])
    const bad = run(retry.state, { type: 'verified', generation: retry.state.generation, match: false })
    expect(mechanismOf(bad.state)).toBe('desktop-fit')
    expect(bad.state.fallback).toBe('verify')
    // A navigation start without a session does not retry.
    expect(run(fallen, { type: 'navigationStart', attached: false }).effects).toEqual([])
  })

  it('a verify mismatch re-sends once; a second one falls back', () => {
    const phone = at('phone')
    const once = run(phone, { type: 'verified', generation: phone.generation, match: false })
    expect(types(once.effects)).toEqual(['sendAll', 'verify'])
    const twice = run(once.state, { type: 'verified', generation: once.state.generation, match: false })
    expect(mechanismOf(twice.state)).toBe('desktop-fit')
    expect(run(phone, { type: 'verified', generation: phone.generation, match: true }).effects).toEqual([])
  })

  it('a detach falls back to width only for the tab\'s life: no retry, a later Phone choice is width only', () => {
    const phone = at('phone')
    const gone = run(phone, { type: 'detached', reason: 'detached' })
    expect(types(gone.effects)).toEqual(['switchToWidthOnly', 'place', 'stateChanged'])
    expect(run(gone.state, navStart).effects).toEqual([])
    expect(run(gone.state, { type: 'detached', reason: 'detached' }).effects).toEqual([])
    const noSession = run(INITIAL_DEVICE_MODE_STATE, { type: 'detached', reason: 'noSession' }).state
    expect(deviceNoteOf(noSession)).toBeUndefined()
    const chosen = run(noSession, choose('phone'), navStart)
    expect(mechanismOf(chosen.state)).toBe('desktop-fit')
    expect(types(chosen.effects)).not.toContain('sendAll')
    expect(deviceNoteOf(chosen.state)).toBe('widthOnly')
    // Back to Full width: the note goes, and the next Phone keeps width only.
    const back = run(chosen.state, choose('full'), navStart).state
    expect(deviceNoteOf(back)).toBeUndefined()
    expect(mechanismOf(back)).toBe('none')
  })

  it('a detach while width only already marks it for life', () => {
    const fallen = run(at('phone'), { type: 'detached', reason: 'detached' }).state
    const retryBlocked = run(fallen, navStart)
    expect(retryBlocked.effects).toEqual([])
    const widthOnly = { ...at('phone'), fallback: 'timeout' as const }
    expect(run(widthOnly, { type: 'detached', reason: 'detached' }).state).toMatchObject({ detachedForLife: true, fallback: 'detached' })
  })

  it('leaving width only for Full width clears the width fit at the navigation start', () => {
    const fallen = run(at('phone'), { type: 'detached', reason: 'detached' }).state
    expect(types(run(fallen, choose('full'), navStart).effects)).toContain('leaveWidthOnly')
  })

  it('DevTools closing re-asserts and verifies; opening sends nothing', () => {
    const phone = at('phone')
    const open = run(phone, { type: 'devTools', open: true })
    expect(open.effects).toEqual([])
    const closed = run(open.state, { type: 'devTools', open: false })
    expect(types(closed.effects)).toEqual(['reassert', 'verify'])
    expect(run(run(INITIAL_DEVICE_MODE_STATE, { type: 'devTools', open: true }).state, { type: 'devTools', open: false }).effects).toEqual([])
  })

  it('an answer still in flight when DevTools opens re-sends nothing: the close re-asserts', () => {
    const open = run(at('phone'), { type: 'devTools', open: true }).state
    const late: DeviceModeEvent[] = [
      { type: 'verified', generation: open.generation, match: false },
      { type: 'timeout', operation: 'apply', generation: open.generation, counted: true },
      { type: 'timeout', operation: 'reassert', generation: open.generation, counted: true }
    ]
    for (const event of late) {
      const after = run(open, event, event)
      expect(after.effects, event.type).toEqual([])
      expect(run(after.state, { type: 'devTools', open: false }).effects.map((effect) => effect.type)).toEqual(['reassert', 'verify'])
    }
  })

  it('devTools close while frozen emits nothing until unfreeze', () => {
    const open = run(at('phone'), { type: 'devTools', open: true }, { type: 'frozen', frozen: true }).state
    const closed = run(open, { type: 'devTools', open: false })
    expect(closed.effects).toEqual([])
    expect(closed.state.reassertQueued).toBe(true)
    const thawed = run(closed.state, { type: 'frozen', frozen: false })
    expect(types(thawed.effects)).toEqual(['flushScale', 'reassert', 'verify'])
    expect(thawed.effects[1]).toMatchObject({ resetScale: true, generation: thawed.state.generation })
    expect(thawed.state.reassertQueued).toBe(false)
    // Opened again before the unfreeze: DevTools owns the page, nothing is re-asserted.
    const reopened = run(closed.state, { type: 'devTools', open: true }, { type: 'frozen', frozen: false })
    expect(types(reopened.effects)).toEqual(['flushScale'])
  })

  it('unfreezing flushes the queued scale; dormant resets the counters', () => {
    const phone = at('phone')
    const frozen = run(phone, { type: 'frozen', frozen: true }, { type: 'frozen', frozen: true })
    expect(frozen.effects).toEqual([])
    expect(types(run(frozen.state, { type: 'frozen', frozen: false }).effects)).toEqual(['flushScale'])
    const counted = run(phone, timeout(phone)).state
    expect(run(counted, { type: 'dormant' }).state.timeouts).toEqual({})
  })
})

describe('deviceModeState – rotation in place (#499 addition)', () => {
  const timeout = (state: DeviceModeState): DeviceModeEvent => ({ type: 'timeout', operation: 'apply', generation: state.generation, counted: true })
  const SLIM = ['endPick', 'rotate', 'verify', 'stateChanged']
  const FULL = ['endPick', 'place', 'sendAll', 'verify', 'stateChanged']

  it.each([
    ['phone', 'phoneLandscape'],
    ['phoneLandscape', 'phone'],
    ['tablet', 'tabletLandscape'],
    ['tabletLandscape', 'tablet']
  ] as const)('%s → %s on a clean device state: the slim rotate, no reload, no zoom reset, generation raised', (from, to) => {
    const before = at(from)
    const { state, effects } = run(before, choose(to))
    expect(types(effects)).toEqual(SLIM)
    expect(effects[1]).toEqual({ type: 'rotate', generation: state.generation })
    expect(effects[2]).toEqual({ type: 'verify', generation: state.generation })
    expect(state).toMatchObject({ applied: to, pending: null, reload: null, rotationQueued: false })
    expect(state.generation).toBe(before.generation + 1)
    expect(types(effects)).not.toContain('reload')
    expect(types(effects)).not.toContain('startTimer')
    expect(types(effects)).not.toContain('resetZoom')
  })

  it.each([
    ['one mismatch outstanding', (s: DeviceModeState) => run(s, { type: 'verified', generation: s.generation, match: false }).state],
    ['one counted timeout', (s: DeviceModeState) => run(s, timeout(s)).state],
    ['a fallback retry under way', (s: DeviceModeState) => ({ ...s, fallback: 'timeout' as const, retrying: true })]
  ])('with %s: the full in-place apply – every value, still no reload or zoom reset', (_name, dirty) => {
    const before = dirty(at('phone'))
    const { state, effects } = run(before, choose('phoneLandscape'))
    expect(types(effects)).toEqual(FULL)
    expect(effects.find((e) => e.type === 'sendAll')).toEqual({ type: 'sendAll', generation: state.generation })
    expect(state).toMatchObject({ applied: 'phoneLandscape', timeouts: {}, mismatches: 0 })
  })

  it('rotate with DevTools open – no verify, no send: applied and placed; the close re-asserts the chosen profile', () => {
    const open = run(at('phone'), { type: 'devTools', open: true }).state
    const { state, effects } = run(open, choose('phoneLandscape'))
    expect(types(effects)).toEqual(['endPick', 'place', 'stateChanged'])
    expect(state).toMatchObject({ applied: 'phoneLandscape', pending: null, reload: null, rotationQueued: false, mismatches: 0 })
    // DevTools' own device answering a stale verify cannot count: none was asked for, and the generation moved on.
    expect(run(state, { type: 'verified', generation: open.generation, match: false }).state.mismatches).toBe(0)
    const closed = run(state, { type: 'devTools', open: false })
    expect(types(closed.effects)).toEqual(['reassert', 'verify'])
    expect(closed.effects[0]).toEqual({ type: 'reassert', generation: closed.state.generation, resetScale: true })
    expect(closed.state.applied).toBe('phoneLandscape')
    expect(deviceNoteOf(closed.state)).toBeUndefined()
  })

  it('rotate with DevTools open while frozen queues nothing: the close re-asserts on unfreeze', () => {
    const open = run(at('tablet'), { type: 'devTools', open: true }, { type: 'frozen', frozen: true }).state
    const rotated = run(open, choose('tabletLandscape'))
    expect(types(rotated.effects)).toEqual(['endPick', 'place', 'stateChanged'])
    expect(rotated.state.rotationQueued).toBe(false)
    const closed = run(rotated.state, { type: 'devTools', open: false }, { type: 'frozen', frozen: false })
    expect(types(closed.effects)).toEqual(['flushScale', 'reassert', 'verify'])
    expect(closed.state.applied).toBe('tabletLandscape')
  })

  it('a retry keeps its fallback, so its note clears only on a matching verify', () => {
    const retrying = { ...at('phone'), fallback: 'timeout' as const, retrying: true }
    const rotated = run(retrying, choose('phoneLandscape')).state
    expect(deviceNoteOf(rotated)).toBe('widthOnly')
    expect(deviceNoteOf(run(rotated, { type: 'verified', generation: rotated.generation, match: true }).state)).toBeUndefined()
  })

  it('a choice while a preset reload is under way only joins it, a rotation included', () => {
    const asked = run(at('phone'), choose('tablet')).state
    const { state, effects } = run(asked, choose('tabletLandscape'))
    expect(types(effects)).toEqual(['endPick', 'stateChanged'])
    expect(state.pending).toBe('tabletLandscape')
    // Back to the applied preset's partner joins the reload too: one reload applies the last choice.
    expect(run(asked, choose('phoneLandscape')).state.pending).toBe('phoneLandscape')
  })

  it('across devices, and to or from Full width, still reloads', () => {
    expect(types(run(at('phoneLandscape'), choose('tablet')).effects)).toContain('reload')
    expect(types(run(INITIAL_DEVICE_MODE_STATE, choose('phoneLandscape')).effects)).toContain('reload')
    expect(types(run(at('tabletLandscape'), choose('full')).effects)).toContain('reload')
  })

  it('a dormant tab keeps the dormant path, and a rotation there keeps the zoom (D4)', () => {
    const { effects } = run(at('phone'), choose('phoneLandscape', true))
    expect(types(effects)).toEqual(['clearTimer', 'place', 'stateChanged'])
    // Across devices on a dormant tab the zoom still resets.
    expect(types(run(at('phoneLandscape'), choose('tablet', true)).effects)).toEqual(['clearTimer', 'place', 'resetZoom', 'stateChanged'])
    // Against the applied preset: a pending cross-device choice abandoned by the dormant one still resets.
    const asked = run(at('phone'), choose('tablet')).state
    expect(types(run(asked, choose('tabletLandscape', true)).effects)).toContain('resetZoom')
    expect(types(run(asked, choose('phoneLandscape', true)).effects)).not.toContain('resetZoom')
  })

  it('width only re-places at the new width and sends nothing', () => {
    const fallen = run(at('phone'), { type: 'detached', reason: 'detached' }).state
    const { state, effects } = run(fallen, choose('phoneLandscape'))
    expect(types(effects)).toEqual(['endPick', 'place', 'stateChanged'])
    expect(mechanismOf(state)).toBe('desktop-fit')
    expect(state.applied).toBe('phoneLandscape')
  })

  it('the same preset again does nothing', () => {
    expect(run(at('phoneLandscape'), choose('phoneLandscape')).effects).toEqual([])
  })

  it('a verify of the generation before the rotation is dropped', () => {
    const phone = at('phone')
    const rotated = run(phone, choose('phoneLandscape')).state
    expect(run(rotated, { type: 'verified', generation: phone.generation, match: false }).effects).toEqual([])
    expect(run(rotated, { type: 'verified', generation: rotated.generation, match: false }).state.mismatches).toBe(1)
  })

  it('a counted apply timeout after a rotation resends every value; a second falls back to width only', () => {
    const rotated = run(at('phone'), choose('phoneLandscape')).state
    const first = run(rotated, timeout(rotated))
    expect(first.effects).toEqual([{ type: 'resend', operation: 'apply', generation: first.state.generation }])
    const second = run(first.state, timeout(first.state))
    expect(mechanismOf(second.state)).toBe('desktop-fit')
  })

  describe('while frozen', () => {
    const frozen = (s: DeviceModeState): DeviceModeState => run(s, { type: 'frozen', frozen: true }).state

    it('applies and places the rotation, queues its sends, and leaves the DevTools re-assert alone', () => {
      const { state, effects } = run(frozen(at('phone')), choose('phoneLandscape'))
      expect(types(effects)).toEqual(['endPick', 'place', 'stateChanged'])
      expect(state).toMatchObject({ applied: 'phoneLandscape', rotationQueued: true, reassertQueued: false })
    })

    it('sends the queued rotation on unfreeze, with the queued scale first', () => {
      const queued = run(frozen(at('phone')), choose('phoneLandscape')).state
      const { state, effects } = run(queued, { type: 'frozen', frozen: false })
      expect(types(effects)).toEqual(['flushScale', 'rotate', 'verify'])
      expect(effects[1]).toEqual({ type: 'rotate', generation: state.generation })
      expect(state.generation).toBe(queued.generation + 1)
      expect(state.rotationQueued).toBe(false)
    })

    it('with a DevTools re-assert queued too, runs the re-assert only (a superset) and clears both', () => {
      const open = run(at('phone'), { type: 'devTools', open: true }, { type: 'frozen', frozen: true }).state
      // A rotation while DevTools is open queues nothing now (M-1): the close's re-assert carries it.
      const viaDevTools = run(open, choose('phoneLandscape'), { type: 'devTools', open: false }).state
      expect(viaDevTools).toMatchObject({ rotationQueued: false, reassertQueued: true })
      // Both flags set (the reducer still guards the pair): the re-assert alone goes out.
      const both = { ...viaDevTools, rotationQueued: true }
      const { state, effects } = run(both, { type: 'frozen', frozen: false })
      expect(types(effects)).toEqual(['flushScale', 'reassert', 'verify'])
      expect(state).toMatchObject({ rotationQueued: false, reassertQueued: false })
    })

    it('DevTools opening clears the queued rotation: its close re-asserts the applied profile', () => {
      const queued = run(frozen(at('phone')), choose('phoneLandscape')).state
      const open = run(queued, { type: 'devTools', open: true }).state
      expect(open.rotationQueued).toBe(false)
      expect(types(run(open, { type: 'frozen', frozen: false }).effects)).toEqual(['flushScale'])
    })

    it('a queued rotation that fell back to width only meanwhile only flushes the scale', () => {
      const queued = run(frozen(at('phone')), choose('phoneLandscape')).state
      const fallen = { ...queued, fallback: 'detached' as const, detachedForLife: true }
      const { state, effects } = run(fallen, { type: 'frozen', frozen: false })
      expect(types(effects)).toEqual(['flushScale'])
      expect(state.rotationQueued).toBe(false)
    })
  })
})
