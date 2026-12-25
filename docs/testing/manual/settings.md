<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Settings

Test every setting: that it shows, that it does its job, and that it is kept after a restart.

Read [the rules](./README.md) first. All copies of Erfana on one account use the same file, `~/.erfana/settings.json`. Copy it before you start, close every other Erfana, and put the copy back at the end. **Restart** below means: quit Erfana, start it again and open the project.

## SET-S1 – Open and close Settings

**Start:** the project is open with `docs/breaks.md` in the editor. **Covers:** SET-12, KEY-22

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SET-S1.1 | 1 | Agent | Click the gear at the bottom of the left activity bar | **Settings** opens over the window |
| SET-S1.2 | 2 | Agent | Scroll from the top to the end | The sections are **Editor**, **Project tree**, **Git status**, **Logging**, **Transcription**, **Import tools**, **HTML preview** and **Comments**, in this order |
| SET-S1.3 | 2 | Agent | Press <kbd>Esc</kbd> | Settings closes and the editor shows as before |
| SET-S1.4 | 2 | Agent | Open Settings again and click **Close settings** (X) | Settings closes |
| SET-S1.5 | 2 | Agent | Open Settings. Press <kbd>Tab</kbd> many times | The focus is always visible and stays in Settings |
| SET-S1.6 | 2 | Agent | Open Settings while an HTML preview is on screen | The page does not cover Settings; after closing, the page is back |
| SET-S1.7 | 3 | Agent | Make the window small and open Settings | Every row can be read and reached by scrolling |

## SET-S2 – Editor and project tree

**Start:** `docs/breaks.md` is open in **Split Vertical (Side by Side)**; the settings are the default. **Covers:** SET-01

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SET-S2.1 | 2 | Agent | Look at **Preserve line breaks** and at the preview | The box is off, and the two lines of the paragraph show as one line |
| SET-S2.2 | 2 | Agent | Turn it on and close Settings | The preview shows two lines |
| SET-S2.3 | 2 | Agent | Restart and open the file | The box is still on and the preview shows two lines |
| SET-S2.4 | 2 | Agent | Turn it off | The preview shows one line again |
| SET-S2.5 | 2 | Agent | With **Follow the active tab** on (the default), open two files in different folders and change between the tabs | The tree opens the folder, scrolls to the file and underlines it |
| SET-S2.6 | 2 | Agent | Turn **Follow the active tab** off, close the folders in the tree and change the tab | The tree does not move |

## SET-S3 – Git status

**Start:** the project is a git repository with all files committed. **Covers:** SET-02, SET-03

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SET-S3.1 | 2 | Agent | Look at the section | **Enable polling fallback** is on and **Polling interval** is `5s` |
| SET-S3.2 | 3 | Agent | Open **Polling interval** | The choices are `3s`, `5s`, `7s` and `10s` |
| SET-S3.3 | 2 | Agent | Choose `3s`. In another terminal app run `git rm --cached docs/breaks.md` | The mark of the file in the tree changes in a few seconds, with no click |
| SET-S3.4 | 2 | Agent | Turn **Enable polling fallback** off | **Polling interval** is greyed out |
| SET-S3.5 | 2 | Agent | With polling off, change a file in another terminal app | The tree still shows the file as changed |
| SET-S3.6 | 2 | Agent | Turn polling on, choose `10s` and restart | The box is on and the interval is `10s` |

## SET-S4 – Logging

**Start:** the level is **Info**. **Covers:** SET-04, SET-05

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SET-S4.1 | 3 | Agent | Open **Log level** | The choices are Trace, Debug, Info, Warn, Error and Fatal |
| SET-S4.2 | 2 | Agent | Choose **Debug**. Open a file and close it. Read the end of `~/.erfana/logs/combined.log` | There are new lines with `[debug]` |
| SET-S4.3 | 2 | Agent | Choose **Error**. Open a file and close it. Read the log | There are no new `[info]` or `[debug]` lines after the change |
| SET-S4.4 | 2 | Agent | Restart | The level is still **Error** |
| SET-S4.5 | 2 | Agent | Read the path beside **Logs folder** and click **Open** | The file manager opens that folder, `~/.erfana/logs` |

## SET-S5 – Transcription

