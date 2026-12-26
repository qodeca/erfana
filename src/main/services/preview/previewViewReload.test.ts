// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** View > Reload picks the page the reader means, or none (`previewViewReload.ts`). */
import { describe, expect, it, vi } from 'vitest'

import { createPreviewViewReload } from './previewViewReload'

const view = (state: { focused?: boolean; drawn?: boolean; panelId?: string } = {}) => ({
  panelId: state.panelId ?? 'panel',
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

  it("reloads the active tab's page although it is not drawn: it failed, hangs or was deleted", () => {
    const failed = view({ panelId: 'active' })
    const behind = view({ panelId: 'behind' })
    expect(reloadShown({ view: behind, windowId: 1 }, { view: failed, windowId: 1 })(1, true, 'active')).toBe(true)
    expect(failed.reload).toHaveBeenCalledExactlyOnceWith(true)
    expect(behind.reload).not.toHaveBeenCalled()
  })

  it.each([
    ['no page: Run HTML files is off, or it never opened', []],
    ['its file previewed in another window', [{ view: view({ panelId: 'active', drawn: true }), windowId: 2 }]],
    ['a page of another tab still drawn', [{ view: view({ panelId: 'behind', drawn: true }), windowId: 1 }]]
  ])('an active preview tab with %s: nothing reloads, the window neither', (_name, entries) => {
    expect(reloadShown(...entries)(1, false, 'active')).toBe(true)
    for (const entry of entries) expect(entry.view.reload).not.toHaveBeenCalled()
  })

  it('answers false with no preview at all', () => {
    expect(reloadShown()(1, false)).toBe(false)
  })
})
