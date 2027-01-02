# The three systems

What differs between macOS, Windows and Linux. The rows of a case have the mark `mac`, `win`, `win-arm64`, `linux` or `any`; a result counts only for the system where you saw it. Set up of the computer: `docs/testing/manual/machine-setup.md`.

**What is proven:** the commands ran on Windows 11 x64 over Remote Desktop. The macOS and Linux parts come from the notes of Cua Driver and from Erfana's own automated tests. Nobody has run them by hand yet. On these systems, trust the picture more than this page, and correct this page after the first round.

## Contents

- [All systems](#all-systems)
- [macOS](#macos)
- [Windows](#windows)
- [Linux](#linux)

## All systems

| | macOS | Windows | Linux |
|---|---|---|---|
| The program for `app start --installed` | `/Applications/Erfana.app` | `Erfana.exe` in its install folder | `/opt/Erfana/erfana`, or `release/<version>/linux-unpacked/erfana` |
| `mod` | Cmd | Ctrl | Ctrl |
| Path in an open dialog | `key cmd+shift+g`, type the path, `key enter`, look, `key enter` | Click the name field, type the path **in quotes**, `key enter`, look. If the dialog is still there, click its button | `key ctrl+l`, type the path, `key enter` |
| Shell in the test terminal | The user's own | Git Bash | The user's own |
| Roles of controls | Can have other names than on Windows: first try without `+role=` | As the cases say | As on macOS |

The words of a system dialog are in the language of the system: take them from `list all`. With several displays, keep the test window on the main one.

## macOS

- **Permissions:** the driver needs **Accessibility** and **Screen & System Audio Recording**. `cua-driver permissions grant` asks for them; only a person can answer. `health_report` shows both.
- The build in `out/` has the name **Electron** in the permission lists and in the menu bar. Screen capture in Erfana needs its own permission, and the app must start again after it.
- Never answer a keychain question. If one comes: `NOT RUN` (needs a person).
- A picture can have two pixels for each point of the screen. Always use the pixels of the picture; the tool counts them back.
- The menus of Erfana are in the menu bar at the top of the screen, outside the picture of the window. Use the keys of the menu items first, and `screen` to look. If a menu cannot be reached with `do`, its case is `NOT RUN` (tool).
- Files that Erfana downloads go into the real **Downloads** folder of the person, because macOS does not let an app move it. Delete only what the test downloaded, and keep that folder out of pictures.
- The tool stops for a system box only when it lies over Erfana, and it does not see the Dock as a cover. Keep the window away from the Dock and on the display where such boxes come up.
- When the last window is closed, the app can still run. `app status` says it.
- Do not put the test window into full screen, except for a case about that: it then has a space of its own.

## Windows

- **Remote Desktop** changes results. `app start` warns about it.
  - The pointer does not rest, so `hover`, `tip` and `hoverclick` move the window under it. They need the owner's mouse in the middle of the screen, not at an edge.
  - Nothing can be dragged from Explorer into Erfana, and the taskbar cannot be reached: needs a person at the computer.
  - The owner does not minimize or close the Remote Desktop window during the test: then the pictures can stop.
- The name of the user can stand in the path of a file dialog. Such a picture does not go into a public finding.
- The menus in the title bar: `key alt` shows them. Then `tap` the name of the menu, and use `key down` and `key enter` for an item. An open menu can lie outside the picture of the window: `screen` shows it. `key escape` closes it, and the first press after that can be lost. The arrow keys do not go from one open menu to the next one.
- The menu layer is off on Windows, so a menu over some web pages shows a still picture behind it. That is right.
- `app stop` asks Erfana to close. It can wait with a question about unsaved text or a busy terminal.

## Linux

- **Which session:** `app start` names it. On X11, the driver can place windows and use the mouse and keyboard. On Wayland, no program may place the window of another one: if `size` is refused, the owner makes the window big enough before the start, and you write its size into the report. Without them: `look` shows the size, and cases that need more room are `NOT RUN` (tool). Some desktops refuse keys or ask a person for permission.
- The menus: as on Windows, `key alt` shows them.
- For a round choose an X11 session, if the system has one. The cases about screenshots need both kinds: `TERM-S8.16` (Wayland) and `TERM-S8.17` (X11).
- **The list of controls is empty:** the accessibility service of the desktop is off. Run `cua-driver doctor`; the owner turns the service on (GNOME: `gsettings set org.gnome.desktop.interface toolkit-accessibility true`), then start the test Erfana again. Without it, `tap` and `look` can still work.
- The shell must belong to the person who is signed in at the screen. Over SSH the connection to the desktop can be missing.
- Not there by design: transcription on the computer, device-size screenshots. Saving a key needs a running keyring; without one Erfana says so. What else differs: `docs/build/linux.md` › What differs from macOS.
- Every release after v0.30.0-beta.1 has a `.deb` and an `.rpm`. To test a branch, build them with `npm run build:linux`.