**Start:** the backend is **OpenAI** and no key is saved. Use only the made-up key `test-key-not-real-1234`. **Covers:** SET-06, SET-07, SET-08, SET-09, SET-15

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SET-S5.1 | 2 | Agent | Look at **OpenAI API key** | The field is empty and the text says "Required for transcription" |
| SET-S5.2 | 1 | Agent | Type the made-up key | Only dots show, never the letters |
| SET-S5.3 | 1 | Agent | Press <kbd>Tab</kbd> to leave the field | The field is replaced by **Remove key**, and the text says "API key is configured" |
| SET-S5.4 | 1 | Agent | Read `~/.erfana/settings.json` and search `~/.erfana/logs` for the key | The key is in none of them; the settings file says only that a key exists |
| SET-S5.5 | 2 | Agent | Restart | The key is still configured and is not shown |
| SET-S5.6 | 1 | Agent | Click **Remove key** | The empty field is back, also after a restart |
| SET-S5.7 | 2 | Agent | Type a key in the field. Right-click the selected text | **Cut** and **Copy** are not offered |
| SET-S5.8 | 1 | Person | On a system that cannot encrypt (Linux with no keyring), type a key | A message says that the key was not saved |
| SET-S5.9 | 2 | Agent | Choose **Local (whisper.cpp)** | **Whisper model** and **Model status** show, and the key field goes away |
| SET-S5.10 | 2 | Win | On Windows ARM64 open **Backend** | The local choice is greyed out and says that ARM64 is not supported |
| SET-S5.11 | 2 | Agent | Open **Whisper model** | Tiny, Base, Small, Medium and Large show, each with its size; **Base** is the default |
| SET-S5.12 | 2 | Agent | Choose a model that is not downloaded | **Model status** says "Model not downloaded" and **Download model** shows |
| SET-S5.13 | 2 | Agent | Choose **Small** and click **Download model** | The status shows a percentage that grows, **Cancel** shows and the list of models is greyed out |
| SET-S5.14 | 1 | Agent | Click **Cancel** | The status is "Model not downloaded" again and the models folder has no part of the file |
| SET-S5.15 | 2 | Agent | Choose **Tiny** and download it to the end | The status is **Ready** |
| SET-S5.16 | 2 | Agent | Restart | The backend is local, the model is **Tiny** and the status is **Ready** |
| SET-S5.17 | 2 | Person | Turn the network off and download another model | An error shows below the row and **Download model** can be used again |

## SET-S6 – Import tools

**Start:** Settings is open at **Import tools**. **Covers:** SET-13

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SET-S6.1 | 2 | Agent | Read the rows | **PDF documents** and **Images (reads the text in them)** say "Ready – built in" |
| SET-S6.2 | 2 | Agent | With LibreOffice installed, read **Office documents** | It says "Ready – LibreOffice found" |
| SET-S6.3 | 2 | Agent | Click **Check again** | The message **Check complete** says "LibreOffice found." |
| SET-S6.4 | 3 | Agent | Click **Check again** two times in 3 seconds | The second time the message is **Checked a moment ago** |
| SET-S6.5 | 2 | Person | On a Mac without LibreOffice read the row. Click **Copy command** and paste | It says "LibreOffice not found"; the pasted text is `brew install --cask libreoffice` |
| SET-S6.6 | 2 | Person | Install LibreOffice and click **Check again** | The row says "Ready – LibreOffice found" with no restart |
| SET-S6.7 | 2 | Person | On Windows without LibreOffice click **Download LibreOffice** | The download page of LibreOffice opens in the default browser |
| SET-S6.8 | 1 | Person | Put the only copy of LibreOffice in a temporary folder in `PATH`. Restart | The row says "LibreOffice found in an unsafe location" and how to fix it |

## SET-S7 – HTML preview and comments

