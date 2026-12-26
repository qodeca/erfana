// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { ILink, ILinkDecorations } from '@xterm/xterm'
import { terminalHover } from '../services/terminalHover'
import { isMenuClick } from '../utils/menuClick'

export interface TerminalFileLinkOptions {
  range: ILink['range']
  text: string
  /** The one file it names, or null while the click still has to find or ask which */
  path: string | null
  decorations?: ILinkDecorations
  open: () => void | Promise<void>
}

/** An xterm link for a file path: a click opens it, a right-click leaves it to the context menu. */
export function createTerminalFileLink({ range, text, path, decorations, open }: TerminalFileLinkOptions): ILink {
  return {
    range,
    text,
    decorations,
    activate: (event) => (isMenuClick(event) ? undefined : open()),
    hover: () => terminalHover.enter({ kind: 'file', text, path, open: () => void open() }),
    leave: () => terminalHover.leave()
  }
}
