// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.

/**
 * Erfana's window in the answer of GNOME Shell's `GetWindows`, or null when the desktop shows none.
 *
 * @param {string} answer - What `gdbus call … GetWindows` printed: `({uint64 7: {'wm-class': <'erfana'>, …}},)`
 * @returns {{ protocol: 'Wayland' | 'X11' } | null}
 */
export function appWindow(answer) {
  for (const [window] of answer.matchAll(/\d+: \{'[^}]*\}/g)) {
    if (!/'wm-class': <'erfana'>/i.test(window)) continue
    return { protocol: /'client-type': <(?:uint32 )?0>/.test(window) ? 'Wayland' : 'X11' }
  }
  return null
}