**Start:** `web/index.html` runs in the HTML preview; the settings are the default. **Covers:** SET-10, SET-16, SET-17

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SET-S7.1 | 1 | Agent | Turn **Run HTML files** off and close Settings | The running preview stops |
| SET-S7.2 | 1 | Agent | Click `web/index.html` in the tree | The file opens as source |
| SET-S7.3 | 2 | Agent | Turn it on and open the file again | The page runs |
| SET-S7.4 | 2 | Agent | Turn **Comments in HTML preview** off. Look at the preview of `web/index.html` | There is no Select mode and there are no comment icons |
| SET-S7.5 | 2 | Agent | Turn **Comments in Markdown preview** off. Open a Markdown file with a comment in **Preview Only** | There is no Select mode, no icon and no comment count; the comment is still in the source |
| SET-S7.6 | 3 | Agent | With both off, look at **Your name** and **Your email (optional)** | Both fields keep their values and cannot be edited |
| SET-S7.7 | 2 | Agent | Turn both on. Leave **Your name** empty and add a comment in a preview | Erfana asks for a name |
| SET-S7.8 | 2 | Agent | Type `Test Person` in **Your name** and leave the field. Add a comment and read the source file | The comment has the name `Test Person`, and no email |
| SET-S7.9 | 2 | Agent | Change the name to `Second Person`. Look at the old comment | The old comment keeps `Test Person` |
| SET-S7.10 | 3 | Agent | Paste a name of 101 letters and leave the field | "The name is longer than 100 characters." shows and the old name stays saved |
| SET-S7.11 | 1 | Agent | Search `.erfana/settings.json` of the project for `Second Person` | It is not there; it is only in `~/.erfana/settings.json` |
| SET-S7.12 | 2 | Agent | Restart | Both switches and the name are as you left them |

## SET-S8 – Settings of one project

**Start:** the project is closed. Edit `.erfana/settings.json` in another app; open the project after each edit. **Covers:** SET-11

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SET-S8.1 | 2 | Agent | Write `{ "tree": { "hiddenPatterns": { "patterns": ["notes.tmp"] } } }` | The tree does not show `notes.tmp`; `other.tmp` shows |
| SET-S8.2 | 3 | Agent | Use the pattern `*.tmp` | `notes.tmp` shows, because this list has no wildcards |
| SET-S8.3 | 2 | Agent | Add `"mode": "replace"` to the first text | The folder `.git`, hidden by default, now shows; `notes.tmp` is hidden |
| SET-S8.4 | 2 | Agent | Write `{ "watcher": { "ignoreList": { "patterns": ["quiet"] } } }`. In another terminal app make a file in `quiet` | The tree does not refresh by itself for that file |
| SET-S8.5 | 2 | Agent | Allow one remote host in the HTML preview of `web/remote.html`. Read the file | `htmlPreview.allowlist.origins` has that host |
| SET-S8.6 | 2 | Agent | Remove that host from the file and open the project and the page again | The preview asks for permission again |
| SET-S8.7 | 2 | Agent | Write `{ "files": { "exclude": ["quiet", "**/*.log"] } }` | The tree shows no `quiet` folder and no `.log` file |
| SET-S8.8 | 2 | Agent | In the list add `".erfana"` | The folder `.erfana` still shows in the tree |
| SET-S8.9 | 1 | Agent | Write `{ broken` in the file | The project does not open and a message names the problem; the file is not changed |

## SET-S9 – The settings file of Erfana

**Start:** Erfana is closed; `~/.erfana/settings.json` is copied to a safe place. **Covers:** SET-01, SET-04, SET-11

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| SET-S9.1 | 2 | Agent | Add `"files": { "exclude": ["quiet"] }` to the file. Start Erfana and open two projects that have a folder `quiet` | No tree shows the folder |
| SET-S9.2 | 1 | Agent | Close Erfana. Write `{ broken` in the file. Start Erfana | Erfana starts with the default settings |
| SET-S9.3 | 1 | Agent | Look in `~/.erfana` | `settings.json.bak` has the broken text, so nothing is lost |
| SET-S9.4 | 2 | Agent | Open two Erfana windows. Change **Log level** in one. Restart both | Both show the new level |

## Test data

| File | Content or how to make it |
|---|---|
| `docs/breaks.md` | A heading, then a paragraph with two lines and no empty line between them |
| `web/index.html` | A page with a heading and two paragraphs |
| `web/remote.html` | A page with a picture from another host: `<img src="https://example.com/a.png">` |
| `notes.tmp`, `other.tmp`, `quiet/a.txt`, `logs/run.log` | One line in each |
| `~/.erfana/settings.json` | Your own file. Copy it first: `cp ~/.erfana/settings.json ~/.erfana/settings.before-test.json`. Put it back at the end |
| Whisper models | About 80 MB for **Tiny**. Erfana downloads them from the internet |
