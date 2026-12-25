// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** View > Reload picks the page the reader means, or none (`previewViewReload.ts`). */
import { describe, expect, it, vi } from 'vitest'

import { createPreviewViewReload } from './previewViewReload'

const view = (state: { focused?: boolean; drawn?: boolean } = {}) => ({
  isFocused: () => state.focused === true,
  isDrawn: () => state.drawn === true,
  reload: vi.fn()
})

const reloadShown = (...entries: Array<{ view: ReturnType<typeof view>; windowId: number }>) =>
  createPreviewViewReload({ registry: { all: () => entries } })

describe('createPreviewViewReload', () => {
  it.each([true, false])('reloads the page drawn in the window, passing the cache choice on (%s)', ignoreCache => {
    const shown = view({ drawn: true })
    const behind = view()
    expect(reloadShown({ view: behind, windowId: 1 }, { view: shown, windowId: 1 })(1, ignoreCache)).toBe(true)
    expect(shown.reload).toHaveBeenCalledExactlyOnceWith(ignoreCache)
    expect(behind.reload).not.toHaveBeenCalled()
  })

  it('prefers the focused page: a dialog may hide it, but the key was pressed in it', () => {
    const focused = view({ focused: true })
    const drawn = view({ drawn: true })
    expect(reloadShown({ view: drawn, windowId: 1 }, { view: focused, windowId: 1 })(1, false)).toBe(true)
    expect(focused.reload).toHaveBeenCalledTimes(1)
    expect(drawn.reload).not.toHaveBeenCalled()
  })

  it('takes nothing when every preview is behind another tab, so the menu can act on the window', () => {
    const behind = view()
    expect(reloadShown({ view: behind, windowId: 1 })(1, false)).toBe(false)
    expect(behind.reload).not.toHaveBeenCalled()
  })

  it("never reloads another window's page", () => {
    const other = view({ focused: true, drawn: true })
    expect(reloadShown({ view: other, windowId: 2 })(1, false)).toBe(false)
    expect(other.reload).not.toHaveBeenCalled()
  })

  it('answers false with no preview at all', () => {
    expect(reloadShown()(1, false)).toBe(false)
  })
})
