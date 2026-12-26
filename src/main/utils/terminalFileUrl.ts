// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The file a `file://` hyperlink names. Programs put this computer's name in
 * the address (`ls --hyperlink` does), which only main knows; an address on any
 * other computer is refused, so a click never reaches out to a network share.
 */
import { fileURLToPath } from 'url'
import type { TerminalFileLink } from '../../shared/ipc/terminal-link-schema'
import { readFileAddress } from '../../shared/terminal/fileAddress'

/** This computer. */
export interface TerminalFileUrlHost {
  readonly hostname: string
  readonly platform: NodeJS.Platform
}

/** The path an address's path part names, or null: broken %-codes, an encoded separator, or no drive on Windows. */
function toPath(encoded: string, { platform }: TerminalFileUrlHost): string | null {
  try {
    return fileURLToPath(`file://${encoded}`, { windows: platform === 'win32' })
  } catch {
    return null
  }
}

/**
 * Find the file a `file://` address names.
 *
 * @param address - The hyperlink's destination, untrusted
 * @param host - {@link TerminalFileUrlHost}
 * @param isFile - Whether a local path is a file; asked only when the address ends like a place in a file
 * @returns The path in this platform's spelling, with the place in the file when
 *   the address gives one, or why there is none
 */
export async function resolveTerminalFileUrl(
  address: string,
  host: TerminalFileUrlHost,
  isFile: (path: string) => Promise<boolean>
): Promise<TerminalFileLink> {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return { refused: 'invalid' }
  }
  if (url.protocol !== 'file:') return { refused: 'invalid' }
  // The parser has already turned `localhost` into an empty host
  if (url.host !== '' && url.host.toLowerCase() !== host.hostname.toLowerCase()) return { refused: 'host' }

  const lineHash = url.hash.startsWith('#L') ? url.hash : ''
  const { whole, split } = readFileAddress(url.pathname + lineHash)
  const wholePath = toPath(whole.path, host)
  // A Windows name has no colon; asked for one, Windows looks for a hidden stream of the file
  const mayBeWhole = host.platform !== 'win32' && wholePath !== null
  if (!split || (mayBeWhole && (await isFile(wholePath)))) {
    return wholePath === null ? { refused: 'invalid' } : { ...whole, path: wholePath }
  }
  const path = toPath(split.path, host)
  return path === null ? { refused: 'invalid' } : { ...split, path }
}
