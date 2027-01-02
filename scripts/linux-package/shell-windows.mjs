// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.

/**
 * Erfana's main window in the answer of GNOME Shell's `GetWindows`, or null when the desktop shows none. A message
 * box of the app (its title is a sentence) and a hidden window do not count.
 *
 * @param {string} answer - What `gdbus call … GetWindows` printed: `({uint64 7: {'wm-class': <'erfana'>, …}},)`
 * @returns {{ protocol: 'Wayland' | 'X11' } | null}
 */
export function appWindow(answer) {
  for (const [window] of answer.matchAll(/\d+: \{'[^}]*\}/g)) {
    if (!/'wm-class': <'erfana'>/i.test(window) || !/'title': <'ERFANA\b/.test(window) || !/'is-hidden': <false>/.test(window)) continue
    return { protocol: /'client-type': <(?:uint32 )?0>/.test(window) ? 'Wayland' : 'X11' }
  }
  return null
}
