// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The move that ends a drag inside the project tree: the same question as a
 * pasted cut when the name is taken, then the move, and what became of it.
 */
import { getBasename } from '../../utils/fileUtils'
import { logger } from '../../utils/logger'
import { askToReplace } from './context-menu/commands'
import type { FileNode, MenuContext } from './context-menu/types'

/**
 * @param item - The dragged item, already checked by the drop's own rules
 * @param targetFolder - The folder it was dropped into
 */
export async function moveByDrag(
  ctx: MenuContext,
  item: { path: string; type: FileNode['type'] | null },
  targetFolder: string
): Promise<void> {
  const answer = await askToReplace(ctx, targetFolder, { name: getBasename(item.path) })
  if (answer === 'cancel') return
  const replaces = answer === 'replace'

  try {
    const result = await ctx.withWatcherPause(async () => {
      const move = (): ReturnType<typeof ctx.api.moveItem> =>
        ctx.api.moveItem({
          sourcePath: item.path,
          targetParentPath: targetFolder,
          ...(replaces ? { replaceExisting: true } : {})
        })
      const moved = await ctx.moveWithTabs(item.path, move, ({ path }) => path)
      logger.info('Move completed', { path: moved.path })
      await ctx.refreshProjectTree()
      return moved
    })

    // Outside the watcher pause
    ctx.onGitRefresh?.()

    if (result.isSymlink) {
      ctx.toast({
        title: 'Symlink Moved',
        message: 'Warning: You moved a symbolic link. The target file remains at its original location.',
        type: 'warning'
      })
    } else {
      ctx.toast({
        title: 'Success',
        message: replaces ? 'Item moved and replaced existing item' : 'Item moved successfully',
        type: 'success'
      })
    }
  } catch (err) {
    ctx.toast({ title: 'Error', message: ctx.formatFileOperationError(err, 'move'), type: 'error' })
    logger.error('Error moving item', err instanceof Error ? err : undefined)
  }
}
