// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Where the menu layer is switched on (#530 plan slice 12 "Go/no-go", plan
 * addendum; slice 1 probe results in `docs/adrs/0011-…md`).
 *
 * - **macOS**: go (the probe's (a)–(f) on an unlocked screen).
 * - **Linux**: go on X11 (xvfb, two runs). The layer is a view inside the
 *   main window, not a top-level window, so Wayland's placement limit does
 *   not apply to it (inferred – not probed under Wayland).
 * - **Windows**: not probed, so off: every surface keeps the still-picture
 *   path (slice 3). `ERFANA_MENU_LAYER=1` turns it on for a local check.
 *
 * `ERFANA_MENU_LAYER=0` turns it off anywhere – the fallback path on demand.
 */

/** The environment switch; `0` off, `1` on, anything else the platform default. */
export const MENU_LAYER_ENV = 'ERFANA_MENU_LAYER'

/**
 * Whether the menu layer runs on this platform.
 *
 * @param platform - `process.platform`
 * @param env - `process.env`
 * @returns `true` to build the layer views
 */
export function menuLayerSupported(platform: NodeJS.Platform, env: Readonly<Record<string, string | undefined>>): boolean {
  const forced = env[MENU_LAYER_ENV]
  if (forced === '0') return false
  if (forced === '1') return true
  return platform === 'darwin' || platform === 'linux'
}
