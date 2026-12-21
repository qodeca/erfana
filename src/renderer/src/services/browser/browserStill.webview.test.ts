// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The still path on the `<webview>` engine (engine plan A7): the page is DOM under every Erfana surface, so
 * no picture is taken, shown or held, and the page is never covered.
 */
import { describe, expect, it, vi } from 'vitest'
import type { StillResponse } from '../../../../shared/ipc/browser-tab-pick-schema'
import { createBrowserStill, type BrowserStillDeps } from './browserStill'

const TAB = 'browser-tab-1'
const BITMAP = { data: new Uint8Array(16), width: 2, height: 2 }
const OK: StillResponse = { still: BITMAP.data, width: 2, height: 2 }

function setup(pagesInDom: boolean) {
  const deps: BrowserStillDeps = {
    capture: vi.fn(async () => OK),
    nextFrame: vi.fn(async () => undefined),
    panelOf: vi.fn(() => ({ panelId: 'browser-panel-1', live: true })),
    setImage: vi.fn(),
    setCover: vi.fn(),
    whenShown: vi.fn(() => () => undefined),
    pagesInDom: () => pagesInDom
  }
  return { still: createBrowserStill(deps), deps }
}

describe('browserStill on DOM pages (engine plan A7)', () => {
  it('answers a hold false at once and takes no picture', async () => {
    const { still, deps } = setup(true)
    expect(await still.hold(TAB, 'width')).toBe(false)
    expect(deps.capture).not.toHaveBeenCalled()
    expect(deps.setImage).not.toHaveBeenCalled()
    expect(deps.setCover).not.toHaveBeenCalled()
    expect(still.holds(TAB, 'width')).toBe(false)
  })

  it('shows no pick capture and never covers the page', async () => {
    const { still, deps } = setup(true)
    expect(await still.showPick(TAB, 'pick', BITMAP)).toBe(false)
    expect(deps.setImage).not.toHaveBeenCalled()
    expect(deps.setCover).not.toHaveBeenCalled()
    // A release of a holder never taken changes nothing.
    still.release(TAB, 'pick')
    expect(deps.whenShown).not.toHaveBeenCalled()
  })

  it('still takes and shows the picture on native pages (the stock engine is unchanged)', async () => {
    const { still, deps } = setup(false)
    expect(await still.hold(TAB, 'width')).toBe(true)
    expect(deps.capture).toHaveBeenCalledWith(TAB)
    expect(deps.setCover).toHaveBeenCalledWith('browser-panel-1', true)
  })
})
