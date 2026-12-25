# Linux packages

Erfana builds as a `.deb` (Debian, Ubuntu) and an `.rpm` (Fedora, openSUSE), for x64 only. The packages are built locally. No release workflow builds, signs or publishes them yet.

## Build

You need an x64 Linux machine with Docker (or Podman: `ERFANA_CONTAINER_ENGINE=podman`). No packaging tool has to be installed.

```bash
npm run build:linux
```

Output, in `release/<version>/`:

| File | For |
|---|---|
| `erfana-<version>-amd64.deb` | Debian, Ubuntu 24.04 and newer |
| `erfana-<version>-x86_64.rpm` | Fedora, openSUSE |
| `linux-unpacked/` | The same app without a package, for tests |

The build runs in an Ubuntu 24.04 container (`scripts/linux-package/Dockerfile`). node-pty is compiled there, so the packages work on systems at least as new as Ubuntu 24.04 (glibc 2.39). The container has its own `node_modules` and `out/`; yours stay as they are.

## Install

Install the file with the system package tool, as an administrator: `apt install ./erfana-<version>-amd64.deb` on Debian and Ubuntu, `dnf install ./erfana-<version>-x86_64.rpm` on Fedora.

The app goes to `/opt/Erfana`, with the command `erfana` and a menu entry that also offers **New Window**.

## Hardening

The packages get the same checks as the macOS and Windows builds (`scripts/fuses.js`): the [fuses](fuses.md), the packaging allowlist and the pinned `ffmpeg`. Two things differ:

- **asar integrity** – Electron checks the archive's hash only on macOS and Windows. On Linux the files belong to root, so a normal user cannot change them.
- **The Chromium sandbox** stays on. The install script uses user namespaces (a kernel feature that shuts a process in), adds an AppArmor profile on Ubuntu 24.04, or falls back to the `chrome-sandbox` helper. Never add `--no-sandbox`.

## What differs from macOS

| Feature | On Linux |
|---|---|
| Screenshots | Wayland: the desktop's own screenshot screen, through `xdg-desktop-portal`. X11: Erfana's own pickers, as on Windows |
| Saving an API key or a browser sign-in | Needs a running keyring (GNOME Keyring, KWallet). Without one Erfana does not save it, and says so |
| Transcription on the computer (whisper.cpp) | Not available: there is no published Linux binary. Settings says so; use the OpenAI backend |
| Spell check in the built-in browser | Works. Linux has no system spell checker, so the engine downloads the word list of your system's language from Google the first time |
| Device-size screenshots in the built-in browser | Keep the size of the panel ([built-in browser](../user-guide/reference/built-in-browser.md)) |

## Test the packages

`scripts/linux-package/smoke.mjs` drives a packaged app as a user does: it opens a project, runs a terminal command, imports a PDF and exports a PDF, and checks that the sandbox is on. With `--desktop` it also checks window focus, drag and drop, the keyring and the three screenshot buttons. `scripts/linux-package/gnome-session.sh` runs it in a private GNOME Wayland session that does not touch your own desktop.

`bash scripts/linux-package/verify-packages.sh` installs both packages in clean Ubuntu 24.04 and Fedora 45 containers and runs the same script there. It needs Podman without root. On a computer with SELinux (Fedora has it on), the Fedora container needs `ERFANA_VERIFY_SELINUX_OFF=1`: without it the save dialog's icon loader cannot start, and the dialog closes the app. The setting changes the test container only.
