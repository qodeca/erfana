// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode as a tab runs it, for the tests of the selection and its "…"
 * bubble: the real mouse router, the real routing reducer, the pick's real
 * selection and a real outline band over a fake surface.
 */
import { vi } from 'vitest'
import { ACTION_BUBBLE_SIZE_PX } from '../../../../../shared/comments/overlayCore/actionBubble'
import type { BrowserKeyInput } from '../../../../../shared/browser/browserKeys'
import { BrowserMouseRouter, type RoutedMouseInput } from '../../input/browserMouseRouter'
import type { BrowserTabPickDeps } from '../browserTabPickDeps'
import { OutlineBand, type BandStrip } from '../pickBand'
import { pickHarness, settle, type PickHarness } from './pickHarness'

/** On `button#save` (20–120, 20–50) but outside `span#label` (30–70, 25–45). */
export const ON_BUTTON = { x: 25, y: 22 }
/** On `span#label`, the button's child. */
export const ON_LABEL = { x: 35, y: 30 }
/** The button's top-right corner would clip above the view, so its bubble sits outside the bottom-right one. */
export const BUTTON_BUBBLE = { x: 124, y: 54, width: ACTION_BUBBLE_SIZE_PX, height: ACTION_BUBBLE_SIZE_PX }

export interface SelectRig {
  readonly h: PickHarness
  readonly band: OutlineBand
  readonly draws: BandStrip[][]
  readonly prevented: string[]
}

export function selectRig(options: { deviceFrozen?: (frozen: boolean) => void; heldInPage?: boolean; watchZoom?: BrowserTabPickDeps['watchZoom']; mac?: boolean } = {}): SelectRig {
  const draws: BandStrip[][] = []
  const surface = { draw: vi.fn((_bounds: unknown, strips: readonly BandStrip[]) => void draws.push([...strips])), hide: vi.fn(), destroy: vi.fn() }
  const band = new OutlineBand({ open: () => surface, placement: () => ({ clip: { x: 0, y: 0, width: 800, height: 600 }, view: { x: 0, y: 0, width: 800, height: 600 }, zoom: 1 }) })
  const h = pickHarness({ band, deviceFrozen: options.deviceFrozen, heldInPage: options.heldInPage, watchZoom: options.watchZoom })
  const prevented: string[] = []
  const router = new BrowserMouseRouter({
    state: () => h.state(),
    dispatch: (event) => h.routing.dispatch(event),
    now: () => h.clock.now(),
    doubleClickMs: 500,
    mac: options.mac,
    focusPage: () => undefined,
    selection: () => h.pick.selection,
    clickPoint: () => h.pick.pointers,
    selected: () => h.pick.selected
  })
  // Ahead of the pick's own listener, as in a tab: the router decides before the pick records the event.
  h.contents.prependListener('before-mouse-event', (_event: unknown, mouse: RoutedMouseInput) =>
    router.handle({ preventDefault: () => void prevented.push(`${mouse.type}:${mouse.button ?? ''}`) }, mouse)
  )
  h.contents.on('before-input-event', (_event: unknown, input: BrowserKeyInput) => router.key(input))
  return { h, band, draws, prevented }
}

export async function selectModeOn(h: PickHarness): Promise<void> {
  h.routing.dispatch({ type: 'pickButton' })
  await settle()
}

export async function click(h: PickHarness, at: { x: number; y: number }, button = 'left', modifiers?: readonly string[]): Promise<void> {
  h.contents.mouse('mouseDown', at.x, at.y, button, modifiers)
  h.contents.mouse('mouseUp', at.x, at.y, button, modifiers)
  await settle()
}
