# Validation & Edge Cases

> Rules, constraints, and edge case handling for drag-drop operations

[← Back to Drag-Drop Overview](./README.md)

## Validation & Constraints

### Circular Move Prevention

```typescript
// useDragDropTree.ts – isDescendant
export function isDescendant(possibleDescendant: string, possibleAncestor: string): boolean {
  // isStrictDescendant(parent, child): equal paths return false, and it handles
  // native separators on both platforms (no POSIX-only string math in the renderer)
  return isStrictDescendant(possibleAncestor, possibleDescendant)
}

// useDragDropTree.ts – canMoveItem
if (projection.parentId && isDescendant(projection.parentId, activeId)) {
  return { valid: false, reason: 'Cannot move folder into its own subfolder' }
}
```

**Example**: Cannot drag `/project/docs` into `/project/docs/guides` (circular)

### Name Conflict Detection

**Case-insensitive** comparison for cross-platform compatibility:

```typescript
// file/nameConflict.ts – the real names that conflict; FileService.checkNameConflict asks if there are any
export async function listNameConflicts(folderPath: string, itemName: string): Promise<string[]> {
  try {
    const wanted = itemName.toLowerCase()
    return (await readdir(folderPath)).filter((entry) => entry.toLowerCase() === wanted)
  } catch {
    return []
  }
}
```

**Replace** takes the item under the name it really has on the disk (`pickReplaced`), and the moved item keeps its own name. The new item first moves into the folder under a hidden name (`file/replaceViaTrash.ts`). Then the old item goes to the Trash (Windows: the Recycle Bin), and the new item gets the name. When the old item cannot go to the Trash, the new item goes back and the move is refused. The tree leaves out the hidden names of a running move or Replace; one that a crash left behind (`.erfana-check-old-…`, or `.erfana-check-copy-…` for a half-made copy) is shown from the next start on, so the user can find it (`file/hiddenName.ts`). When several items differ only in letter case, the move is refused.

**Move conflicts**: a pasted cut and a drag both show the "Replace Item" confirm dialog
**Copy conflicts**: Automatic numbering (file.md → file (1).md → file (2).md)

### Project Root Protection

```typescript
// FileService.ts – moveItem (isProjectRoot compares against the session's canonical root)
if (this.isProjectRoot(sourcePath)) {
  throw new Error('Cannot move the project root directory')
}
```

Cannot drag the project root folder itself.

### Validation Summary

| Validation Rule | Check | Error Message |
|----------------|-------|--------------|
| Circular move | `isDescendant(targetPath, sourcePath)` (renderer) | "Cannot move folder into its own subfolder" (main backstop: "Cannot move a folder into its own subfolder") |
| Drop in its own folder | `isSameFolderMove(sourcePath, targetParent)` (renderer, `ProjectTree/dropTarget.ts`) | None – the drop ends quietly, no toast |
| Same location | `sourcePath === targetPath` (main) | "Source and target paths are the same" |
| Root protection | `sourcePath === projectPath` (renderer), `isProjectRoot(sourcePath)` (main) | "Cannot move project root" (renderer toast); "Cannot move the project root directory" (main) |
| Move conflict | `checkNameConflict()` | None – the "Replace Item" dialog asks |
| Copy conflict | `checkNameConflict()` | Auto-numbered name |
| Copy overflow | `copyNumber > MAX_COPY_ATTEMPTS` (1000) | "Cannot create more than 1000 copies with the same name" |

## Edge Cases

### Same-Location Drop

**Problem**: Drag file and drop in same location
**Solution**: Since v0.22.0 the renderer catches this first. Hovering a file lands in that file's folder, so a drop on a sibling file of the dragged item, or on the folder it already sits in, is a no-op: `isSameFolderMove` (`src/renderer/src/components/ProjectTree/dropTarget.ts`) ends the drag quietly, with no move request, no confirm dialog and no toast, and no folder is highlighted while hovering there. Before v0.22.0 such a drop asked to move the item where it already was. Main keeps its own check as a backstop

```typescript
// FileService.ts – moveItem
if (sourcePath === targetPath) {
  throw new Error('Source and target paths are the same')
}
```

### Cross-Filesystem Copy

**Problem**: User copies file across volumes
**Solution**: Direct copy operation (no rename needed)

```typescript
// FileService.ts – copyItem
if (sourceStats.isDirectory()) {
  await cp(sourcePath, targetPath, { recursive: true, preserveTimestamps: true })
} else {
  await copyFile(sourcePath, targetPath)
}
```

A **move** across volumes is stricter (`src/main/services/file/moveEntry.ts`). It copies to a hidden name in the target folder, keeps symbolic links as they are, and gives the copy its real name only when the name is still free. An item that another program puts there meanwhile is not touched: the move is refused and the original stays. One small rest: an **empty** folder that appears in the moment between the check and the rename is replaced on macOS and Linux, and so is a file on a disk without hard links.

### Auto-Numbering Overflow

**Problem**: What if user has `file (999).md` and creates another copy?
**Solution**: Safety limit at `MAX_COPY_ATTEMPTS` (1000, exported from `FileService.ts`)

```typescript
// FileService.ts – copyItem
if (copyNumber > MAX_COPY_ATTEMPTS) {
  throw new Error(`Cannot create more than ${MAX_COPY_ATTEMPTS} copies with the same name`)
}
```

### Directory Not Exists

**Problem**: Target directory deleted during drag operation
**Solution**: `checkNameConflict` returns false if directory unreadable

