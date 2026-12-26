// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * systemPathBlock - the system folders in which a path named in the terminal is
 * neither reported (`file:validatePath`) nor opened for reading and writing
 * (`file:useFromTerminal`), and the spelling rules for the comparison.
 *
 * Whole folder names are compared, so `/usrdata` is not in `/usr`. Places where
 * users keep files stay open although a system folder holds them: temporary
 * folders, mounted volumes and home folders.
 *
 * Pure: the platform and the environment are passed in, so every platform's
 * rules run on every host.
 */
import { win32 } from 'path'

type Env = Readonly<Record<string, string | undefined>>

const POSIX_BLOCKED = [
  '/etc',
  '/private/etc',
  '/usr',
  '/bin',
  '/sbin',
  '/dev',
  '/var',
  '/private/var',
  '/System',
  '/Library'
]
const MAC_BLOCKED = [...POSIX_BLOCKED, '/cores']
const LINUX_BLOCKED = [...POSIX_BLOCKED, '/boot', '/run', '/proc', '/sys', '/lib', '/lib32', '/lib64', '/libx32']

/** Places of users inside those folders. `/var` is a link on macOS, so both spellings are listed. */
const MAC_OPEN = ['/var/folders', '/private/var/folders', '/var/tmp', '/private/var/tmp']
/**
 * `/var/home` holds the home folders of image-based distributions (Fedora
 * Silverblue), `/run/media` mounted volumes, `/run/user` a user's own temporary files.
 */
const LINUX_OPEN = ['/var/tmp', '/var/home', '/run/media', '/run/user']

const ROOT_HOME = '/root'

const WIN_FOLDER_VARIABLES = [
  'SystemRoot',
  'windir',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'ProgramData'
] as const

const WIN_FOLDER_NAMES = [
  'Windows',
  'Program Files',
  'Program Files (x86)',
  'ProgramData',
  'System',
  'System Volume Information',
  '$Recycle.Bin',
  'Recovery',
  'Boot'
] as const

/** The administrative share of a drive: `\\localhost\C$\x`, `\\127.0.0.1\C$\x`, with or without `\\?\UNC\`. */
const WIN_ADMIN_SHARE = /^(?:\\\\\?\\UNC\\|\\\\)(?:localhost|127\.0\.0\.1)\\([A-Za-z])\$(?=\\|$)/i
const WIN_EXTENDED_DRIVE = /^\\\\\?\\([A-Za-z]:)/
const WIN_DRIVE = /^[A-Za-z]:$/

/**
 * Map the spellings that name a local drive through another route to `X:\...`:
 * the administrative share and the `\\?\` extended form.
 */
export function normaliseWindowsSpelling(value: string): string {
  const share = WIN_ADMIN_SHARE.exec(value)
  if (share) return `${share[1].toUpperCase()}:${value.slice(share[0].length) || '\\'}`
  const extended = WIN_EXTENDED_DRIVE.exec(value)
  if (extended) return `${extended[1]}${value.slice(extended[0].length)}`
  return value
}

/** A folder from the environment, unless it is no absolute path or a whole drive, which would block everything. */
function usableWindowsFolder(value: string | undefined): value is string {
  return !!value && win32.isAbsolute(value) && win32.parse(value).root !== win32.normalize(value)
}

/**
 * The folders to refuse on this platform. On Windows they come from the
 * environment, with the usual names on `C:` and on the system drive as well.
 */
export function systemBlockedPrefixes(platform: NodeJS.Platform, env: Env): string[] {
  if (platform === 'win32') {
    const systemDrive = env.SystemDrive ?? ''
    const drives = WIN_DRIVE.test(systemDrive) ? ['C:', systemDrive] : ['C:']
    return [
      ...WIN_FOLDER_VARIABLES.map((name) => env[name]).filter(usableWindowsFolder),
      ...drives.flatMap((drive) => WIN_FOLDER_NAMES.map((name) => `${drive}\\${name}`))
    ]
  }
  if (platform === 'darwin') return MAC_BLOCKED
  // In a container the user often is root, and then /root is the home folder
  return isInFolder(env.HOME ?? '', ROOT_HOME) ? LINUX_BLOCKED : [...LINUX_BLOCKED, ROOT_HOME]
}

/** The places inside those folders that stay open. */
function openPlaces(platform: NodeJS.Platform): readonly string[] {
  if (platform === 'win32') return []
  return platform === 'darwin' ? MAC_OPEN : LINUX_OPEN
}

/** The form paths are compared in; only Linux tells `/Library` from `/library`. */
function comparable(value: string, platform: NodeJS.Platform): string {
  if (platform === 'linux') return value
  const spelled = platform === 'win32' ? win32.normalize(normaliseWindowsSpelling(value)) : value
  return spelled.toLowerCase()
}

/** `value` is `folder` or lies below it, by whole names. */
function isInFolder(value: string, folder: string, separator = '/'): boolean {
  const base = folder.endsWith(separator) ? folder.slice(0, -1) : folder
  return value === base || value.startsWith(base + separator)
}

/**
 * Whether any of the spellings of a path lies in a system folder.
 *
 * @param candidates - The same absolute path, without `..`, in each form worth checking (typed, canonical)
 */
export function isSystemPath(candidates: readonly string[], platform: NodeJS.Platform, env: Env): boolean {
  const separator = platform === 'win32' ? '\\' : '/'
  const blocked = systemBlockedPrefixes(platform, env)
  const open = openPlaces(platform)
  return candidates.some((candidate) => {
    const value = comparable(candidate, platform)
    const isIn = (folder: string): boolean => isInFolder(value, comparable(folder, platform), separator)
    return blocked.some(isIn) && !open.some(isIn)
  })
}
