// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { isMacOS } from './platform'

/**
 * Whether a click asks for the context menu: the right button, or Ctrl-click on
 * macOS. xterm activates a link on the release of any button, so every terminal
 * link handler drops these.
 */
export function isMenuClick(event: Pick<MouseEvent, 'button' | 'ctrlKey'>): boolean {
  return event.button === 2 || (event.ctrlKey && isMacOS())
}