```typescript
// FileService.ts – checkNameConflict
async checkNameConflict(targetParentPath: string, itemName: string): Promise<boolean> {
  try {
    const entries = await readdir(targetParentPath)
    // ...
  } catch {
    return false  // If directory doesn't exist or can't be read, no conflict
  }
}
```

### Symlink Handling

**Problem**: User drags a symlink
**Solution**: Detect symlinks and handle appropriately

```typescript
// src/main/utils/SymlinkDetector.ts
export class SymlinkDetector {
  async checkPath(filePath: string): Promise<boolean>   // lstat-based; false on error
  checkDirent(entry: Dirent): boolean                    // no I/O – used while reading directories
  toOptionalFlag(isSymlink: boolean): boolean | undefined // true → true, false → undefined (omitted from IPC results)
}
```

`FileService.moveItem` / `copyItem` call `checkPath(sourcePath)` and return `{ path, isSymlink: toOptionalFlag(isSymlink) }`; the renderer uses the flag for its warning toast: "Symlink Moved" after a move, "Link copied as a file" after a copied link to a file, "Symlink Copied" after a copied link to a folder.

**Behavior**:
- Copy: a link to a folder is copied as a link; a link to a file is copied as the file's content (the `file:copyItem` handler in `file-handlers.ts`)
- Move: the link itself is moved (`fs.rename`), and the "Symlink Moved" warning toast says the target stays where it was
- Visual indicator in tree (link icon, `aria-label="Symlink"`)

### Name Sanitization

**Problem**: User attempts to use invalid filename characters
**Solution**: Handled by dialog validation before reaching file operations, then checked again main-side: the request schema's `entryNameField` refuses `/`, `\`, NUL, `.` and `..`, and `FileService` runs `assertValidUserFilename`

See [Dialog System](../architecture.md#dialog-system) for validation details.

### Concurrent Operations

**Problem**: User performs multiple drag operations simultaneously
**Solution**: Watcher pause/resume with reference counting

```typescript
// src/main/utils/PauseController.ts
export class PauseController {
  constructor(options?: { timeoutMs?: number; onTimeout?: () => void })
  pause(): number      // returns the new count
  resume(): boolean    // returns true once the count reaches 0
  isPaused(): boolean
  getCount(): number
  reset(): void
  dispose(): void
}
```

**Behavior**:
- Each operation increments pause count
- Watcher resumes only when count reaches 0
- A safety timeout (`timeoutMs`, restarted on every `pause()`) auto-resumes and calls `onTimeout` if `resume()` never arrives
- Prevents race conditions during nested operations

See [integration.md](./integration.md#watcher-synchronization) for details.

## Error Handling

### File System Errors

Common errors and their handling:

| Error Code | Meaning | Handling |
|-----------|---------|----------|
| `ENOENT` | File not found | Drag: error toast "Item not found" (`formatFileOperationError`); paste: the error message as thrown |
| `EACCES` / `EPERM` | Permission denied | Drag: error toast "Permission denied: cannot move item"; paste: the error message as thrown |
| `EEXIST` | File already exists | Should not happen (conflict check prevents) |
| `EXDEV` | Cross-filesystem move | Automatic fallback to copy+delete |
| `ENOTDIR` | Target is not directory | Refused before `FileService` runs: the handler requires `kind: 'directory'`, and `FileService` throws "Target must be a directory" as a backstop |

### Rollback Strategy

```typescript
// src/main/services/file/moveEntry.ts – cross-filesystem move (copy + delete)
// 1. Records the original, copies it under a hidden name, records both again. The original
//    changed meanwhile, or the copy misses an entry (a disk that ignores letter case): the
//    copy goes, and the error says why. Nothing is moved.
// 2. Gives the copy its name, then deletes the recorded entries of the original one by one
//    (file/entryRecord.ts). It never deletes a file that is new or changed, and it stops at
//    the first entry that stays.
// 3. An entry stayed: file/undoCopy.ts, which always throws:
//    - the original is complete and unchanged: the copy is removed (only what the move made),
//      'Move failed: Could not delete source item. Operation rolled back.'
//    - part of the copy could not be removed: a copy may remain in the new folder
//    - the original is not complete: the copy stays, and the error says where it is
```

`FileService.moveItem` runs `moveEntry`. There is no generic operation stack.

## Testing

Validation and edge cases are covered by:
- **useDragDropTree.test.ts**: Validation logic (46 tests)
- **FileService.moveItem.test.ts**: Move edge cases
- **FileService.copyItem.test.ts** and **FileService.copyItem.limit.test.ts**: Copy edge cases and the `MAX_COPY_ATTEMPTS` cap
- **DirectoryWatcherService.concurrency.test.ts**: Concurrent operations

See [testing.md](./testing.md) for test coverage details.

## Related Files

- **Validation**: [src/renderer/src/hooks/useDragDropTree.ts](../../src/renderer/src/hooks/useDragDropTree.ts)
- **File Operations**: [src/main/services/FileService.ts](../../src/main/services/FileService.ts)
- **Symlink Detection**: [src/main/utils/SymlinkDetector.ts](../../src/main/utils/SymlinkDetector.ts)
- **Undo of a move to another disk**: [src/main/services/file/undoCopy.ts](../../src/main/services/file/undoCopy.ts)
- **Pause Controller**: [src/main/utils/PauseController.ts](../../src/main/utils/PauseController.ts)
