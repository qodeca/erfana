// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The link under the pointer in the window's one terminal, for its right-click
 * menu. The link providers report it; the menu reads it.
 *
 * @module services/terminalHover
 */

/** A web link. `hyperlink`: a program set it with OSC 8, so its text can differ from its destination. */
export interface HoveredWebLink {
  readonly kind: 'web'
  readonly url: string
  readonly hyperlink: boolean
}

/** A file path. `path` is null while several files, or none yet, match the text. */
export interface HoveredFile {
  readonly kind: 'file'
  readonly text: string
  readonly path: string | null
  /** Do what a click does */
  readonly open: () => void
}

export type HoveredLink = HoveredWebLink | HoveredFile

export class TerminalHover {
  private link: HoveredLink | null = null

  get current(): HoveredLink | null {
    return this.link
  }

  enter(link: HoveredLink): void {
    this.link = link
  }

  leave(): void {
    this.link = null
  }
}

export const terminalHover = new TerminalHover()
