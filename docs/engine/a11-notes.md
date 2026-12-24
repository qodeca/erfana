<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
-->

# A11 – per-OS default, design cards and the one-UI check

Engine plan task A11 (`03` P12): what was built and what was checked, on 2026-12-20.

> **Changed 2026-12-24:** the per-OS table below no longer exists. The owner dropped the old engine, so `selectEngine` gives every window on Erfana's own build the `<webview>` page host ([identity.md](identity.md)). The section is kept as a record.

## Per-OS default table – the internal switch

- **No user setting** (owner decision Q-5: "No settings"). The only internal switch is the per-OS table `ENGINE_DEFAULT` in `src/main/services/browser/surface/engineSelector.ts`, plus the lock's `stock` entry.
- **Every OS is `view` today.** The plan says the table is "filled from the K/W rows; Windows unknown" (`plan/03` § 11, O-5), and no K/W row has been measured yet (PLAN M11). An OS moves to `webview` only on its rows; Windows stays on `view` "if its key/IME rows fail" (`plan/03` § 3.2, D-14). Flipping a value in a release is rollback level L-1 (PLAN § 5).
- **The table is read only after the earlier gates.** Stock Electron is always `view` (G-15), and nothing reaches the table while `WEBVIEW_BACKEND_READY` is `false`. The table is frozen and read through own keys only (`engineDefaultFor`), so an unexpected `platform` string such as `constructor` cannot read an inherited value.
- **Tests:** `engineSelector.test.ts` pins the table to `view` on macOS, Windows and Linux, checks it is frozen and covers exactly those three, and checks that inherited keys give no default. The G-15 test is unchanged.

## Design-system cards (`proposed`)

| Card | What it proposes |
|---|---|
| [Page-region label](../design-system/system/components/page-region-label/index.html) | The violet Select mode label over the page region, drawn as Erfana's DOM on the new engine – same look and place as today's label. The screen-reader sense of "page-region label" (`role="region"` with the page title) is not asked for: screen-reader support was dropped on 2026-12-20 |
| [Host-drawn bubble](../design-system/system/components/host-drawn-bubble/index.html) | The Select "…" bubble drawn by Erfana's window over the page on the new engine, until a Chromium-drawn bubble (fix 4) is measured (O-12) |

## One-UI-convention check

On the new engine the browser tab draws its menus, toasts, find bar and label in Erfana's DOM; the HTML preview keeps drawing them in the menu layer until it moves. Checked in `src/renderer/src/menuLayer/` and the DOM components:

| Surface | DOM (new engine) | Menu layer (preview, today's browser tab) | Same? |
|---|---|---|---|
| Menu | `DomMenuHost` → `MenuList`, `ContextMenu.css` | `MenuSurface` → `MenuList`, `ContextMenu.css` | Yes – held by `MenuList.parity.test.tsx` (roles, names, states, shortcuts, icons, test ids) |
| Toast | `ToastBody`, `Toast.css` | `ToastSurface` → `ToastBody`, `Toast.css` | Yes – one component |
| Find bar | `SearchBar`, `SearchBar.css` | `FindSurface`, `SearchBar.css` (a pointer-only drawing; the window keeps the keyboard) | Same stylesheet; two components, no parity test – a gap to close when A3 moves the browser find bar to the DOM |
| Select label | `SelectLabelRow`, class `erf-brw-select-label` | `LabelSurface`, class `erf-brw-select-label` | Yes – one class from one stylesheet |

The menu layer page imports these stylesheets itself (`menuLayer/main.tsx`), so a style change reaches both painters.
