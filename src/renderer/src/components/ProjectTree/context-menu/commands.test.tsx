// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for Context Menu Commands
 *
 * Comprehensive test coverage for all 11 command classes implementing
 * the Command pattern for context menu actions.
 *
 * Commands tested:
 * - CutCommand, CopyCommand
 * - PasteIntoDirectoryCommand
 * - RenameFileCommand, RenameDirectoryCommand
 * - DeleteFileCommand, DeleteDirectoryCommand: deleteCommands.test.ts
 * - NewFileInDirectoryCommand, NewFolderInDirectoryCommand
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import {
  askToReplace,
  CutCommand,
  CopyCommand,
  PasteIntoDirectoryCommand,
  RenameFileCommand,
  RenameDirectoryCommand,
  NewFileInDirectoryCommand,
  NewFolderInDirectoryCommand,
  RevealInFileManagerCommand,
  OpenInBrowserCommand,
  ImportCommand,
  separatorItem
} from './commands'
import { createMockMenuContext, createMockFileNode } from '../__test__/testUtils'
import type { MenuContext, FileNodeDirectory, FileNodeFile } from './types'
import type { Mock } from 'vitest'

describe('Context Menu Commands', () => {
  let ctx: MenuContext

  beforeEach(() => {
    ctx = createMockMenuContext()
  })

  describe('CutCommand', () => {
    it('should construct with correct label and icon', () => {
      const node = createMockFileNode('test.md', 'file')
      const cmd = new CutCommand(ctx, node as FileNodeFile)

      expect(cmd.label).toBe('Cut')
      expect(cmd.icon).toBeDefined()
    })

    it('should call clipboard.cut with correct params', () => {
      const node = createMockFileNode('test.md', 'file')
      const cmd = new CutCommand(ctx, node as FileNodeFile)

      cmd.execute()

      expect(ctx.clipboard.cut).toHaveBeenCalledWith('/test/project/test.md', 'test.md', 'file')
    })

    it('should show info toast with cut message', () => {
      const node = createMockFileNode('test.md', 'file')
      const cmd = new CutCommand(ctx, node as FileNodeFile)

      cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'info',
        title: 'Cut',
        message: '"test.md" ready to move'
      })
    })

    it('should convert to menu item correctly', () => {
      const node = createMockFileNode('test.md', 'file')
      const cmd = new CutCommand(ctx, node as FileNodeFile)
      const menuItem = cmd.toMenuItem()

      expect(menuItem.label).toBe('Cut')
      expect(menuItem.icon).toBeDefined()
      expect(typeof menuItem.execute).toBe('function')
    })

    it('should work with directory nodes', () => {
      const node = createMockFileNode('folder', 'directory')
      const cmd = new CutCommand(ctx, node as FileNodeDirectory)

      cmd.execute()

      expect(ctx.clipboard.cut).toHaveBeenCalledWith('/test/project/folder', 'folder', 'directory')
    })
  })

  describe('CopyCommand', () => {
    it('should construct with correct label and icon', () => {
      const node = createMockFileNode('test.md', 'file')
      const cmd = new CopyCommand(ctx, node as FileNodeFile)

      expect(cmd.label).toBe('Copy')
      expect(cmd.icon).toBeDefined()
    })

    it('should call clipboard.copy with correct params', () => {
      const node = createMockFileNode('test.md', 'file')
      const cmd = new CopyCommand(ctx, node as FileNodeFile)

      cmd.execute()

      expect(ctx.clipboard.copy).toHaveBeenCalledWith('/test/project/test.md', 'test.md', 'file')
    })

    it('should show info toast with copy message', () => {
      const node = createMockFileNode('test.md', 'file')
      const cmd = new CopyCommand(ctx, node as FileNodeFile)

      cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'info',
        title: 'Copied',
        message: '"test.md" ready to paste'
      })
    })

    it('should convert to menu item correctly', () => {
      const node = createMockFileNode('test.md', 'file')
      const cmd = new CopyCommand(ctx, node as FileNodeFile)
      const menuItem = cmd.toMenuItem()

      expect(menuItem.label).toBe('Copy')
      expect(menuItem.icon).toBeDefined()
    })

    it('should work with directory nodes', () => {
      const node = createMockFileNode('folder', 'directory')
      const cmd = new CopyCommand(ctx, node as FileNodeDirectory)

      cmd.execute()

      expect(ctx.clipboard.copy).toHaveBeenCalledWith('/test/project/folder', 'folder', 'directory')
    })
  })

  describe('PasteIntoDirectoryCommand', () => {
    it('should construct with correct label and icon', () => {
      const node = createMockFileNode('target', 'directory')
      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)

      expect(cmd.label).toBe('Paste')
      expect(cmd.icon).toBeDefined()
    })

    it('should check for conflicts when operation is cut', async () => {
      const node = createMockFileNode('target', 'directory')
      ctx.clipboard.itemName = 'file.md'
      ctx.clipboard.itemType = 'file'
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('cut')
      vi.mocked(ctx.api.checkConflict).mockResolvedValue(false)

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.api.checkConflict).toHaveBeenCalledWith({
        targetParentPath: '/test/project/target',
        itemName: 'file.md'
      })
    })

    it('does nothing when a cut item is pasted into the folder it is in', async () => {
      const node = createMockFileNode('target', 'directory')
      ctx.clipboard.itemPath = '/test/project/target/file.md'
      ctx.clipboard.itemName = 'file.md'

      await new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory).execute()

      expect(ctx.api.checkConflict).not.toHaveBeenCalled()
      expect(ctx.dialogs.showConfirm).not.toHaveBeenCalled()
      expect(ctx.clipboard.paste).not.toHaveBeenCalled()
      expect(ctx.toast).not.toHaveBeenCalled()
    })

    it('should not check conflicts when operation is copy', async () => {
      const node = createMockFileNode('target', 'directory')
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('copy')

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.api.checkConflict).not.toHaveBeenCalled()
    })

    it('should show replace confirmation when conflict exists', async () => {
      const node = createMockFileNode('target', 'directory')
      ctx.clipboard.itemName = 'file.md'
      ctx.clipboard.itemType = 'file'
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('cut')
      vi.mocked(ctx.api.checkConflict).mockResolvedValue(true)
      vi.mocked(ctx.dialogs.showConfirm).mockResolvedValue(true)

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.dialogs.showConfirm).toHaveBeenCalledWith({
        title: 'Replace Item',
        message: 'An item named "file.md" already exists in the target folder. Do you want to replace it? The old item goes to the trash.',
        confirmLabel: 'Replace',
        cancelLabel: 'Cancel',
        danger: true
      })
    })

    it('should cancel when user declines replace', async () => {
      const node = createMockFileNode('target', 'directory')
      ctx.clipboard.itemName = 'file.md'
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('cut')
      vi.mocked(ctx.api.checkConflict).mockResolvedValue(true)
      vi.mocked(ctx.dialogs.showConfirm).mockResolvedValue(false)

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.clipboard.paste).not.toHaveBeenCalled()
    })

    it('should set replaceExisting=true when confirmed', async () => {
      const node = createMockFileNode('target', 'directory')
      ctx.clipboard.itemName = 'file.md'
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('cut')
      vi.mocked(ctx.api.checkConflict).mockResolvedValue(true)
      vi.mocked(ctx.dialogs.showConfirm).mockResolvedValue(true)
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: true })

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.clipboard.paste).toHaveBeenCalledWith('/test/project/target', true)
    })

    it('should call clipboard.paste with correct params', async () => {
      const node = createMockFileNode('target', 'directory')
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: true })

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.clipboard.paste).toHaveBeenCalledWith('/test/project/target', false)
    })

    it('should wrap operation with withWatcherPause', async () => {
      const node = createMockFileNode('target', 'directory')
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: true })

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.withWatcherPause).toHaveBeenCalled()
    })

    it('should refresh tree after paste', async () => {
      const node = createMockFileNode('target', 'directory')
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: true })

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.refreshProjectTree).toHaveBeenCalled()
    })

    it('should show success toast for normal paste', async () => {
      const node = createMockFileNode('target', 'directory')
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: true })
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('copy')

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'success',
        title: 'Success',
        message: 'Item copied'
      })
    })

    it('should show warning toast for symlink paste', async () => {
      const node = createMockFileNode('target', 'directory')
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: true, isSymlink: true })
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('cut')

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'warning',
        title: 'Symlink Moved',
        message: expect.stringContaining('Warning: You moved a symbolic link')
      })
    })

    it.each([
      ['win32', 'the Recycle Bin'],
      ['darwin', 'the Trash']
    ])('should say on %s that the replaced item goes to %s', async (platform, place) => {
      const original = (window as { api?: unknown }).api
      ;(window as { api?: unknown }).api = { utils: { getPlatform: () => platform } }
      try {
        vi.mocked(ctx.api.checkConflict).mockResolvedValue(true)
        await askToReplace(ctx, '/test/project/target', { name: 'docs' })
      } finally {
        ;(window as { api?: unknown }).api = original
      }
      expect(ctx.dialogs.showConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining(`The old item goes to ${place}.`) })
      )
    })

    it('should take the open tabs along for a cut, and not for a copy', async () => {
      const node = createMockFileNode('target', 'directory')
      ctx.clipboard.itemPath = '/test/project/file.md'
      await new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory).execute()

      const [oldPath, , newPathOf] = vi.mocked(ctx.moveWithTabs).mock.calls[0]
      expect(oldPath).toBe('/test/project/file.md')
      expect(newPathOf({ success: true, newPath: '/test/project/target/file.md' })).toBe('/test/project/target/file.md')
      expect(newPathOf({ success: false })).toBeUndefined()

      vi.mocked(ctx.moveWithTabs).mockClear()
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('copy')
      await new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory).execute()
      expect(ctx.moveWithTabs).not.toHaveBeenCalled()
    })

    it.each([
      ['file', 'Link copied as a file', 'The copy is a normal file with the same content.'],
      ['directory', 'Symlink Copied', 'You copied a symbolic link.']
    ] as const)('should say what the copy of a link to a %s is', async (itemType, title, words) => {
      const node = createMockFileNode('target', 'directory')
      ctx.clipboard.itemType = itemType
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('copy')
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: true, isSymlink: true })

      await new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory).execute()

      expect(ctx.toast).toHaveBeenCalledExactlyOnceWith({ type: 'warning', title, message: expect.stringContaining(words) })
    })

    it('should include "replaced" in message when replacing', async () => {
      const node = createMockFileNode('target', 'directory')
      ctx.clipboard.itemName = 'file.md'
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('cut')
      vi.mocked(ctx.api.checkConflict).mockResolvedValue(true)
      vi.mocked(ctx.dialogs.showConfirm).mockResolvedValue(true)
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: true })

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'success',
        title: 'Success',
        message: 'Item moved and replaced existing item'
      })
    })

    it('should show error toast on paste failure', async () => {
      const node = createMockFileNode('target', 'directory')
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: false, error: 'Paste failed' })

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'error',
        title: 'Error',
        message: 'Paste failed'
      })
    })

    it('should handle checkConflict errors gracefully', async () => {
      const node = createMockFileNode('target', 'directory')
      ctx.clipboard.itemName = 'file.md'
      vi.mocked(ctx.clipboard.getOperation).mockReturnValue('cut')
      vi.mocked(ctx.api.checkConflict).mockRejectedValue(new Error('Check failed'))
      vi.mocked(ctx.clipboard.paste).mockResolvedValue({ success: true })

      const cmd = new PasteIntoDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      // Should fall through to normal paste
      expect(ctx.clipboard.paste).toHaveBeenCalled()
    })
  })

  describe('RenameFileCommand', () => {
    it('should construct with correct label and icon', () => {
      const node = createMockFileNode('test.md', 'file')
      const cmd = new RenameFileCommand(ctx, node as FileNodeFile)

      expect(cmd.label).toBe('Rename')
      expect(cmd.icon).toBeDefined()
    })

    it('should extract parent path correctly', async () => {
      const node = createMockFileNode('test.md', 'file', '/test/project/folder/test.md')
      vi.mocked(ctx.dialogs.showRename).mockResolvedValue('newname.md')
      vi.mocked(ctx.getSiblingNames).mockReturnValue([])

      const cmd = new RenameFileCommand(ctx, node as FileNodeFile)
      await cmd.execute()

      expect(ctx.dialogs.showRename).toHaveBeenCalledWith(
        expect.objectContaining({
          parentPath: '/test/project/folder'
        })
      )
    })

    it('should call getSiblingNames for duplicates', async () => {
      const node = createMockFileNode('test.md', 'file')
      vi.mocked(ctx.dialogs.showRename).mockResolvedValue('newname.md')

      const cmd = new RenameFileCommand(ctx, node as FileNodeFile)
      await cmd.execute()

      expect(ctx.getSiblingNames).toHaveBeenCalledWith('/test/project/test.md', 'test.md')
    })

    it('should show rename dialog with file params', async () => {
      const node = createMockFileNode('test.md', 'file')
      vi.mocked(ctx.dialogs.showRename).mockResolvedValue('newname.md')
      vi.mocked(ctx.getSiblingNames).mockReturnValue(['other.md'])

      const cmd = new RenameFileCommand(ctx, node as FileNodeFile)
      await cmd.execute()

      expect(ctx.dialogs.showRename).toHaveBeenCalledWith({
        title: 'Rename File',
        message: '',
        currentName: 'test.md',
        itemPath: '/test/project/test.md',
        itemType: 'file',
        parentPath: '/test/project',
        existingNames: ['other.md']
      })
    })

    it('should cancel when user dismisses dialog', async () => {
      const node = createMockFileNode('test.md', 'file')
      vi.mocked(ctx.dialogs.showRename).mockResolvedValue(null)

      const cmd = new RenameFileCommand(ctx, node as FileNodeFile)
      await cmd.execute()

      expect(ctx.api.rename).not.toHaveBeenCalled()
    })

    it('should call api.rename with new name', async () => {
      const node = createMockFileNode('test.md', 'file')
      vi.mocked(ctx.dialogs.showRename).mockResolvedValue('newname.md')

      const cmd = new RenameFileCommand(ctx, node as FileNodeFile)
      await cmd.execute()

      expect(ctx.api.rename).toHaveBeenCalledWith({
        oldPath: '/test/project/test.md',
        newName: 'newname.md'
      })
    })

    it('should show success toast', async () => {
      const node = createMockFileNode('test.md', 'file')
      vi.mocked(ctx.dialogs.showRename).mockResolvedValue('newname.md')

      const cmd = new RenameFileCommand(ctx, node as FileNodeFile)
      await cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'success',
        title: 'Success',
        message: 'Item renamed successfully'
      })
    })

    it('should show error toast on failure', async () => {
      const node = createMockFileNode('test.md', 'file')
      vi.mocked(ctx.dialogs.showRename).mockResolvedValue('newname.md')
      vi.mocked(ctx.api.rename).mockRejectedValue(new Error('Rename failed'))
      vi.mocked(ctx.formatFileOperationError).mockReturnValue('Rename failed')

      const cmd = new RenameFileCommand(ctx, node as FileNodeFile)
      await cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'error',
        title: 'Error',
        message: 'Rename failed'
      })
    })
  })

  describe('RenameDirectoryCommand', () => {
    it('should construct with correct label and icon', () => {
      const node = createMockFileNode('folder', 'directory')
      const cmd = new RenameDirectoryCommand(ctx, node as FileNodeDirectory)

      expect(cmd.label).toBe('Rename')
      expect(cmd.icon).toBeDefined()
    })

    it('should show rename dialog with directory params', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showRename).mockResolvedValue('newfolder')
      vi.mocked(ctx.getSiblingNames).mockReturnValue([])

      const cmd = new RenameDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.dialogs.showRename).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Rename Folder',
          itemType: 'directory'
        })
      )
    })
  })

  describe('NewFileInDirectoryCommand', () => {
    it('should construct with correct label and icon', () => {
      const node = createMockFileNode('folder', 'directory')
      const cmd = new NewFileInDirectoryCommand(ctx, node as FileNodeDirectory)

      expect(cmd.label).toBe('New File')
      expect(cmd.icon).toBeDefined()
    })

    it('should calculate relative path correctly', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFile).mockResolvedValue('file.md')

      const cmd = new NewFileInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.dialogs.showNewFile).toHaveBeenCalledWith(
        expect.objectContaining({
          parentPath: '/folder'
        })
      )
    })

    it('should show new file dialog', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFile).mockResolvedValue('file.md')

      const cmd = new NewFileInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.dialogs.showNewFile).toHaveBeenCalledWith({
        title: 'Create New File',
        message: '',
        parentPath: '/folder',
        inputPlaceholder: 'notes.md'
      })
    })

    it('should cancel when user dismisses dialog', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFile).mockResolvedValue(null)

      const cmd = new NewFileInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.api.createFile).not.toHaveBeenCalled()
    })

    it('should call api.createFile with parent path', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFile).mockResolvedValue('file.md')

      const cmd = new NewFileInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.api.createFile).toHaveBeenCalledWith({
        dirPath: '/test/project/folder',
        name: 'file.md'
      })
    })

    it('should refresh tree after creation', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFile).mockResolvedValue('file.md')

      const cmd = new NewFileInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.refreshProjectTree).toHaveBeenCalled()
    })

    it('should show error toast on failure', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFile).mockResolvedValue('file.md')
      vi.mocked(ctx.api.createFile).mockRejectedValue(new Error('Create failed'))
      vi.mocked(ctx.formatFileOperationError).mockReturnValue('Create failed')

      const cmd = new NewFileInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'error',
        title: 'Error',
        message: 'Create failed'
      })
    })

    it('should wrap operation with withWatcherPause', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFile).mockResolvedValue('file.md')

      const cmd = new NewFileInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.withWatcherPause).toHaveBeenCalled()
    })
  })

  describe('NewFolderInDirectoryCommand', () => {
    it('should construct with correct label and icon', () => {
      const node = createMockFileNode('folder', 'directory')
      const cmd = new NewFolderInDirectoryCommand(ctx, node as FileNodeDirectory)

      expect(cmd.label).toBe('New Folder')
      expect(cmd.icon).toBeDefined()
    })

    it('should calculate relative path correctly', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFolder).mockResolvedValue('subfolder')

      const cmd = new NewFolderInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.dialogs.showNewFolder).toHaveBeenCalledWith(
        expect.objectContaining({
          parentPath: '/folder'
        })
      )
    })

    it('should show new folder dialog', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFolder).mockResolvedValue('subfolder')

      const cmd = new NewFolderInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.dialogs.showNewFolder).toHaveBeenCalledWith({
        title: 'Create New Folder',
        message: '',
        parentPath: '/folder',
        inputPlaceholder: 'docs'
      })
    })

    it('should cancel when user dismisses dialog', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFolder).mockResolvedValue(null)

      const cmd = new NewFolderInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.api.createFolder).not.toHaveBeenCalled()
    })

    it('should call api.createFolder with parent path', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFolder).mockResolvedValue('subfolder')

      const cmd = new NewFolderInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.api.createFolder).toHaveBeenCalledWith({
        dirPath: '/test/project/folder',
        name: 'subfolder'
      })
    })

    it('should refresh tree after creation', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFolder).mockResolvedValue('subfolder')

      const cmd = new NewFolderInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.refreshProjectTree).toHaveBeenCalled()
    })

    it('should show error toast on failure', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFolder).mockResolvedValue('subfolder')
      vi.mocked(ctx.api.createFolder).mockRejectedValue(new Error('Create failed'))
      vi.mocked(ctx.formatFileOperationError).mockReturnValue('Create failed')

      const cmd = new NewFolderInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.toast).toHaveBeenCalledWith({
        type: 'error',
        title: 'Error',
        message: 'Create failed'
      })
    })

    it('should wrap operation with withWatcherPause', async () => {
      const node = createMockFileNode('folder', 'directory')
      vi.mocked(ctx.dialogs.showNewFolder).mockResolvedValue('subfolder')

      const cmd = new NewFolderInDirectoryCommand(ctx, node as FileNodeDirectory)
      await cmd.execute()

      expect(ctx.withWatcherPause).toHaveBeenCalled()
    })
  })

  describe('separatorItem', () => {
    it('should create separator with empty label', () => {
      const item = separatorItem()

      expect(item.label).toBe('')
    })

    it('should have separator=true flag', () => {
      const item = separatorItem()

      expect(item.separator).toBe(true)
    })

    it('should have no-op execute function', () => {
      const item = separatorItem()

      expect(typeof item.execute).toBe('function')
      expect(() => item.execute()).not.toThrow()
    })
  })
})

