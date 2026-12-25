<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Set up the machine

Do this one time, before the first manual test. It makes a clean computer ready for every chapter of the [manual test scenarios](./README.md). At the end, [check the setup](#8-check-the-setup) shows what is missing.

You do not need all of it for a small test. The last column of each table says which cases need the item. If you do not have an item, mark those cases **NOT RUN** with the reason.

## 1. Choose a safe place

All copies of Erfana on one user account share the folder `~/.erfana` (settings, logs, saved key). A test of the settings changes them for each copy. So choose one:

| Place | Use it for |
|---|---|
| A separate user account or a virtual machine – recommended | Everything. It is the only right place for install and update (`SYS-S1`) and for the settings chapter |
| Your own account | Single chapters. Save your settings first (step 7), and close every other Erfana for the settings chapter |

A virtual machine often has no camera, one display and no real sleep. Run those cases on a real computer.

If the test agent itself runs in a terminal of Erfana, it cannot close every other Erfana. Run it in another terminal program for the settings, crash and quit cases.

## 2. The computer

| Item | Needed by |
|---|---|
| macOS on Apple Silicon, or Windows 11 x64. A release needs both | All; `Mac` and `Win` cases |
| A mouse with a wheel and a middle button | Tabs, zoom, links |
| A second display, best with another scale (100% and 200%) | `TERM-S8.3`, `SYS-S5` |
| A camera, and a second USB camera | `TERM-S9` |
| A microphone | `BRW-S11` |
| A USB disk that you can erase | `SYS-S3.4`, `SYS-S3.5` |
| A network drive | `IMG-S3.9`, `TREE-S7.7`, `TREE-S7.8` |
| A folder of a cloud program, and a second computer that uses it | `SYS-S3.6`, `SYS-S3.7` |

## 3. Programs

**macOS**, with [Homebrew](https://brew.sh/):

```bash
xcode-select --install
brew install git node@24 python@3.12 ffmpeg openssl@3
brew install --cask libreoffice
```

Homebrew does not put `node@24` on the path by itself. Do what it prints at the end of the install, or use the version manager that you have.

**Windows**, in PowerShell. Nobody has tried these four lines for this page yet; check a name with `winget search` if one fails:

```powershell
winget install -e --id Git.Git
winget install -e --id Python.Python.3.12
winget install -e --id Gyan.FFmpeg
winget install -e --id TheDocumentFoundation.LibreOffice
```

| Program | Why | Needed by |
|---|---|---|
| Git | Shows on the disk what the app changed | All |
| Python 3 | The small web servers and some test files | Previews, browser tab, terminal |
| ffmpeg | Makes the test pictures, sound and video | Images, transcription |
| LibreOffice | Imports Office files, and makes some test files | `IMP-S3` and its test data. `IMP-S3.2` to `IMP-S3.4` need a machine **without** it |
| OpenSSL | The certificate server | `BRW-S13` |
| A second terminal program, a text editor, a PDF viewer, a web browser | Look at the result outside Erfana | All |
| A program that shows network traffic, such as Little Snitch or Wireshark | Shows what leaves the computer | `TR-S3.2`, `SYS-S13.4` |

On Windows, run the commands of the chapters in Git Bash. There write `python` where a chapter says `python3`. Turn on **Developer Mode** (**Settings > System > For developers**), or the test links cannot be made; then run `export MSYS=winsymlinks:nativestrict` in Git Bash before `ln -s`. `say` and `hdiutil` exist only on macOS: record a short sentence of your own for `speech.mp3`.

## 4. Erfana

| What you test | What to do |
|---|---|
| A change, before the release | Follow [Getting started](../../getting-started.md#1-clone-and-install) (Windows: [Windows build](../../build/windows.md)). It needs Node.js 24. Then run `npm ci` and `npm run dev` |
| A release | Get the file from [GitHub Releases](https://github.com/qodeca/erfana/releases): `.dmg` for macOS, `-setup.exe` for Windows. For `SYS-S1.5` get the release before it too |

Then, in Erfana:

1. In **Settings > Transcription** choose **Local (whisper.cpp)** and the model **Tiny**, and select **Download model** (about 80 MB). Only transcription needs it (`TR-S2`).
2. Put all other settings on their defaults.

## 5. Accounts and keys

Only a person does this. Never give a password or a key to a test agent.

| Item | Needed by |
|---|---|
| Claude Code, installed and signed in. Check with `claude --version`. It uses a paid service | `CC-S1`, `CC-S2`, `TERM-S2.15`, `PT-S3.8` |
| An OpenAI API key made only for this test, with a small spending limit. Delete it after the test | `TR-S3` |

All other prompt cases use `cat` or `tee` in place of an agent and cost nothing.

## 6. System settings and permissions

**For the test agent.** The program that runs the computer-use tool needs permission to see and to control the screen. On macOS: **System Settings > Privacy & Security**, then turn the program on under **Accessibility** and under **Screen & System Audio Recording**. Start this program again after it. Allow the agent to use Erfana and the file manager.

**For Erfana.** A development build has the name **Electron** in these lists, not Erfana.

| Permission (macOS) | When | Needed by |
|---|---|---|
| Screen recording | Allow it, then start the app again. `TERM-S8.8` to `TERM-S8.11` start without it | `TERM-S8` |
| Camera | Allow it when the system asks. `TERM-S9.6` refuses it | `TERM-S9` |
| Microphone | Leave it unset: the case answers the question | `BRW-S11` |
| Files in Documents, Desktop, Downloads | Not needed when the test folder is in your home folder | – |

**For a quiet screen.** These stop false faults:

- Turn notifications off (Focus or Do not disturb), and stop automatic system updates for the day.
- Stop the display from sleeping and the screen from locking. Turn this on again for `SYS-S4`.
- Close windows with private content: the captures take the whole screen.
- Turn off programs that change windows, the clipboard or shortcuts. They can take a key before Erfana gets it.
- Set the display to its normal scale, and connect one display, except where a case says otherwise.

**For languages.** Add the input source **Chinese (Pinyin)** or **Japanese**, a Polish keyboard, and a German or French one (`SYS-S6`).

## 7. Test folder and backup

1. Save your settings: `cp ~/.erfana/settings.json ~/.erfana/settings.before-test.json`. A new account has no such file yet.
2. Make the base folder outside the repository: `mkdir -p ~/erfana-manual`.
3. Make the projects below in it. The section **Test data** at the end of each chapter says what is in the files.
4. In each project run `git init`, `git add -A` and `git commit -m "Test data"`, unless its chapter says not to. If Git asks who you are, set a test name in this project only: `git config user.name "Test User"` and `git config user.email test@example.com`.

| Folder in `~/erfana-manual` | Made by the test data of |
|---|---|
| `proj-a`, `proj-b`, `proj-gone`, `p1` to `p6`, `link-to-ssh` | [App, windows and projects](./app-and-projects.md#test-data) |
| `tree-test`, `tree-big`, `tree-huge`, `git-many`, `no-md` | [Project tree](./project-tree.md#test-data) |
| `editor-test` | [Editor](./editor.md#test-data) |
| `preview-test` | [HTML preview](./html-preview.md#test-data), [Markdown preview](./markdown-preview.md#test-data), [browser tab](./browser-tab.md#test-data) and [same look](./consistency.md#test-data): one project with `md/`, `assets/`, `web/` and `tools/`. "The test project" in these chapters means this one |
| `manual-test`, `sources`, `exports` | [Terminal](./terminal.md#test-data), [images and import](./images-import-export.md#test-data) and [settings](./settings.md#test-data) |
| `outside`, `outside.html`, `outside.md` | Shared by the tree, terminal, preview and risk chapters: things that are not in a project |
| `risk-test` | [The system, and what can go wrong](./system-and-risks.md#test-data) |

Some files are large: 251 MB, 60 MB, 51 MB and 27 MB. Two folders have more than 10,000 files. Keep the base folder out of a cloud folder and out of the backup.

**Servers.** Each one answers only on this computer. Start it when its chapter starts, and stop it with <kbd>⌃C</kbd> / <kbd>Ctrl+C</kbd>.

| Port | Server | Chapter |
|---|---|---|
| 8124 | `python3 -m http.server 8124 --bind 127.0.0.1 --directory web` | Browser tab, Markdown preview and terminal, each in its own project |
| 8124 | `python3 tools/server.py`. Not at the same time as the line above | HTML preview |
| 8125 | `python3 tools/auth.py` | Browser tab: sign-in and slow pages |
| 8126 | `openssl s_server …` | Browser tab: certificates |
| 8127 | `python3 tools/files.py` | Browser tab: downloads |

## 8. Check the setup

Run this on macOS in a terminal, or on Windows in Git Bash. Each line must say `ok`; a line with `MISSING` or `BUSY` names what to repair.

```bash
for t in git node python3 ffmpeg soffice openssl claude; do
  command -v "$t" >/dev/null 2>&1 && echo "ok       $t" || echo "MISSING  $t"
done
for p in 8124 8125 8126 8127; do
  curl -s -o /dev/null -m 2 "http://127.0.0.1:$p/"; [ $? -eq 7 ] && echo "ok       port $p" || echo "BUSY     port $p"
done
for d in proj-a proj-b tree-test editor-test preview-test manual-test risk-test sources outside; do
  [ -d "$HOME/erfana-manual/$d" ] && echo "ok       $d" || echo "MISSING  $d"
done
```

On Windows `python3` and `soffice` can be missing in this list although they work: use `python`, and see **Settings > Import tools** for LibreOffice.

Then look with your eyes:

1. Erfana starts and shows the welcome view.
2. **Settings > Import tools** says that LibreOffice was found.
3. **Settings > Transcription** says that the **Tiny** model is ready.
4. The test agent takes one screenshot and clicks **Settings** in Erfana. If the picture is empty or the click does nothing, a permission of step 6 is missing.
5. Run [the smoke set](./README.md#the-smoke-set). When it passes, the machine is ready.

## 9. Put everything back

1. Quit Erfana and stop the servers.
2. Put your settings back: `mv ~/.erfana/settings.before-test.json ~/.erfana/settings.json`.
3. In **Settings > Transcription** remove the test key, and delete the key at OpenAI.
4. Delete `~/erfana-manual`, `~/erfana-manual-test.md`, the downloaded test files, and `key.pem` and `cert.pem`. Look at each path before you delete it.
5. Take back the permissions that you gave only for the test, and turn notifications, sleep and updates on again.
