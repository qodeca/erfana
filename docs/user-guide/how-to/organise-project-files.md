<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Organise project files

Use the project tree to create, move, rename, import, or delete files.

**Before you start:** open a project and select the destination folder.

## Manage files

1. Use the tree toolbar buttons **Create new markdown file**, **Create new folder**, **Import a file**, and **Refresh**. New files and folders go into the selected folder, or the project root if none is selected.
2. Right-click a file or folder for **Cut**, **Copy**, **Rename**, **Delete**, and **Reveal in Finder** (Windows: **Reveal in Explorer**; Linux: **Reveal in File Manager**). **Paste** appears on folders and files when the clipboard has items; on a file it pastes into that file's folder. To delete the focused file or folder from the keyboard, press <kbd>Delete</kbd> (macOS: <kbd>⌘⌫</kbd>); Erfana asks first.
3. Drag a file to a folder to move it. For a Finder or File Explorer drop, choose **Move**, **Copy**, or **Import** (shown only when a dropped file can be imported). **Move** asks once more, in a box that names the files, because the originals are removed from their folders; **Cancel** moves none of them.
4. Add at most 100 files at a time. A larger drop is refused with **Too many files** before you are asked how to add it.

![Screenshot of the project tree with git badges.](../images/organise-files/tree.png)
![Screenshot of the folder context menu.](../images/organise-files/folder-menu.png)
![Screenshot of filter options with Markdown only selected.](../images/organise-files/filter.png)
![Screenshot of the Create New File dialog.](../images/organise-files/new-file-dialog.png)
![Screenshot of the File already exists dialog.](../images/organise-files/name-clash.png)
![Screenshot of the Delete File confirmation dialog.](../images/organise-files/delete-confirm.png)

## What happens next / If something goes wrong

**Delete** moves the item to the Recycle Bin (macOS: Trash; Linux: the trash), so you can restore it from there. If it cannot go there – on a network drive or a WSL path, for example – Erfana asks again, and **Delete permanently** removes it for good. If the item is in use – a file open in another program, or a folder a terminal is working in – Erfana shows an error asking you to close it, and does not offer to delete it permanently. If a dropped file's name already exists, the **File already exists** box offers **Skip**, **Keep both**, or **Replace**. If you move or paste an item inside the project onto a name that exists, Erfana asks **Cancel** or **Replace**. **Replace** sends the old item to the same place as **Delete** does, so you can restore it; if it cannot go there, nothing is replaced. An open tab follows its file when you rename or move the file in the tree. A name cannot contain `/ \ : * ? " < > |`. Keyboard users can open the same row menu with <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>, or the Menu key – see [keyboard navigation](../reference/project-tree.md#keyboard-navigation).

## Related

- [Project tree reference](../reference/project-tree.md)
- [Menus reference](../reference/menus.md)
