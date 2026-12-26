// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The file a `file://` hyperlink names. Programs put this computer's name in
 * the address (`ls --hyperlink` does), which only main knows; an address on any
 * other computer is refused, so a click never reaches out to a network share.
 */
import { fileURLToPath } from 'url'
import type { TerminalFileLink } from '../../shared/ipc/terminal-link-schema'

/** A place in the file, as the terminal's printed addresses give it: `#L12`, `:12` or `:12:5`. */
const HASH_LINE = /^#L(\d{1,6})\b/
const PATH_POSITION = /:(\d{1,6})(?::(\d{1,6}))?$/

/** This computer. */
export interface TerminalFileUrlHost {
  readonly hostname: string
  readonly platform: NodeJS.Platform
}

/**
 * Read a `file://` address.
 *
 * @param address - The hyperlink's destination, untrusted
 * @param host - {@link TerminalFileUrlHost}
 * @returns The path in this platform's spelling, with the place in the file when
 *   the address gives one, or why there is none
 */
export function parseTerminalFileUrl(address: string, host: TerminalFileUrlHost): TerminalFileLink {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return { refused: 'invalid' }
  }
  if (url.protocol !== 'file:') return { refused: 'invalid' }
  // The parser has already turned `localhost` into an empty host
  if (url.host !== '' && url.host.toLowerCase() !== host.hostname.toLowerCase()) return { refused: 'host' }

  const position = PATH_POSITION.exec(url.pathname)
  const line = position?.[1] ?? HASH_LINE.exec(url.hash)?.[1]
  const encoded = position ? url.pathname.slice(0, position.index) : url.pathname
  try {
    return {
      path: fileURLToPath(`file://${encoded}`, { windows: host.platform === 'win32' }),
      ...(line !== undefined && { line: Number(line) }),
      ...(position?.[2] !== undefined && { column: Number(position[2]) })
    }
  } catch {
    // Broken %-codes, an encoded separator, or no drive on Windows
    return { refused: 'invalid' }
  }
}
