# Linux packages

Erfana has a `.deb` and an `.rpm`, for x64 only. Every release after v0.30.0-beta.1 contains both ([how a release makes them](release.md#linux-packages)).

| System | Support |
|---|---|
| Ubuntu 24.04 and newer | Supported. Each release is tested on Ubuntu 24.04 |
| Fedora 45 | Supported. Each release is tested on it |
| Debian, openSUSE and others | The packages name these systems' libraries, but nobody tests them there |

There is no automatic update: install the newer package over the old one. Your settings and projects stay.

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

First [check the download](release.md#end-user-verification) against the signed `SHA256SUMS`: the packages have no signature of their own, and `dnf` can say so.

Install the file with the system package tool, as an administrator: `apt install ./erfana-<version>-amd64.deb` on Debian and Ubuntu, `dnf install ./erfana-<version>-x86_64.rpm` on Fedora.

The app goes to `/opt/Erfana`, with the command `erfana` and a menu entry that also offers **New Window**.

## Hardening

The build runs no install script of an npm package, only the steps that `build.sh` names. The packages get the same checks as the macOS and Windows builds (`scripts/fuses.js`): the [fuses](fuses.md), the packaging allowlist and the pinned `ffmpeg`. Two things differ:

- **asar integrity** – Electron checks the archive's hash only on macOS and Windows. On Linux the files belong to root, so a normal user cannot change them.
- **The Chromium sandbox** stays on. The install script uses user namespaces (a kernel feature that shuts a process in), adds an AppArmor profile on Ubuntu 24.04, or falls back to the `chrome-sandbox` helper. Never add `--no-sandbox`.

## What differs from macOS

Screenshots, camera photos and sound to transcribe go to `/tmp/erfana-<uid>`, a folder only you can open: `/tmp` itself is shared by every user of the machine.

| Feature | On Linux |
|---|---|
| Screenshots | Wayland: the desktop's own screenshot screen, through `xdg-desktop-portal`. X11: Erfana's own pickers, as on Windows |
| Saving an API key or a browser sign-in | Needs a running keyring (GNOME Keyring, KWallet). Without one Erfana does not save it, and says so |
| Transcription on the computer (whisper.cpp) | Not available: there is no published Linux binary. Settings says so; use the OpenAI backend |
| Spell check in the built-in browser | Works. Linux has no system spell checker, so the engine downloads the word list of your system's language from Google the first time |
| Device-size screenshots in the built-in browser | Keep the size of the panel ([built-in browser](../user-guide/reference/built-in-browser.md)) |

## Test the packages

`scripts/linux-package/smoke.mjs` drives a packaged app as a user does: it opens a project, runs a terminal command, imports a PDF and exports a PDF, and checks that the sandbox is on. With `--desktop` it also checks window focus, drag and drop, the keyring and the three screenshot buttons. `scripts/linux-package/gnome-session.sh` runs it in a private GNOME Wayland session that does not touch your own desktop (what your computer needs for that is at the top of the script):

```bash
scripts/linux-package/gnome-session.sh node scripts/linux-package/smoke.mjs \
  --app "$PWD/release/<version>/linux-unpacked/erfana" --input mutter --desktop
```

`bash scripts/linux-package/verify-packages.sh` installs both packages in clean Ubuntu 24.04 and Fedora 45 containers, runs the same script there, and then removes the package and checks that nothing stays behind. It needs Podman without root: Docker does not let a program make the user namespaces that the Chromium sandbox needs. Two more things happen there:

- **30 starts.** `starts.mjs` starts the app 30 times in a GNOME Wayland session without a graphics card, and asks the desktop each time if it shows the window. All 30 must. The fault of #722 depends on timing, so 30 good starts do not prove that it is gone: five more starts use `--disable-gpu`, where a version with the fault never showed its window. To repeat only this on your computer: `scripts/linux-package/gnome-session.sh --no-gpu --window-list node scripts/linux-package/starts.mjs --app <binary> --app-arg=--disable-gpu`.
- **The update**, when `ERFANA_VERIFY_UPDATE_FROM` names a folder with an older `.deb` and `.rpm`. `update.mjs` changes settings and opens a project in the old version, the new package goes in over it, and both must still be there.

On GitHub, `gh workflow run e2e-nightly.yml --ref <branch> -f part=linux-packages` builds the packages and runs all of this, as a release does.

On a computer with SELinux (Fedora has it on), the Fedora container needs `ERFANA_VERIFY_SELINUX_OFF=1`: without it the save dialog's icon loader cannot start, and the dialog closes the app. The setting changes the test container only.

## Traps

- **Never show a window only at `ready-to-show`.** Without a graphics card, Chromium may draw nothing for a hidden window. That event then never comes, and the app runs with no window. `src/main/utils/showWhenReady.ts` also shows the window when its page has loaded.
- **No monitor, no start.** In a Wayland session with no monitor connected, the app waits before it opens a window. It looks like a broken package and is not one. Look at `/sys/class/drm/*/status`, start the app with `--ozone-platform=x11`, or use `gnome-session.sh`, which has a screen of its own. Is a monitor connected? Then start the app from a terminal and read its output, or run `smoke.mjs`, which saves that output as `app.log`.
- **Never start a second keyring in your own session.** A keyring daemon opens its login socket at a fixed path in `/run/user/<uid>/` and takes over the one your desktop uses. `gnome-session.sh` hides that folder for this reason; keep it so.
- **Do not trust the name of the keyring.** `safeStorage.getSelectedStorageBackend()` names the keyring the desktop should have, also when none runs. `src/main/utils/linuxKeyring.ts` looks at the encrypted data. Use `isPubliclyReadable()` on data you just encrypted, or wait for `detectPublicPassword()` and then call `linuxStorageBackend()`.
- **Library lists.** The `depends` lists in `electron-builder.yml` replace electron-builder's own, which lack `libgbm` and `libasound`. When the engine needs a new library, add it to `deb.depends` and to `rpm.depends` (Fedora's name first, openSUSE's second). `verify-packages.sh` names only libraries that the main program links to. For one that loads later, or that only a native module needs, use the feature in the installed app.
- **The unpacked folder is not installed.** `linux-unpacked/` never ran the install script, so on Ubuntu 24.04 the system can refuse the sandbox. Install the `.deb` there.
