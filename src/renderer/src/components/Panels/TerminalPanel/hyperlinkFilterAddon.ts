// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Keeps hyperlinks Erfana does not open (`vscode://…`, `mailto:…`) out of the
 * terminal; their text stays as plain text.
 *
 * xterm has one switch for every scheme but http, and Erfana needs it on for
 * `file://`. Left alone, a link of any other scheme would then cover the text
 * below it: tools that wrap a printed path in an editor's own address would make
 * that path unclickable.
 *
 * @module TerminalPanel/hyperlinkFilterAddon
 */
import type { IDisposable, ITerminalAddon, Terminal } from '@xterm/xterm'
import { hyperlinkKind } from './hyperlinkKind.logic'

/** The escape sequence that starts a hyperlink (`params;address`) or, with no address, ends one. */
const OSC_HYPERLINK = 8

export class HyperlinkFilterAddon implements ITerminalAddon {
  private registration: IDisposable | null = null
  private linkOpen = false

  activate(terminal: Terminal): void {
    // True: handled here, xterm does not see it
    this.registration = terminal.parser.registerOscHandler(OSC_HYPERLINK, (data) => {
      const address = data.slice(data.indexOf(';') + 1)
      // One that follows an unfinished link must reach xterm, or that link would
      // go on over its text. A click on it is refused (terminalLinks).
      if (address !== '' && !this.linkOpen && hyperlinkKind(address) === null) return true
      this.linkOpen = address !== ''
      return false
    })
  }

  dispose(): void {
    this.registration?.dispose()
    this.registration = null
  }
}