describe('RevealInFileManagerCommand', () => {
  let ctx: MenuContext

  beforeEach(() => {
    ctx = createMockMenuContext()
  })

  it('reveals the node path and shows no toast on success', async () => {
    const node = createMockFileNode('test.md', 'file')
    ;(ctx.api.revealInFileManager as Mock).mockResolvedValue('')

    await new RevealInFileManagerCommand(ctx, node).execute()

    expect(ctx.api.revealInFileManager).toHaveBeenCalledWith({ filePath: '/test/project/test.md' })
    expect(ctx.toast).not.toHaveBeenCalled()
  })

  it('shows an error toast when reveal fails', async () => {
    const node = createMockFileNode('gone.md', 'file')
    ;(ctx.api.revealInFileManager as Mock).mockResolvedValue('Item no longer exists on disk')

    await new RevealInFileManagerCommand(ctx, node).execute()

    expect(ctx.toast).toHaveBeenCalledWith({
      type: 'error',
      title: 'Reveal failed',
      message: 'Item no longer exists on disk'
    })
  })
})

describe('OpenInBrowserCommand (#124)', () => {
  it('is labelled "Open in default browser", with no ellipsis, and has an icon', () => {
    const ctx = createMockMenuContext({ openInBrowser: vi.fn() })
    const cmd = new OpenInBrowserCommand(ctx, createMockFileNode('page.html', 'file'))

    expect(cmd.label).toBe('Open in default browser')
    expect(cmd.icon).toBeDefined()
  })

  it('hands the node path to the injected action and returns its promise', async () => {
    let settled = false
    const openInBrowser = vi.fn(async () => {
      settled = true
    })
    const ctx = createMockMenuContext({ openInBrowser })
    const node = createMockFileNode('page.html', 'file', '/proj/site/page.html')

    await new OpenInBrowserCommand(ctx, node).toMenuItem().execute()

    expect(openInBrowser).toHaveBeenCalledWith('/proj/site/page.html')
    expect(settled).toBe(true)
    // The action raises its own toasts; the menu's toast is never used.
    expect(ctx.toast).not.toHaveBeenCalled()
  })

  it('does nothing when the action is not wired', () => {
    const ctx = createMockMenuContext()
    const cmd = new OpenInBrowserCommand(ctx, createMockFileNode('page.html', 'file'))

    expect(cmd.execute()).toBeUndefined()
  })
})

describe('ImportCommand', () => {
  // #452: Import draws file-input everywhere – toolbar, Welcome panel and this
  // menu – never the upload-looking file-up the issue complained about
  it('draws the file-input icon, not file-up', () => {
    const node = createMockFileNode('docs', 'directory') as FileNodeDirectory
    const cmd = new ImportCommand(createMockMenuContext(), node, vi.fn(async () => null))
    const { container } = render(<>{cmd.toMenuItem().icon}</>)

    expect(cmd.label).toBe('Import...')
    expect([...(container.querySelector('svg')?.classList ?? [])].filter((c) => c !== 'lucide')).toEqual([
      'lucide-file-input'
    ])
  })
})
