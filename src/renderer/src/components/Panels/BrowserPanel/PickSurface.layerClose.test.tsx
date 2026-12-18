// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Why the Select menu closed, as `PickSurface` tells the pick (#530): the menu layer's 'outside' and 'blur' are
 * focus that went elsewhere or a press on the live page, passed on as 'clickOutside' so the pick can tell whether
 * one of Erfana's controls took focus; Esc, Tab and the DOM menu's close (no reason) stay 'esc'. Split from
 * `PickSurface.test.tsx`: the menu is replaced here to call its close with each reason.
 */
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { DismissReason } from '../../../../../shared/ipc/menu-layer-schema'

const menu = vi.hoisted(() => ({ onClose: null as ((reason?: DismissReason) => void) | null }))
// Only the menu is replaced; the module's other exports (its action list, the selection's name) stay real.
vi.mock('./SelectMenu', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./SelectMenu')>()),
  SelectMenu: (props: { onClose: (reason?: DismissReason) => void }) => {
    menu.onClose = props.onClose
    return null
  }
}))
vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import { IDLE_PICK, type HeldCapture } from '../../../stores/useBrowserPickStore'
import { PickSurface } from './PickSurface'
import type { BrowserPick } from './useBrowserPick'

const CAPTURE: HeldCapture = {
  captureId: 'a'.repeat(32),
  summary: { name: 'button.cta', size: '176 × 32', ancestors: ['html', 'button.cta'], box: { x: 10, y: 20, width: 176, height: 32 }, atTop: false, atStart: true, gone: false, changedAfterPick: false },
  changedAt: null,
  afterNavigation: null,
  pickPoint: null,
  still: { data: new Uint8Array(4), width: 1, height: 1 }
}

function pick(): BrowserPick {
  return {
    tabId: 'browser-tab-1',
    tab: { ...IDLE_PICK, on: true, capture: CAPTURE },
    surface: 'menu',
    dialogAction: null,
    busy: null,
    lastCapture: null,
    sent: null,
    togglePick: vi.fn(),
    close: vi.fn(),
    choose: vi.fn(),
    sendFromDialog: vi.fn(async () => null),
    openCapture: vi.fn(),
    commentOpen: false,
    openComment: vi.fn(),
    saveComment: vi.fn(async () => ({ ok: true as const, threadKey: null })),
    commentSaved: vi.fn(),
    openCommentSource: vi.fn()
  }
}

describe('PickSurface – the Select menu\'s close reason (#530)', () => {
  it.each<[DismissReason | undefined, string]>([
    ['outside', 'clickOutside'],
    ['blur', 'clickOutside'],
    ['escape', 'esc'],
    ['tab', 'esc'],
    [undefined, 'esc']
  ])('the menu closing for %s closes the pick with %s', (reason, expected) => {
    const value = pick()
    render(<PickSurface pick={value} image={null} zoomPercent={100} pageOrigin={() => null} visible pageUrl="https://example.test/" />)
    expect(menu.onClose).not.toBeNull()
    menu.onClose?.(reason)
    expect(value.close).toHaveBeenCalledWith(expected)
  })
})
