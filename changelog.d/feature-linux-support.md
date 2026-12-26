### Added

- **Erfana builds for Linux x64.** `npm run build:linux` makes a `.deb` (Debian, Ubuntu) and an `.rpm` (Fedora, openSUSE) in a container, with the same fuses and packaging checks as the other builds and the Chromium sandbox on. They are local builds; nothing is released yet.
- **Screenshots work on Linux.** Under Wayland the desktop's own screenshot screen takes the picture; under X11 Erfana shows the same pickers as on Windows.
- **The Claude Code status bar works on Linux.** The running session is found in `/proc`.
- **The Linux menu has About, and Maximize in place of a Zoom item that did nothing.**

### Changed

- **Spell check in the built-in browser is on for Linux too**, as on macOS and Windows. Linux has no checker of its own, so the engine downloads the word list of your system's language from Google the first time.
- **"Open in browser" uses your default browser on Linux**, not the app that opens `.html` files.

### Fixed

- **LibreOffice no longer keeps running on Linux after a document import hits its time limit.** (#388)
- **The built-in browser's folder is marked so that Dropbox skips it on Linux too.**

### Security

- **On Linux without a running keyring, Erfana refuses to save API keys and browser sign-ins.** Chromium then encrypts with a password that is public, while it still reports a keyring.
- **On Linux, files in the keyring folders, in Chrome, Chromium, Edge, Brave and Firefox profiles, and in more system folders are refused**, as their macOS and Windows counterparts are.

- **On Linux, screenshots, camera photos and sound to transcribe are kept in a folder that only you can open.** The system's temp folder is shared by every user of the machine.

### Internal

- **The three Linux e2e skips of #299 are gone**, and `scripts/linux-package/smoke.mjs` drives the packaged app on X11 or in a private GNOME Wayland session.
