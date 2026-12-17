// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Which project file a browser tab shows, worked out in main (#530 slice 13,
 * QG SEC-7). Never from the renderer and never from the page.
 *
 * A project page reaches a browser tab through its folder's loopback server
 * (ADR 0012): the tab's committed address is `http://127.0.0.1:<port>/<token>/…`,
 * and `LocalFileServers.displayAddress` – main's own server table – turns it
 * into the `file://` address the bar shows. So the committed main-frame
 * address is translated by that table, and only a `file:` result counts:
 *
 * - `file:` with an empty host – no UNC or SMB share (`file://server/share`);
 * - an `.html` or `.htm` path;
 * - confined like every comment file (`confineCommentFile`): absolute, its
 *   real path inside the project root's real path, not a link, an HTML name
 *   after links are followed – before any read of the file.
 *
 * Any other page – the web, an Erfana page, a served page outside the
 * project, a page the server table does not know – names no file.
 */
import { fileURLToPath } from 'node:url'
import { confineCommentFile } from '../../comments/commentFileAccess'

/** What the bar shows for a committed address: `LocalFileServers.displayAddress`. */
export type DisplayAddress = (url: string) => string | null

/** An `.html` or `.htm` path, any letter case. */
const HTML_PATH = /\.html?$/i

/**
 * The absolute path a `file://` address names, or null when it is not one
 * Add comment may use: another scheme, a host (UNC/SMB), not HTML, or a
 * malformed address.
 *
 * @param address - The address as the bar shows it.
 * @param platform - The path rules to read it with.
 */
export function localHtmlPathOf(address: string | null, platform: NodeJS.Platform = process.platform): string | null {
  if (address === null) return null
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if (url.protocol !== 'file:' || url.host !== '' || !HTML_PATH.test(url.pathname)) return null
  try {
    return fileURLToPath(url, { windows: platform === 'win32' })
  } catch {
    return null
  }
}

/** Why a URL fragment never matters to the file: `#section` is the same document. */
export function withoutFragment(url: string): string {
  const at = url.indexOf('#')
  return at < 0 ? url : url.slice(0, at)
}

/**
 * The confined real path of the project HTML file the committed address
 * `url` shows, or null (see the module header).
 *
 * @param url - The tab's committed main-frame address (`webContents.getURL()`).
 * @param projectRoot - The open project's root; null: no project, no file.
 * @param displayAddress - Main's server table.
 * @param platform - The path rules.
 */
export async function projectHtmlFileOf(
  url: string,
  projectRoot: string | null,
  displayAddress: DisplayAddress,
  platform: NodeJS.Platform = process.platform
): Promise<string | null> {
  if (projectRoot === null) return null
  const filePath = localHtmlPathOf(displayAddress(url), platform)
  if (filePath === null) return null
  try {
    const confined = await confineCommentFile({ realRoot: projectRoot, filePath }, { platform })
    return confined.ok ? confined.realPath : null
  } catch {
    return null
  }
}
