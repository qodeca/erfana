// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * volumeRoot – the folder where the drive that holds a path is mounted.
 *
 * A path on a drive that is not mounted answers ENOENT, the same as a deleted
 * folder. Only its volume root tells the two apart: it is missing as well.
 */

import { posix, win32 } from 'path'

/** Where macOS mounts drives and shares; its file system ignores letter case */
const MAC_MOUNT = /^\/Volumes\/[^/]+/i

/** Where Linux desktops (`/media`, `/run/media`, per user) and people (`/mnt`) mount them */
const LINUX_MOUNT = /^(?:\/media\/[^/]+\/[^/]+|\/run\/media\/[^/]+\/[^/]+|\/mnt\/[^/]+)/

/**
 * Pure: works on the text of the path only.
 *
 * @param path - Absolute path in the platform's own form
 * @returns The mount folder, drive root (`X:\`) or share root (`\\server\share\`); `/` for any other path
 */
export function volumeRoot(path: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') return win32.parse(win32.normalize(path)).root
  const mount = platform === 'darwin' ? MAC_MOUNT : LINUX_MOUNT
  return mount.exec(posix.normalize(path))?.[0] ?? '/'
}
