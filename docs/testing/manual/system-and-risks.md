<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# The system, and what can go wrong

Cases for what is around the app: install and update, a sudden stop, a full disk, sleep, displays, the keyboard of another language, odd file names, long work and jobs that you stop in the middle. The other chapters test the features one by one; this one tests the moments when users lose work. How to run and report: [Manual test scenarios](./README.md).

Many cases here are for a **Person**, because they need a second computer, a second display or a system setting. The normal case of each risk is in the chapter of its feature.

## SYS-S1 – Install, update and remove

**Start:** the release files; a computer or a user account that never had Erfana. Do not use the account that you work in. **Covers:** APP-01, APP-18, SET-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S1.1 | 1 | Person | macOS on Apple Silicon: open the `.dmg` file, copy Erfana to **Applications**, start it | The system does not say that the app is damaged or that the developer is unknown. The welcome view shows |
| SYS-S1.2 | 1 | Win | Run `erfana-<version>-setup.exe` as a user who is not an administrator | Erfana installs for this user, and an **Erfana** shortcut is on the desktop |
| SYS-S1.3 | 1 | Person | At the first start look at the welcome view, then read `~/.erfana/settings.json` | There are no recent projects, no error shows, and the settings file is new |
| SYS-S1.4 | 1 | Person | In the installed app do the smoke set of the [README](./README.md#the-smoke-set) | Every case works. The installed app can break where the development build does not: terminal, import, local transcription |
| SYS-S1.5 | 1 | Person | Install the release before this one. Change three settings, save a made-up API key, open two projects. Install the new release over it | The settings, the saved key and the recent projects are still there, and a project opens |
| SYS-S1.6 | 2 | Person | Compare the version in the window title, in the welcome view and in **About Erfana** (macOS) | All show the new version |
| SYS-S1.7 | 2 | Win | Remove **Erfana** in the list of installed apps while no Erfana runs | The app and its shortcut are gone. Your project folders are not changed |
| SYS-S1.8 | 2 | Mac | Quit Erfana and move the app to the Trash. Look at a project folder | The project is not changed. Write down what stays in `~/.erfana` |
| SYS-S1.9 | 2 | Person | Start the app on a computer without `git`, LibreOffice and a CLI agent. Open a project that is a git repository | The app works. The branch and the changes still show, because Erfana reads the repository itself. No error shows until you use an Office import |

## SYS-S2 – The app or the computer stops

**Start:** `risk.md` is open in **Editor Only**. **Covers:** APP-11, APP-12, APP-16.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S2.1 | 1 | Person | Type `before-kill`, wait 4 seconds, then force quit the app. Read the file | `before-kill` is in the file |
| SYS-S2.2 | 1 | Person | Type `last-words` and force quit in less than one second. Start the app and open the file | The file has all its older text. Only the last words can be missing. The file is not empty and not cut |
| SYS-S2.3 | 2 | Person | After SYS-S2.2 run `git status` in the project | No temporary file of a save stays in the folder |
| SYS-S2.4 | 1 | Person | Run `sleep 987` in the terminal, then force quit the app. Look for `sleep 987` in the process list of the system | It ended with its window |
| SYS-S2.5 | 1 | Person | Run `sleep 987` again and quit in the normal way | It ended too |
| SYS-S2.6 | 2 | Person | Restart the computer from the system menu with an unsaved file open (way A in [App, windows and projects](./app-and-projects.md)) | The app asks before the text is lost, or the text is on the disk after the restart |
| SYS-S2.7 | 2 | Mac | Quit Erfana. Run `chmod 555 ~/.erfana/logs` and start it. Afterwards run `chmod 755 ~/.erfana/logs` | The app opens. If it cannot write its log, the message **Erfana started with problems** says so, and the app can be used |

## SYS-S3 – No space and no disk

**Start:** a small test disk with a copy of the test project. macOS: `hdiutil create -size 20m -fs APFS -volname SMALL small.dmg && open small.dmg`. **Covers:** APP-12, APP-13, EX-01.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S3.1 | 1 | Mac | Open the project on `/Volumes/SMALL`. Fill the disk: `dd if=/dev/zero of=/Volumes/SMALL/fill bs=1m`. Type 20 pages of text in `risk.md` and wait 5 seconds | **Save failed** says that the disk is full and that your changes are still in the editor. The file on the disk still has its old text |
| SYS-S3.2 | 1 | Mac | Delete `fill`, type one letter and wait 4 seconds | The full text is on the disk |
| SYS-S3.3 | 2 | Mac | With the full disk export a page to PDF on this disk | A message says that it failed. No broken PDF stays |
| SYS-S3.4 | 1 | Person | Put the project on a USB disk. Type a word and pull the disk out at once | The app does not close or hang. A message says that the project or the file cannot be reached. The text is still in the tab |
| SYS-S3.5 | 2 | Person | Put the disk back and open the project again | The project opens and can be edited |
| SYS-S3.6 | 2 | Person | Work for five minutes in a folder that a cloud program follows (iCloud Drive, OneDrive or Dropbox) | No conflict notice shows for your own saves, and no text is lost |
| SYS-S3.7 | 2 | Person | Change the same file on a second computer and wait for the cloud program | An open tab with no edits shows the new text. A tab with edits shows the conflict notice |

## SYS-S4 – Sleep, lock and network

**Start:** the test project is open with one Markdown file, one HTML preview, one browser tab and a terminal where `cat` runs. **Covers:** APP-12, APP-13, HP-01, BRW-05, TERM-01.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S4.1 | 1 | Person | Let the computer sleep for two minutes and wake it. Type in the terminal and in the editor | Both work, and the text is saved |
| SYS-S4.2 | 1 | Person | After the wake, change the open file and add a new file from another program | The tab and the tree show the changes by themselves |
| SYS-S4.3 | 2 | Person | After the wake, look at the HTML preview and the browser tab | Both show their page, not an empty or black area |
| SYS-S4.4 | 2 | Person | Open the same project in a second Erfana window after the wake | The first window comes to the front: the project is still locked |
| SYS-S4.5 | 2 | Person | Lock the screen for one minute and unlock it | Nothing changed, and the focus is where it was |
| SYS-S4.6 | 1 | Person | Turn the network off and start the app. Use the editor, both previews of local files, the terminal, the tree and an export | All work: the app needs no network for local work |
| SYS-S4.7 | 2 | Person | With the network off open a web page in the browser tab. Turn the network on and select **Reload** | First an error page of Erfana with a reason, then the page |

## SYS-S5 – Displays and window size

**Start:** the test project is open with an HTML preview, and a menu can be opened over it. **Covers:** HP-01, KEY-25, MENU-06.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S5.1 | 2 | Person | Start the app on a display that is smaller than 1400 × 900 points | The whole window can be reached: its title bar, its lower edge and the close control |
| SYS-S5.2 | 2 | Person | Drag the window to a second display with another scale (for example 100% and 200%). Open a menu, a tooltip and **Settings** | Text and icons are sharp. The page, the menus and the tooltips are in the right place |
| SYS-S5.3 | 1 | Person | With the window on the second display unplug this display | The window is on the display that stays, and it can be used |
| SYS-S5.4 | 2 | Agent | Make the window as small as it goes, then drag all panels | The app does not hang. The main controls can still be reached, or a menu **More actions** holds them. Write down the size where something is cut |
| SYS-S5.5 | 2 | Agent | Put the window beside another app with the tiling of the system (left half, right half), then full screen, then back | Editor, page and terminal follow the size at once. No old part of the page stays |
| SYS-S5.6 | 2 | Win | Set the scale of the display to 125%, then 150% | Nothing is cut or blurred, and the lines of the terminal are straight |
| SYS-S5.7 | 3 | Person | Set the system to its light look and start the app | Erfana stays dark by design, and every text can be read, also in system dialogs |

## SYS-S6 – Another language and another keyboard

**Start:** `risk.md` is open in **Editor Only**; an input source for Chinese (Pinyin) or Japanese is on. **Covers:** ED-01, PV-01, PV-07, TERM-01.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S6.1 | 1 | Person | In the editor write `nihao` with Pinyin and choose the first word | `你好` is typed one time. The list of words stands beside the cursor |
| SYS-S6.2 | 2 | Person | Do the same in the terminal, the find bar, the address field and a comment. Press <kbd>Enter</kbd> only to choose a word | The word is typed. <kbd>Enter</kbd> does not send, search or open anything while you choose |
| SYS-S6.3 | 2 | Person | Type letters with dead keys, for example <kbd>⌥E</kbd> then <kbd>E</kbd> on a Mac with a US keyboard, and <kbd>⌥A</kbd> on a Polish one | `é` and `ą` are typed in the editor and in the terminal. No shortcut of Erfana takes the key |
| SYS-S6.4 | 2 | Person | With a German or French keyboard use the shortcuts for find, zoom, terminal and Select mode | Each shortcut works, or the menu shows the key that does |
| SYS-S6.5 | 2 | Person | Insert an emoji with the emoji window of the system in the editor, a comment and a file name | It is the same after a save and after a restart |
| SYS-S6.6 | 2 | Agent | Open `languages.md` in **Preview Only**, then in **Editor Only** | Chinese, Arabic and emoji are drawn in both. No box stands for a letter |

## SYS-S7 – Odd names and odd files

**Start:** the files of [Test data](#test-data) are in the project `risk-test`. **Covers:** APP-04, TREE-05, TREE-11, TERM-01.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S7.1 | 1 | Agent | Put the project in a folder with a space, a Polish letter and an emoji in its name (`Mój projekt 😀`). Open it and run `pwd` in the terminal | The project opens, and the terminal is in this folder |
| SYS-S7.2 | 2 | Agent | Open, edit, rename and delete a file with an emoji, one with two spaces and one with `'` and `&` in its name | Each step works, and the name is the same in the tree, the tab and on the disk |
| SYS-S7.3 | 2 | Agent | Open the file with a name of 200 letters. Point at its row and its tab | The name is cut with an ellipsis, and the full name can be read in a tooltip. No panel gets wider |
| SYS-S7.4 | 2 | Agent | Rename `case.md` to `Case.md` in the tree | The file has the new name on the disk. On a disk that ignores the case, a message "already exists" is a FAIL: no other file has this name |
| SYS-S7.5 | 1 | Agent | Open `link-out.md`, a link to a file outside the project, and type in it. Read the file outside | Write down if Erfana opens it. If it opens, the text is saved in the outside file and the link is still a link |
| SYS-S7.6 | 2 | Agent | Open `empty.md` (0 bytes) in all view modes, type a word, wait 3 seconds | No error shows, and the word is on the disk |
| SYS-S7.7 | 1 | Agent | Open `windows-lines.md` (CRLF), change one word, wait 3 seconds, then run `git diff --stat` | Only one line changed: the line ends are kept |
| SYS-S7.8 | 2 | Agent | Open `bom.md` (it starts with a byte order mark), change one word, wait 3 seconds. Run `head -c 3 bom.md \| xxd` | The first three bytes are still `ef bb bf` |
| SYS-S7.9 | 2 | Win | Open a project in a folder with a path of more than 260 letters | **Terminal error** says that the path is too long. Files can still be opened, or a message says why not |

## SYS-S8 – Jobs that you stop in the middle

**Start:** the files `pages.pdf` and `long.mp3` of the [import chapter](./images-import-export.md#test-data). **Covers:** IMP-01, TR-01, EX-01, SET-09, SET-15.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S8.1 | 1 | Agent | Start the import of `pages.pdf` and quit the app while it runs. Start it again | The app quits. In `import` there is no cut or empty Markdown file. The same import then works |
| SYS-S8.2 | 1 | Agent | Start a local transcription of `long.mp3` and quit. Look at the process list of the system | No `whisper` or `ffmpeg` process stays, and `import` has no cut file |
| SYS-S8.3 | 1 | Agent | Start the import of `pages.pdf` and try to change to another project | The dialog keeps you there, or the result is not written in the wrong project |
| SYS-S8.4 | 2 | Agent | Start a download of a Whisper model, then select **Cancel**. Start it again | The second download starts and finishes. The first left no partial file |
| SYS-S8.5 | 1 | Agent | Start a download of a Whisper model and quit the app. Start it again and open **Settings > Transcription** | The model is not shown as ready. You can download it |
| SYS-S8.6 | 2 | Agent | Click **Export to PDF** and **Export to Word** quickly one after the other | Each asks one time. Both files are complete, or a message says that one export already runs |
| SYS-S8.7 | 2 | Agent | Double-click every button that starts a job: import, transcription, **Send**, **Comment**, **Resolve** | The job runs one time |

## SYS-S9 – Two windows, one file

**Start:** window 1 has `risk-test`, window 2 has another project. Both open the same file outside both projects from their terminal (scenario `TERM-S6`). **Covers:** APP-08, APP-13, TERM-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S9.1 | 1 | Agent | Type `one` in window 1 and wait 4 seconds. Look at window 2 | Window 2 shows `one` by itself |
| SYS-S9.2 | 1 | Agent | Type in both windows in the same two seconds, then wait 5 seconds | No text is lost without a word: one window shows the conflict notice |
| SYS-S9.3 | 2 | Agent | Change a setting in window 1. Look at **Settings** in window 2, then change another one there | Both changes are in `~/.erfana/settings.json` |
| SYS-S9.4 | 2 | Agent | Copy a file in the tree of window 1 and a word in the editor of window 2. Paste the word in window 1 | The word is pasted, not the path of the file |

## SYS-S10 – While an agent works

**Start:** `risk-test` is open; `risk.md` is open in **Split Vertical**. **Covers:** APP-13, APP-17, TREE-03, TERM-01.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S10.1 | 1 | Agent | In the terminal run `for i in {1..60}; do echo "line $i" >> agent.md; sleep 1; done` and open `agent.md`. Scroll, change tabs and use menus while it runs | The tab follows the file. The app stays fast. The place where you read does not jump |
| SYS-S10.2 | 1 | Agent | Run the same loop on `risk.md` while you type in `risk.md` | The conflict notice shows. Your text and the text of the loop are not mixed or lost without a question |
| SYS-S10.3 | 1 | Agent | Run `for i in {1..500}; do echo $i > gen/f$i.md; done`, then `rm gen/*` | The tree shows the files, then not. The app does not hang |
| SYS-S10.4 | 1 | Agent | With three files open run `git switch other`, a branch where one file is changed and one does not exist | The changed file shows its new text. The missing one is marked **(deleted)**. After `git switch -` all three are normal again |
| SYS-S10.5 | 2 | Agent | Run `yes \| head -n 2000000` in the terminal. Press <kbd>⌃C</kbd> / <kbd>Ctrl+C</kbd>, then type in the editor | The output stops in some seconds. The editor takes your letters |
| SYS-S10.6 | 2 | Person | Work with a real agent for one hour with ten tabs open. Look at the memory of all Erfana processes at the start and at the end | The memory does not grow without end, and typing is as fast as before. Write both numbers down |
| SYS-S10.7 | 2 | Agent | Open 50 files from the tree, one by one, then close them all with **Close All** | Each tab opens in about one second. After it only **Home** stays |

## SYS-S11 – Undo, clipboard and other apps

**Start:** `risk.md` is open in **Editor Only**. **Covers:** ED-01, IMG-04, TERM-09, TREE-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S11.1 | 2 | Agent | Copy a formatted text with a link from a word processor or a web page and paste it into the editor | Plain text is pasted. No HTML signs and no strange letters are in it |
| SYS-S11.2 | 2 | Agent | Copy a picture (**Copy to clipboard** in the image viewer) and paste it into the editor and the terminal | Nothing breaks, and the text you had is not changed. Write down what is pasted |
| SYS-S11.3 | 1 | Agent | Copy a text in Erfana, quit the app, paste in another app | The text is pasted |
| SYS-S11.4 | 1 | Agent | Edit two files, then press undo in the second one until nothing changes | Only the second file changes |
| SYS-S11.5 | 2 | Agent | Drag selected text from another app into the editor and into a comment | The text is dropped at the pointer, or nothing happens. No file or page opens |
| SYS-S11.6 | 1 | Agent | Drag a file from the file manager onto the editor, the previews, the browser tab and the toolbar | The window never changes to a page of that file, and no work is lost |

## SYS-S12 – See and reach everything

**Start:** the test project is open. **Covers:** KEY-22, KEY-24, SET-12.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S12.1 | 1 | Person | Put the mouse away. Open a project, open a file, edit it, preview it, comment on it, send a prompt, close it | All steps work with the keyboard, and you always see where the focus is |
| SYS-S12.2 | 2 | Agent | Take screenshots of normal, grey, hover and error texts in each part. Measure the colours | Text has a contrast of at least 4.5:1, large text 3:1. Greyed-out controls have no limit |
| SYS-S12.3 | 2 | Agent | Look at each state that a colour shows: git badges, meter, blocked hosts, damaged comments | Each has also a letter, an icon or a word |
| SYS-S12.4 | 2 | Person | Turn **Reduce motion** on in the system. Open **Settings**, a comment and a message | They open without a long movement |
| SYS-S12.5 | 2 | Agent | Zoom the window to 150% with **View > Zoom In** and use each chapter's main screen | No control is lost, and no text is cut without a tooltip |

## SYS-S13 – What the app keeps and says

**Start:** a full round of tests was done. **Covers:** APP-16, BRW-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SYS-S13.1 | 1 | Agent | Search `~/.erfana/logs/` for `before-kill`, for a line that you typed in the terminal, and for a comment text | None is in the logs |
| SYS-S13.2 | 2 | Agent | Read the lines with `[error]` in `~/.erfana/logs/combined.log` from the time of the tests | Each error belongs to a case that made it on purpose. Report every other one |
| SYS-S13.3 | 2 | Agent | Run `git status --ignored` in the test project | Only files that a case made are there, and `.erfana` |
| SYS-S13.4 | 1 | Person | Watch the network with a monitor while you use only local files for ten minutes | Erfana sends nothing |

## Free sessions

Written cases find the faults that somebody thought of. Use a free session to find the others: 45 minutes, one mission, and notes of each step. End it with the faults, the questions and the new cases for these chapters.

| Session | Mission |
|---|---|
| SYS-X1 | You write a long document with pictures and diagrams for a full session. What slows you down or loses text? |
| SYS-X2 | You review ten pages that an agent wrote, with comments and prompts, in Markdown and in HTML |
| SYS-X3 | You change your mind all the time: cancel, undo, go back, close and open again in every dialog |
| SYS-X4 | You are new. Follow [Start with Erfana](../../user-guide/first-ten-minutes.md) and nothing else. Where do you stop? |
| SYS-X5 | You open a project from a person whom you do not trust. Try to make a page, a link, a name or a prompt do something that you did not ask for |
| SYS-X6 | You work with two projects in two windows and an agent in each. Does anything arrive in the wrong window? |

## Test data

The project is `risk-test`, outside the repository, with `git init` and one commit.

| File | Content or how to make it |
|---|---|
| `risk.md` | Ten lines of text |
| `languages.md` | One line each: `你好，世界`, `مرحبا بالعالم`, `Zażółć gęślą jaźń`, `👩‍💻 😀` |
| `📒 notes.md`, `two  spaces.md`, `it's R&D.md` | One line in each |
| A name of 200 letters | `echo text > "$(printf 'n%.0s' {1..197}).md"` |
| `case.md`, `empty.md` | One line; an empty file: `touch empty.md` |
| `link-out.md` | `echo outside > ../outside.md && ln -s ../outside.md link-out.md` |
| `windows-lines.md` | `printf 'one\r\ntwo\r\nthree\r\n' > windows-lines.md` |
| `bom.md` | `printf '\xef\xbb\xbfone\ntwo\n' > bom.md` |
| `gen/` | An empty folder: `mkdir gen` |
| The branch `other` | `git switch -c other`, change one file, delete one with `git rm`, commit, `git switch -` |
