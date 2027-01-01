<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Set up the machine

Do this one time, before the first manual test. Part A is for a person, and comes first. Part B is for the agent, alone. If an item is missing, write its cases as **NOT RUN** (no such machine).

**Contents:** [A1 A safe place](#a1-a-safe-place) · [A2 The computer](#a2-the-computer) · [A3 Programs](#a3-programs) · [A4 Accounts and keys](#a4-accounts-and-keys) · [A5 Permissions and a quiet screen](#a5-permissions-and-a-quiet-screen) · [B1 Backup](#b1-backup) · [B2 Test data](#b2-test-data) · [B3 Erfana](#b3-erfana) · [B4 Check](#b4-check) · [Put everything back](#put-everything-back)

## Part A – a person

### A1 A safe place

All copies of Erfana on one user account share the folder `~/.erfana`: settings, logs and the saved key. Only an Erfana from `npm run manual -- app start` has a home folder of its own, so the rules here about closing, backup and a saved key are not for it.

| Place | Use it for |
|---|---|
| A virtual machine, or a computer that nobody works on | Everything. The only right place for install and update (`SYS-S1`): on macOS all accounts share the folder **Applications**, so a second account does not protect the installed app |
| A separate user account | Everything except `SYS-S1` |
| Your own account | All chapters except `SYS-S1`, `SET-S5` and `TR-S1` to `TR-S3`. Those need an account with no saved key, and remove or replace the key |

Before the agent starts, save your work in every other Erfana and close it. The agent must not do this for you. If the agent itself runs in a terminal of Erfana, that copy stays open: then it cannot run the settings, crash and quit cases, and it runs the others in its own copy. For a full round start it in another terminal program.

A virtual machine often has no camera, one display and no real sleep. Run those cases on a real computer.

### A2 The computer

| Item | Needed by |
|---|---|
| macOS on Apple Silicon, or Windows 11 x64. A release needs both. Linux x64 with GNOME or KDE for the Linux packages | All; the cases with `mac`, `win` or `linux` |
| One display of 1920 × 1080 at 100%, or a scaled size near it. Larger pictures make small text and icons hard to hit | All |
| Linux: a Wayland session and an X11 session. Shell: `echo $XDG_SESSION_TYPE` says which one runs. One is missing: write its case as **NOT RUN** (no such machine) | `TERM-S8.16` (Wayland), `TERM-S8.17` (X11) |
| A mouse with a wheel and a middle button | Tabs, zoom, links; only for a person |
| A second display with another scale | `TERM-S8.3`, `SYS-S5` |
| A camera, and a second USB camera | `TERM-S9`, `BRW-S11.9` |
| A microphone | `BRW-S11` |
| A USB disk that you can erase | `SYS-S3.4`, `SYS-S3.5` |
| A network drive | `IMG-S3.9`, `TREE-S7.7`, `TREE-S7.8`, `ED-S9.12` |
| A person who can turn the network off and on | `IMP-S1.22`, `TR-S2.4`, `TR-S2.9`, `TR-S3.5` |
| A folder of a cloud program, and a second computer that uses it | `SYS-S3.6`, `SYS-S3.7` |

### A3 Programs

**macOS**, with [Homebrew](https://brew.sh/). Use your version manager for Node.js 24, not Homebrew's `node@24`:

```bash
xcode-select --install
brew install git python@3.12 ffmpeg openssl@3
brew install --cask libreoffice
```

**Windows**, in PowerShell. Nobody has tried these lines for this page yet; look for a name with `winget search` if one fails:

```powershell
winget install -e --id Git.Git
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Python.Python.3.12
winget install -e --id Gyan.FFmpeg
winget install -e --id TheDocumentFoundation.LibreOffice
winget install -e --id Microsoft.VisualStudio.2022.BuildTools
```

`node --version` must print 24 or higher. Add the C++ workload to the Build Tools as [Windows build](../../build/windows.md) says. Turn on **Developer Mode** (**Settings > System > For developers**), or the test links cannot be made.

**Linux**, as an administrator. Nobody has tried these lines for this page yet. Install Node.js 24 with your version manager:

```bash
# Ubuntu
apt install git build-essential python3 ffmpeg libreoffice openssl vim perl wl-clipboard xclip
# Fedora
dnf install git gcc-c++ make python3 ffmpeg-free libreoffice openssl vim-enhanced perl wl-clipboard xclip
```

To build the packages you also need Docker or Podman ([Linux packages](../../build/linux.md)).

**Cua Driver**, on every system. It controls the mouse, the keyboard and the screen, so take it only from its maker ([trycua/cua](https://github.com/trycua/cua)). The project works with one version only, `PINNED_VERSION` in `scripts/run-ui-driver.mjs`; any other one is refused. Nobody has tried these lines for this page yet. Install [cosign](https://github.com/sigstore/cosign) first: with it the installer checks the signature, and without it these lines stop. They also keep the installer from changing the settings of your AI agents, because `.mcp.json` starts the driver:

```bash
# macOS and Linux. Put the pinned version in place of VERSION
curl -fsSL https://cua.ai/driver/install.sh -o .local/cua-install.sh
CUA_DRIVER_RS_VERSION=VERSION CUA_DRIVER_NO_CONNECT=1 CUA_DRIVER_NO_SKILLS=1 CUA_DRIVER_RS_TELEMETRY_ENABLED=false bash .local/cua-install.sh --require-signature
```

```powershell
# Windows. Put the pinned version in place of VERSION
irm https://cua.ai/driver/install.ps1 -OutFile .local/cua-install.ps1
$env:CUA_DRIVER_RS_VERSION = "VERSION"; $env:CUA_DRIVER_NO_CONNECT = "1"; $env:CUA_DRIVER_NO_SKILLS = "1"; $env:CUA_DRIVER_RS_TELEMETRY_ENABLED = "false"
pwsh -File .local/cua-install.ps1 -NoAutoStart -RequireSignature
```

Read the file before you run it. Do not run `cua-driver update --apply`: it installs the newest version.

| Program | Needed by |
|---|---|
| Cua Driver | All cases that an agent does |
| Git, Node.js 24, Python 3 and the C++ tools | All. They build Erfana and make the test data |
| ffmpeg, with `ffprobe` | Pictures, sound and video of the images and transcription cases, `BRW-S10.10` |
| LibreOffice | `IMP-S3` and its files. `IMP-S3.2` to `IMP-S3.4` need a machine **without** it |
| OpenSSL. Git for Windows contains it | `BRW-S13` |
| `vim` and `perl`. macOS and Git for Windows contain them | `TERM-S3.14`; `PV-S9`, `MM-S1`, `MM-S3`, `UX-S5` |
| A word processor, a PDF viewer, a web browser with an empty profile as the default browser | Exports (`EX-S1.15`), and links that leave Erfana |
| A program that shows network traffic, such as Little Snitch or Wireshark | `TR-S3.2`, `SYS-S13.4` |

### A4 Accounts and keys

Never give a password or a key to the agent.

| Item | Needed by |
|---|---|
| Claude Code, installed and signed in. It uses a paid service | `CC-S1`, `CC-S2` and the other **Person** cases with a real agent |
| An OpenAI API key made only for this test, with a small spending limit. Delete it after the test | `TR-S3` |

### A5 Permissions and a quiet screen

**For the agent.** The computer-use tool is `ui-driver` from `.mcp.json` (Cua Driver), on every system; use no other one. The program that runs the computer-use tool must see and control the screen. macOS: **System Settings > Privacy & Security**, turn it on under **Accessibility** and **Screen & System Audio Recording**, then start that program again. Allow the agent to use Erfana and the file manager.

**For Erfana.** A development build has the name **Electron** in these lists.

| Permission (macOS) | When | Needed by |
|---|---|---|
| Screen recording | Allow it, then start the app again. `TERM-S8.8` to `TERM-S8.11` start without it | `TERM-S8` |
| Camera | Allow it when the system asks. `TERM-S9.6` refuses it | `TERM-S9`, `BRW-S11.9` |
| Microphone | Leave it unset: the case answers the question | `BRW-S11` |

**A quiet screen:**

- Turn notifications off, and stop automatic system updates for the day.
- Stop the display from sleeping and the screen from locking. Turn this on again for `SYS-S4`.
- Close windows with private content, and programs that change windows, the clipboard or shortcuts.
- For `SYS-S6` add the input source **Chinese (Pinyin)** or **Japanese**, a Polish keyboard, and a German or French one.

**Tell the agent:** which place of A1 this is, which items of A2 are missing, and if another Erfana runs.

## Part B – the agent

Run all commands in the folder of the Erfana repository. They are the same in every shell.

### B1 Backup

With Erfana closed, before the first start of the app under test:

```bash
npm run manual -- backup
```

It copies the settings and the saved key files to `~/.erfana.before-test` and does not read or print them. A second run changes nothing, so it can never save the changes of a test.

It does not keep the list of recent projects. The list keeps the 50 newest projects, and the Home tab shows only as many as fit in the window. So the test projects take the first places, and the tester's own projects can move out of view. No project is changed: open it again with **Change project**. Tell the person this before the first case.

### B2 Test data

```bash
npm run manual -- setup
```

It makes `.local/erfana-manual` with all test projects, and one file `~/erfana-manual-test.md`. You can run it again: it repairs what is missing. The folder is in the git-ignored `.local/` of this checkout, as all temporary files are. The one file in the home folder is there because a case needs a path that starts with `~/`. The tool writes and deletes only in a folder that has its own marker file.

It needs less than 2 minutes and about 600 MB. Two files are 251 MB and 60 MB, and two folders have more than 10,000 files.

| Folder in `.local/erfana-manual` | Used by |
|---|---|
| `smoke` | [Smoke set](./smoke.md) |
| `proj-a`, `proj-b`, `proj-gone`, `p1` to `p6`, `links` | App, windows and projects |
| `tree-test`, `tree-big`, `tree-huge`, `git-many`, `no-md` | Project tree |
| `editor-test` | Editor |
| `preview-test` | Markdown preview, HTML preview, browser tab, same look |
| `manual-test`, with `sources` for the imports | Terminal, images and import, settings |
| `risk-test`, `Mój projekt 😀` | The system, and what can go wrong |
| `outside`, `exports`, `downloads` | Things that are not in a project; what you export and download |

What is in each file: `scripts/manual-test/projects/`.

**Servers.** `npm run manual -- serve start <name>` starts one in the background, `serve stop <name>` stops it, `serve status` shows all. Each answers only on this computer and writes its requests to `.local/erfana-manual/.logs/<name>.log`.

| Name | Port | What it is |
|---|---|---|
| `pages` | 8124 | The web pages of `preview-test`: browser tab, Markdown preview |
| `login` | 8125 | A page that asks for a sign-in, and a slow page |
| `cert` | 8126 | `https` with a certificate that nobody trusts |
| `downloads` | 8127 | Files to download |
| `term` | 8128 | The web pages of `manual-test`: links in the terminal |
| `remote` | 8129 | "Another host" for the HTML preview, settings and export |

### B3 Erfana

| What you test | What to do |
|---|---|
| A change, before the release | `npm run doctor`: no row says `fail`. Then `npm ci` and `npm run dev` in the background. If `npm ci` fails on Windows in `node-pty`, stop and tell a person: without it there is no terminal ([Windows build](../../build/windows.md)) |
| A packaged build of a change (`APP-S5`) | macOS: `npm run build:mac:test`; the app has the name **Erfana (TEST BUILD)**. Windows: write **NOT RUN** until there is an installer. Linux: `npm run build:linux`, then start `release/<version>/linux-unpacked/erfana` |
| A release | The file from [GitHub Releases](https://github.com/qodeca/erfana/releases): `.dmg` for macOS, `-setup.exe` for Windows. A person installs it. `SYS-S1.5` also needs the release before it |

Write the process number of your Erfana in `state.md`.

**On Windows** start it from Git Bash with a full path to the shell: `SHELL='C:\Program Files\Git\bin\bash.exe' npm run dev`. Erfana's terminal then runs Git Bash. In PowerShell `cat` and `tee` are not programs, so the echo agent does not work there. Only `TERM-S12` uses other shells.

Then, in Erfana:

1. Make the window 1400 × 900.
2. For `TR-S2` only: **Settings > Transcription**, **Local (whisper.cpp)**, the model **Tiny**, **Download model** (about 80 MB).

### B4 Check

```bash
npm run manual -- check
```

It compares every test file, looks for the programs, and starts and stops each server. `READY` means that all is there. `MISSING` names the item and the cases that need it. `KEY` means that this account has a saved key: in an Erfana without `app start`, do not run `SET-S5` and `TR-S1` to `TR-S3`.

Then look at the screen:

1. Erfana starts and shows the welcome view.
2. **Settings > Import tools** says that LibreOffice was found.
3. You take a screenshot, click **Settings** in Erfana, zoom into the page and read the names of the sections. If the picture is empty or the click does nothing, a permission of A5 is missing: ask the person.

The machine is ready now. Start with the [smoke set](./smoke.md). A fault there is a finding about Erfana, not about the machine.

## Put everything back

The agent:

1. Do what is left under "To undo" in `state.md`.
2. Quit your Erfana.
3. Check that Erfana is closed, because a running Erfana writes its settings over the restored ones. `npm run manual -- restore` puts the settings and the saved key back. A line with `LOOK` needs a person.
4. `npm run manual -- clean` stops the servers and deletes `.local/erfana-manual`. It refuses a folder that it did not make, and a folder whose server still runs.

The person: delete the test key at OpenAI, delete the Whisper model file if it was not there before (`~/Library/Application Support/erfana/whisper/models`, Windows: `%APPDATA%\erfana\whisper\models`), take back the permissions of the agent, and turn notifications, sleep and updates on again.
