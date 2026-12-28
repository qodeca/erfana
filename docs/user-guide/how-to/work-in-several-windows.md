<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Work in several windows

Select **File > New Window** (<kbd>⇧⌘N</kbd> / <kbd>Ctrl+Shift+N</kbd>) to open another window. Opening a project that is already open in another window focuses that window instead.

On macOS, the Erfana Dock menu also offers **New Window**. On Windows, select **New Window** from Erfana's taskbar jump list. Both routes open a separate Erfana instance, like **File > New Window**.

Erfana asks before it closes a window with unsaved changes or a busy terminal. Quitting from the app menu, or with **File > Exit** on Windows, asks the same questions.

## Open and close windows

1. Select **File > New Window** or press <kbd>⇧⌘N</kbd> / <kbd>Ctrl+Shift+N</kbd>.
2. Open one project in each window as needed.
3. Close the window.
4. If files have unsaved changes, one question names them. Select **Save**, **Don't save** or **Cancel**.
5. If the terminal you typed in showed activity in the last 20 seconds, Erfana asks about it too. Select **Quit** to stop the terminal and close, or **Cancel** to stay.

![Screenshot of the question about unsaved changes at quit, with its Save, Don't save and Cancel buttons.](../images/several-windows/quit-confirmation.png)

## What happens next / If something goes wrong

**Cancel** in any question keeps the window open and saves nothing. When a file changed on disk while you had unsaved changes to it, Erfana offers **Discard my changes** and **Cancel** only, because saving would overwrite the newer file. If a file cannot be saved, Erfana stays open, names the file and keeps your text in its tab. A crash recovery screen is covered in [troubleshooting](../reference/troubleshooting.md).

## Related

- [The Erfana window](../reference/the-erfana-window.md)
- [Files Erfana keeps](../reference/files-erfana-keeps.md)
