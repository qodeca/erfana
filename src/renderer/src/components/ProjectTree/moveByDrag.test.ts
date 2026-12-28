// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The move that ends a drag in the tree: the question, the open tabs and the message. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockMenuContext } from './__test__/testUtils'
import type { MenuContext } from './context-menu/types'
import { moveByDrag } from './moveByDrag'

describe('moveByDrag', () => {
  const item = { path: '/p/a.md', type: 'file' as const }
  let ctx: MenuContext

  beforeEach(() => {
    ctx = createMockMenuContext()
    vi.mocked(ctx.api.moveItem).mockResolvedValue({ path: '/p/docs/a.md' })
  })

  it('moves the item and takes its open tabs along', async () => {
    await moveByDrag(ctx, item, '/p/docs')

    expect(ctx.api.moveItem).toHaveBeenCalledExactlyOnceWith({ sourcePath: '/p/a.md', targetParentPath: '/p/docs' })
    const [oldPath, , newPathOf] = vi.mocked(ctx.moveWithTabs).mock.calls[0]
    expect(oldPath).toBe('/p/a.md')
    expect(newPathOf({ path: '/p/docs/a.md' })).toBe('/p/docs/a.md')
    expect(ctx.toast).toHaveBeenCalledWith({ type: 'success', title: 'Success', message: 'Item moved successfully' })
  })

  it('replaces only after a yes', async () => {
    vi.mocked(ctx.api.checkConflict).mockResolvedValue(true)
    await moveByDrag(ctx, item, '/p/docs')
    expect(ctx.api.moveItem).toHaveBeenCalledWith(expect.objectContaining({ replaceExisting: true }))

    vi.mocked(ctx.api.moveItem).mockClear()
    vi.mocked(ctx.dialogs.showConfirm).mockResolvedValue(false)
    await moveByDrag(ctx, item, '/p/docs')
    expect(ctx.api.moveItem).not.toHaveBeenCalled()
  })

  it('says why a move failed', async () => {
    vi.mocked(ctx.api.moveItem).mockRejectedValue(new Error('in use'))
    await moveByDrag(ctx, item, '/p/docs')
    expect(ctx.toast).toHaveBeenCalledExactlyOnceWith({ type: 'error', title: 'Error', message: 'Error: in use' })
  })
})
