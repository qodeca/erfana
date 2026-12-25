<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Manual tests: app, windows and projects

Cases for the window, projects, tabs, messages, app menus, dialogs and the window-wide keys. The rules and the columns are in the [README](./README.md). The files are in [Test data](#test-data).

**Keep a tab unsaved.** Autosave writes after 2 seconds, so an edit does not stay unsaved. Use one of these ways:

- **Way A (deleted file):** open the file, select **Editor Only**, run `rm` on the file in a terminal outside Erfana, wait for **(deleted)** on the tab, then type a word. Autosave waits while the file is gone.
- **Way B (conflict):** do way A, then make the file again with other text: `echo "from disk" > <file>`. The notice with **Reload from Disk** and **Keep My Version** shows. Do not select a button.

## APP-S1 – Start and use the Home tab

**Start:** the app is started, no project is open, and `proj-a` and `proj-b` are not in the recent list. **Covers:** APP-01, APP-02, APP-03, APP-18.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| APP-S1.1 | 2 | Agent | Look at the window. | It shows **Welcome to ERFANA v** with the version from `package.json`, **Open a project folder to start editing** and **Open project** |
| APP-S1.2 | 1 | Agent | Select **Open project**. Choose `proj-a` in the system dialog. | The tree shows the files of `proj-a`, and the message **Project Opened** shows its path |
| APP-S1.3 | 2 | Agent | Select **Open project** (or **Change project**). Press **Cancel** in the system dialog. | Nothing changes: the same project, or no project, is open. There is no error message |
| APP-S1.4 | 2 | Agent | With `proj-a` open, select the house icon tab (tooltip **Home**). | The button now says **Change project**, and **Import...** is beside it |
| APP-S1.5 | 2 | Agent | Open six different folders one after the other. Go to **Home**. | **Recent Projects** lists five projects, the newest first. The first folder is not in the list |
| APP-S1.6 | 2 | Agent | Close the project. Select a recent project row with the mouse. | That project opens |
| APP-S1.7 | 2 | Agent | On **Home**, select the remove button of `proj-b` (tooltip **Remove from recent projects**). | The row goes away and **Project Removed** shows. The project does not open |
| APP-S1.8 | 1 | Agent | After APP-S1.7, look at the folder `proj-b` on the disk. | The folder and all its files are still there |
| APP-S1.9 | 2 | Agent | Open `proj-gone`, close it, rename its folder on the disk, then select it in the recent list. | **Failed to Open Project** says that the project no longer exists at this location, and the row goes away |
| APP-S1.10 | 2 | Agent | With three recent projects, press <kbd>Tab</kbd> until a row has focus. Press <kbd>↓</kbd>, <kbd>End</kbd>, <kbd>Home</kbd>, <kbd>↑</kbd>. | Focus goes to the next row, the last row, the first row, and then stays on the first row |
| APP-S1.11 | 2 | Agent | With a row focused, press <kbd>Enter</kbd>. Close the project. Focus another row and press <kbd>Space</kbd>. | Each key opens the project of the focused row |
| APP-S1.12 | 3 | Agent | Focus the last row. Press <kbd>Tab</kbd> to reach its remove button and press <kbd>Enter</kbd>. | The row goes away and focus is on a row that is left, not lost |
| APP-S1.13 | 3 | Agent | Quit and start the app again. | The welcome view shows. No project opens by itself, and the recent list is the same as before |
| APP-S1.14 | 3 | Person | Install an older release and use it for some minutes while a newer one is on GitHub Releases. | The app does not download or install the new version by itself |

## APP-S2 – Change and close a project without losing work

**Start:** `proj-a` is open with `one.md` and `two.md` in two tabs, both in **Editor Only**. Wait 20 seconds after the last key in the terminal before each case, unless the case says otherwise. **Covers:** APP-04, APP-20.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| APP-S2.1 | 1 | Agent | Type `switch-save` at the end of `one.md`. At once select **Change project** in the project header and choose `proj-b`. | `proj-b` opens without a question, and `one.md` on the disk contains `switch-save` |
| APP-S2.2 | 1 | Agent | Type `close-save` at the end of `two.md`. At once select **Close project**. | The welcome view shows, and `two.md` on the disk contains `close-save` |
| APP-S2.3 | 1 | Agent | Keep `one.md` unsaved with way B. Select **Close project**. | The **Unsaved Changes** dialog says **1 tab could not be saved. Discard and close project?** and has **Cancel** and **Close Anyway** |
| APP-S2.4 | 1 | Agent | In the dialog of APP-S2.3 press <kbd>Enter</kbd> at once. | The dialog closes and `proj-a` stays open with the unsaved text in `one.md` |
| APP-S2.5 | 1 | Agent | Keep `one.md` unsaved with way B. Select **Change project** and then **Switch Anyway**. Choose `proj-b`. | `proj-b` opens, and `one.md` on the disk still has only `from disk` |
| APP-S2.6 | 1 | Agent | Keep `one.md` unsaved with way B. Select **Change project**, **Switch Anyway**, then press **Cancel** in the system dialog. | `proj-a` stays open and the unsaved text is still in the tab |
| APP-S2.7 | 1 | Agent | After APP-S2.6, select **Keep My Version** and type one more word. Wait 3 seconds. | `one.md` on the disk has your text: editing and autosave work again after the cancel |
| APP-S2.8 | 2 | Agent | Type `ls` and <kbd>Enter</kbd> in the terminal. Within 20 seconds select **Close project**. | The **Active Terminal Session** dialog says **Terminal shows recent activity. Stop it and close project?** |
| APP-S2.9 | 2 | Agent | In the dialog of APP-S2.8 select **Cancel**. | The project stays open and the terminal still accepts a command |
| APP-S2.10 | 2 | Agent | Open two files, then change to `proj-b`. | No tab of `proj-a` is left. Only the **Home** tab stays |
| APP-S2.11 | 3 | Agent | Close the project. | **Project Closed** shows, and the project header says **No project open** |
| APP-S2.12 | 1 | Agent | With `proj-gone` open, delete its folder on the disk. | **Project Deleted** says **Project folder no longer exists**, and the app goes back to the state with no project |

## APP-S3 – Folders that cannot be a project

**Start:** no project is open. **Covers:** APP-21.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| APP-S3.1 | 1 | Agent | Select **Open project** and choose the top of the disk (`/` on macOS, `C:\` on Windows). | **Failed to Open Project** says that the top of a drive, volume or network share cannot be opened. No project opens |
| APP-S3.2 | 1 | Agent | Open `.ssh` in your home folder. In the macOS dialog press <kbd>⇧⌘G</kbd> to type the path. Do not open a file in it. | The app refuses the folder and says that system or sensitive directories cannot be opened |
| APP-S3.3 | 1 | Agent | Open a system folder: `/System` on macOS, `C:\Windows` on Windows. | The app refuses the folder with a message in plain words |
| APP-S3.4 | 1 | Agent | Open the link `link-to-ssh`. | The app refuses it: a link to a refused folder is refused too |
| APP-S3.5 | 2 | Person | Open the top of a network share, then a folder inside that share. | The top is refused, and the folder inside opens |
| APP-S3.6 | 2 | Agent | With `proj-a` open, choose the top of the disk with **Change project**. | The message shows, and `proj-a` stays open with its tree |

## APP-S4 – Activity bars and layout

**Start:** `proj-a` is open. **Covers:** APP-05, APP-06, APP-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| APP-S4.1 | 2 | Agent | Look at the left bar. Point at each icon. | It has **Project** (with its shortcut) and **Settings**. There is no Search icon |
| APP-S4.2 | 2 | Agent | Select the **Project** icon two times. | The project panel hides, then shows again |
| APP-S4.3 | 2 | Agent | Select the **Settings** icon. | The settings open |
| APP-S4.4 | 2 | Agent | Close the project. Look at the right bar. | There is no **Terminal** icon and no terminal panel |
| APP-S4.5 | 2 | Agent | Open `proj-a`. | The terminal panel opens by itself, and its prompt is in the project folder |
| APP-S4.6 | 2 | Agent | Hide the terminal with its icon. Open three files. | The terminal stays hidden |
| APP-S4.7 | 2 | Agent | With the terminal hidden, change to `proj-b`. | The terminal opens again for the new project |
| APP-S4.8 | 3 | Agent | Drag the edge of the project panel to make it wider. Quit, start and open the project again. | The panel has the wider size |
| APP-S4.9 | 3 | Agent | Press <kbd>Tab</kbd> until the **Project** icon has focus. Press <kbd>Enter</kbd>, then <kbd>Space</kbd>. | The panel hides, then shows |
| APP-S4.10 | 3 | Agent | Drag the project panel to its smallest size. | No button of the project header is cut off: the ones that do not fit are in the **More actions** (…) menu |

## APP-S5 – Several windows

**Start:** a packaged build is installed. `proj-a` is open in window 1. **Covers:** APP-08, APP-09, APP-10, MENU-02, KEY-23.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| APP-S5.1 | 2 | Agent | Select **File > New Window**. | A second Erfana window opens on the welcome view. Window 1 does not change |
| APP-S5.2 | 2 | Agent | Press <kbd>⇧⌘N</kbd> / <kbd>Ctrl+Shift+N</kbd>. | One more window opens |
| APP-S5.3 | 1 | Agent | In window 2 open `proj-a`. | Window 1 comes to the front. Window 2 does not open the project |
| APP-S5.4 | 2 | Agent | In window 2 open `proj-b`. Make `w2.md` there. | The file is in `proj-b` only. Window 1 still shows `proj-a` |
| APP-S5.5 | 1 | Agent | Close window 2 (`proj-b`). Type in a file in window 1 and wait 3 seconds. | Window 1 works and saves: the windows do not depend on each other |
| APP-S5.6 | 2 | Agent | Close window 1. Open `proj-a` in a new window. | The project opens: the closed window did not leave it locked |
| APP-S5.7 | 1 | Person | Force quit the window that has `proj-a` (Activity Monitor or Task Manager). Start the app and open `proj-a`. | The project opens |
| APP-S5.8 | 2 | Mac | Right-click the Erfana icon in the Dock. Select **New Window**. | A new window opens |
| APP-S5.9 | 2 | Win | Right-click the Erfana icon in the taskbar. Select **New Window** in the jump list. | A new window opens |

## APP-S6 – Close the window and quit

**Start:** `proj-a` is open. The terminal was quiet for 20 seconds. **Covers:** APP-11, KEY-25, MENU-01, MENU-02.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| APP-S6.1 | 2 | Agent | With all files saved, close the window with its close control. | The app quits without a question |
| APP-S6.2 | 1 | Agent | Keep `one.md` unsaved with way A. Close the window with its close control. | The dialog **Unsaved changes** says **You have unsaved changes. Discard and quit?** and has **Cancel** and **Quit** |
| APP-S6.3 | 1 | Agent | In the dialog of APP-S6.2 press <kbd>Enter</kbd> at once. | The window stays open and the text is still in the tab |
| APP-S6.4 | 1 | Agent | After APP-S6.3, close the window again. | The same question shows again |
| APP-S6.5 | 2 | Agent | Run `ls` in the terminal and close the window within 20 seconds. | The dialog **Active terminal session** says **Terminal shows recent activity. Stop it and quit?** |
| APP-S6.6 | 2 | Agent | Keep `one.md` unsaved with way A, run `ls` in the terminal and close the window within 20 seconds. | The dialog title is **Unsaved changes and active terminal** |
| APP-S6.7 | 2 | Agent | In the dialog of APP-S6.6 select **Quit**. | The app quits, and `one.md` is not made again on the disk |
| APP-S6.8 | 1 | Agent | Type a word in `two.md`, wait 3 seconds, then quit with <kbd>⌘Q</kbd> or **File > Exit** (Windows). | The app quits without a question, and the word is on the disk |
| APP-S6.9 | 1 | Agent | Type a long line in `two.md` and quit at once with <kbd>⌘Q</kbd> or **File > Exit**. Open the file in another program. | The file is whole: the old text or the new text, never empty or cut |
| APP-S6.11 | 1 | Agent | Make a conflict in `one.md`: type a word, and before autosave change the file outside. While the notice shows, quit with <kbd>⌘Q</kbd> or **File > Exit** (Windows). Read the file. | The app quits without a question: the guide warns about this. The file outside is whole, and your word is lost. Report it if the guide or the app changed |
| APP-S6.12 | 1 | Person | Run an agent or `sleep 300` in the terminal and quit in the same way. | The app quits without a question, and the program ends with it |
| APP-S6.10 | 2 | Win | With all files saved, press <kbd>Alt+F4</kbd>. | The window closes |

## APP-S7 – Tabs

**Start:** `proj-a` is open with `one.md`, `two.md` and `three.md` in tabs. **Covers:** APP-17, MENU-06.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| APP-S7.1 | 2 | Agent | Select `one.md` in the tree again. | The open tab comes to the front. There is no second tab for the file |
| APP-S7.2 | 2 | Agent | Select the close control of `one.md`. | Only that tab closes |
| APP-S7.3 | 2 | Agent | Middle-click the tab `two.md` while `three.md` is in front. | `two.md` closes and `three.md` stays |
| APP-S7.4 | 2 | Agent | Type in `three.md` in **Editor Only** and take a screenshot at once. Wait 3 seconds and take another one. | The first picture has the unsaved marker on the tab, and the second one does not |
| APP-S7.5 | 2 | Agent | Delete `two.md` on the disk while its tab is open. | The tab shows **(deleted)** after the name |
| APP-S7.6 | 1 | Agent | Keep `one.md` unsaved with way A. Select its close control. | **Unsaved Changes** says **File "one.md" has unsaved changes. Close anyway?** with **Cancel** and **Close Without Saving** |
| APP-S7.7 | 1 | Agent | Select **Cancel** in the dialog of APP-S7.6. | The tab stays open with the text |
| APP-S7.8 | 1 | Agent | Keep `one.md` unsaved with way A. Middle-click its tab. | The same question shows: the middle button does not skip it |
| APP-S7.9 | 2 | Agent | Right-click the tab `two.md`. | The menu has **Close**, **Close Others** and **Close All** |
| APP-S7.10 | 2 | Agent | With three saved tabs, select **Close Others** on `two.md`. | `two.md` and **Home** stay |
| APP-S7.11 | 3 | Agent | With one file tab open, right-click it. | **Close Others** is greyed out |
| APP-S7.12 | 1 | Agent | Keep `one.md` and `two.md` unsaved with way A. Select **Close All** in a tab menu. | One dialog names both files and has **Close All Without Saving** |
| APP-S7.13 | 1 | Agent | Select **Cancel** in the dialog of APP-S7.12. | All tabs stay open, the saved ones too |
| APP-S7.14 | 2 | Agent | Open 15 files from `many`. Select the first tab, then the last tab. | You can reach each open tab, and the tab in front shows its own file |

## APP-S8 – Messages (toasts)

**Start:** `proj-a` is open. To make an error message, select **Create new markdown file** and type `one.md` (it exists). **Covers:** APP-19, KEY-27.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| APP-S8.1 | 2 | Agent | Make the error message. Wait 30 seconds. | **Operation Failed** with **A file with this name already exists** is still there |
| APP-S8.2 | 2 | Agent | Make the same error two more times. | One message shows, with **×3** |
| APP-S8.3 | 2 | Agent | Select the **Close** button of the message. | The message goes away |
| APP-S8.4 | 2 | Agent | Make the error message. Press <kbd>Tab</kbd> or <kbd>⇧Tab</kbd> until its **Close** button has focus, then press <kbd>Esc</kbd>. | The message closes and focus goes back to where it was |
| APP-S8.5 | 3 | Agent | Copy a file in the tree. Move the pointer onto the **Copied** message at once and keep it there for 10 seconds. | The message stays while the pointer is on it |
| APP-S8.6 | 3 | Agent | Copy a file in the tree. Move the pointer away. | The **Copied** message closes by itself after some seconds |
| APP-S8.7 | 2 | Agent | Copy and paste the link `link.md` in the tree. Take a screenshot 7 seconds after the warning shows. | The **Symlink Copied** warning is still there: a warning stays at least 8 seconds |
| APP-S8.8 | 3 | Agent | Make six different errors: a file name that exists; a folder name that exists; rename `docs/a.md` to `b.md`; drag `docs` onto `docs/inner`; choose the top of the disk with **Change project**; open `picture.bin`. | At most five messages show, and the oldest one is gone |

## APP-S9 – When a part of the app fails

**Start:** see each case. **Covers:** APP-14, APP-15, APP-16.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| APP-S9.1 | 1 | Agent | In a development build only, start with `ERFANA_E2E_FORCE_CRASH=1 npm run dev`. | The window is not blank. It shows **Erfana stopped unexpectedly.** with **Restart Erfana**, **Copy error details** and **Open logs folder** |
| APP-S9.2 | 2 | Agent | On that screen select **Copy error details**. Paste into a text editor. | The report has the version and the error, and the screen says **Error details copied to clipboard.** |
| APP-S9.3 | 3 | Agent | Select **Show error details**, then **Hide error details**. | The details open and close |
| APP-S9.4 | 2 | Agent | Select **Open logs folder**. | The folder `.erfana/logs` in your home folder opens |
| APP-S9.5 | 1 | Person | When the crash screen shows without the test variable, select **Restart Erfana**. | The app starts on the welcome view and does not open the last project |
| APP-S9.6 | 1 | Person | There is no way to cause this by hand. When a panel shows **unavailable. The rest of Erfana still works.** during any test, select **Reload**. Then use the terminal and another tab. | The message is in that panel only, and the other parts work |
| APP-S9.7 | 2 | Agent | In **Settings > Logging** select **Open**. Open `combined.log`. | It has lines of today, one entry on each line, with the date, an 8-character id and the level |
| APP-S9.8 | 1 | Agent | In the terminal run `echo log-secret-42`. Then run `grep -r log-secret-42 ~/.erfana/logs` in a terminal outside Erfana. | There is no match: the logs never keep terminal text |
| APP-S9.9 | 3 | Agent | List the files in `~/.erfana/logs`. | No file is older than seven days, and there are at most five older files for each log |

## MENU-S1 – App menus

**Start:** `proj-a` is open with `one.md` in **Editor Only**. **Covers:** MENU-01, MENU-02, MENU-03, MENU-04, MENU-05, KEY-24, KEY-25.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| MENU-S1.1 | 3 | Mac | Open the **Erfana** menu. Select **About**. | The version is the same as on **Home** |
| MENU-S1.2 | 3 | Mac | Select **Hide**. Select the app in the Dock. Then select **Hide Others** and **Show All**. | The app hides and comes back, the other apps hide, then all apps show |
| MENU-S1.3 | 2 | Win | Open **File**. | It has **New Window** and **Exit** |
| MENU-S1.4 | 2 | Agent | Type `menu` in the editor. Select **Edit > Undo**, then **Edit > Redo**. | The text goes away, then comes back |
| MENU-S1.5 | 2 | Agent | Select a word in the editor. Use **Edit > Cut**, then **Edit > Paste**. | The word goes away, then comes back at the text cursor |
| MENU-S1.6 | 2 | Agent | Open **Create new markdown file**, type `abc`, use **Edit > Select All** and **Edit > Copy**, clear the field and use **Edit > Paste**. | `abc` is in the field. The text in the editor did not change |
| MENU-S1.7 | 1 | Agent | Type a word in `one.md`, wait 3 seconds, then select **View > Reload**. | The app draws again on the welcome view, and the word is in the file on the disk |
| MENU-S1.8 | 2 | Agent | After MENU-S1.7 open `proj-a` from **Recent Projects**. | The project opens, and its tree and terminal work |
| MENU-S1.9 | 3 | Agent | Select **View > Force Reload** with a Markdown tab in front. | The app draws again and works |
| MENU-S1.10 | 3 | Agent | Select **View > Toggle Developer Tools** two times. | The developer tools open, then close |
| MENU-S1.11 | 2 | Agent | Press <kbd>⌘+</kbd> / <kbd>Ctrl++</kbd> two times, <kbd>⌘-</kbd> / <kbd>Ctrl+-</kbd> one time, then <kbd>⌘0</kbd> / <kbd>Ctrl+0</kbd>. | The window gets larger, a step smaller, then the first size |
| MENU-S1.12 | 3 | Agent | Zoom in three times with **View > Zoom In**. Look at the tree, the toolbar, a menu and a dialog. | No text is cut off and each button can be used |
| MENU-S1.13 | 3 | Agent | Press <kbd>⌃⌘F</kbd> / <kbd>F11</kbd> two times. | The window goes to full screen and back, with the same tabs |
| MENU-S1.14 | 3 | Agent | Select **Window > Minimize** and bring the window back. Select **Window > Zoom**. | The window hides, comes back, then changes its size |
| MENU-S1.15 | 3 | Mac | Put another app over Erfana. Select **Window > Bring All to Front**. | The Erfana windows are in front |
| MENU-S1.16 | 2 | Win | Keep `one.md` unsaved with way A. Select **Window > Close**. | The **Unsaved changes** question shows |

## MENU-S2 – Right-click menus of text fields

**Start:** `proj-a` is open. **Covers:** MENU-07, KEY-26.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| MENU-S2.1 | 2 | Agent | Open **Create new markdown file**. Type `abc def`, select `abc` and right-click it. | The menu has **Cut**, **Copy**, **Paste** and **Delete**, each with its shortcut |
| MENU-S2.2 | 2 | Agent | Copy a word, then select `abc` in the field and use **Delete** in its menu. Paste into the field. | `abc` goes away, and the pasted text is the word that you copied before |
| MENU-S2.3 | 3 | Agent | Right-click the field with no selection. | **Cut**, **Copy** and **Delete** are greyed out, and **Paste** is not |
| MENU-S2.4 | 2 | Agent | Open the find bar and right-click its field. Do the same in **Your name** in **Settings > Comments**. | The same four items show in both fields |
| MENU-S2.5 | 1 | Agent | Set the backend to **OpenAI** in **Settings > Transcription**. Type `not-a-key` in the key field, do not save it, select the text and right-click it. | **Cut** and **Copy** are greyed out: a hidden value cannot be copied |
| MENU-S2.6 | 2 | Agent | Select text in a field. Press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>. | One menu opens at the field, with focus on its first item |

## MENU-S3 – Dialogs for new items and names

**Start:** `proj-a` is open, and no folder is selected in the tree. **Covers:** DLG-01, DLG-02, KEY-22.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| MENU-S3.1 | 2 | Agent | Select **Create new markdown file**. | **Create New File** opens with the text cursor in **File name:**, and **Create** is greyed out |
| MENU-S3.2 | 2 | Agent | Type `a/b` and press <kbd>Enter</kbd>. Try `a:b`, `a*b` and `a?b` too. | Each name is refused with **Name cannot contain: / \ : * ? " < > \|**, and no file is made |
| MENU-S3.3 | 2 | Agent | Type three spaces and press <kbd>Enter</kbd>. | No file is made, and the dialog stays open |
| MENU-S3.4 | 2 | Agent | Type `con` and press <kbd>Enter</kbd>. | **This name is reserved by the operating system** |
| MENU-S3.5 | 3 | Agent | Paste a name of 300 letters. | The field keeps 255 letters, and the counter shows it |
| MENU-S3.6 | 2 | Agent | Type `cancel-me` and press <kbd>Esc</kbd>. | The dialog closes, and there is no such file on the disk |
| MENU-S3.7 | 3 | Agent | Open the dialog and click the dark area outside it. | The dialog stays open, so the typed name is not lost |
| MENU-S3.8 | 2 | Agent | Select **Create new folder**, type `new-dir` and select **Create**. | The folder is in the tree and on the disk |
| MENU-S3.9 | 2 | Agent | Right-click `one.md` and select **Rename**. | **Rename File** opens with the full name selected |
| MENU-S3.10 | 3 | Agent | Change nothing and press <kbd>Enter</kbd>. | **Name must be different** |
| MENU-S3.11 | 2 | Agent | Use only the keyboard: press <kbd>Tab</kbd> five times or more in the dialog. | Focus stays in the dialog and is always visible |
| MENU-S3.12 | 1 | Agent | Open `links.html` as a preview. Select its web link, then **Cancel** in the system box. | The box names the address, and no page opens in the web browser |

## KEY-S1 – Window-wide keys

**Start:** `proj-a` is open with `one.md` in **Preview Only**, the tree and the terminal are visible. **Covers:** KEY-01, KEY-02, KEY-03, KEY-04, KEY-22.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| KEY-S1.1 | 2 | Agent | Click the preview. Press <kbd>⌘B</kbd> / <kbd>Ctrl+B</kbd> two times. | The project panel hides, then shows |
| KEY-S1.2 | 2 | Agent | Select a word in **Editor Only** and press <kbd>⌘B</kbd> / <kbd>Ctrl+B</kbd>. | The word gets `**` on both sides, and the project panel does not move |
| KEY-S1.3 | 2 | Agent | Press <kbd>⌘J</kbd> / <kbd>Ctrl+J</kbd> two times. | The terminal hides, then shows with the same output as before |
| KEY-S1.4 | 2 | Agent | Press <kbd>⇧⌘M</kbd> / <kbd>Ctrl+Shift+M</kbd> two times. | The terminal fills the editor area, then goes back to its first width |
| KEY-S1.5 | 1 | Agent | Type a word in `one.md` and press the maximize key at once. Wait 3 seconds and press it again. | The word is still in the editor and on the disk |
| KEY-S1.6 | 2 | Agent | Close the project. Press the two terminal keys. | Nothing happens and no error shows |
| KEY-S1.7 | 2 | Agent | Click the tree. Press <kbd>⌥⌘R</kbd> / <kbd>Ctrl+Alt+R</kbd>. | The **Refresh** icon turns for a moment, and the open folders stay open |
| KEY-S1.8 | 3 | Agent | Open **Create new markdown file** and press the refresh key in the field. | The dialog and its text do not change |
| KEY-S1.9 | 2 | Agent | Open **Settings** and press <kbd>Esc</kbd>. | The settings close |

## KEY-S2 – Use menus and dialogs with the keyboard only

**Start:** `proj-a` is open with two file tabs, and an agent or `cat` runs in the terminal. **Covers:** KEY-20, KEY-21, KEY-22, KEY-26.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| KEY-S2.1 | 2 | Agent | Focus a tree row. Press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>. | One menu opens at the row, and its first item has focus |
| KEY-S2.2 | 2 | Agent | In the menu press <kbd>End</kbd>, <kbd>Home</kbd>, <kbd>↓</kbd>, then type `re`. | Focus goes to the last item, the first, the second, then to an item that starts with `Re` |
| KEY-S2.3 | 2 | Agent | Press <kbd>Esc</kbd>. Open the menu again and press <kbd>Tab</kbd>. | Both keys close the menu, and focus is back on the tree row |
| KEY-S2.4 | 2 | Agent | Open the menu on a file. Move to **Copy** and press <kbd>Space</kbd>. | The **Copied** message shows, and the menu closes |
| KEY-S2.5 | 3 | Agent | Open the menu of the editor with no selection. Move to a greyed-out item and press <kbd>Enter</kbd>. | The item can have focus, but nothing happens |
| KEY-S2.6 | 2 | Agent | Give a tab focus with the keyboard. Press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>. | The tab menu opens |
| KEY-S2.7 | 2 | Win | Press the <kbd>Menu</kbd> key on a tree row, a tab, the editor and a text field. | One menu opens each time, not two |
| KEY-S2.8 | 2 | Agent | Select text in the editor, right-click it and select **Ask**. Type a question on two lines with <kbd>Enter</kbd>, then press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd>. | <kbd>Enter</kbd> makes a new line, and the second key sends the prompt to the terminal |
| KEY-S2.9 | 2 | Agent | Print `same.md` in the terminal (there are two such files) and open the link. In the file picker press <kbd>↓</kbd> and <kbd>Enter</kbd>. | The second file of the list opens |
| KEY-S2.10 | 3 | Agent | Open the file picker again and press <kbd>Esc</kbd>. | The picker closes and no file opens |

## Test data

Make a base folder, for example `~/erfana-manual`. Run `git init` and commit in `proj-a` and `proj-b`.

| File or folder | Content |
|---|---|
| `proj-a/one.md`, `proj-a/two.md`, `proj-a/three.md` | `# One` (`Two`, `Three`) and two lines of text |
| `proj-a/docs/a.md`, `proj-a/docs/b.md` | One line each |
| `proj-a/docs/inner/` | A folder with one file `c.md` |
| `proj-a/many/01.md` … `15.md` | One line each: `for i in $(seq -w 1 15); do echo "# $i" > many/$i.md; done` |
| `proj-a/x/same.md`, `proj-a/y/same.md` | One line each, not the same |
| `proj-a/link.md` | A link: `ln -s one.md link.md` |
| `proj-a/picture.bin` | Bytes that are not text: `head -c 2000 /dev/urandom > picture.bin` |
| `proj-a/links.html` | `<!doctype html><title>Links</title><a href="https://example.com/">Web link</a>` |
| `proj-b/README.md` | `# Project B` |
| `proj-gone/README.md` | `# Gone` |
| `p1` … `p6` | Six folders with one `README.md` each, for the recent list |
| `link-to-ssh` | A link to a refused folder: `ln -s ~/.ssh link-to-ssh` |
