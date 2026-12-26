// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { isSystemPath, normaliseWindowsSpelling, systemBlockedPrefixes } from './systemPathBlock'

const env = {
  SystemRoot: 'D:\\WINNT',
  ProgramFiles: 'D:\\Programs',
  'ProgramFiles(x86)': 'D:\\Programs (x86)',
  ProgramData: 'D:\\Data'
}

describe('normaliseWindowsSpelling', () => {
  it.each([
    ['\\\\localhost\\C$\\Windows\\x', 'C:\\Windows\\x'],
    ['\\\\LOCALHOST\\c$\\Windows', 'C:\\Windows'],
    ['\\\\127.0.0.1\\D$\\Data', 'D:\\Data'],
    ['\\\\?\\UNC\\localhost\\C$\\Windows\\x', 'C:\\Windows\\x'],
    ['\\\\localhost\\C$', 'C:\\'],
    ['\\\\?\\C:\\Windows', 'C:\\Windows'],
    ['C:\\Windows', 'C:\\Windows'],
    ['\\\\srv\\C$\\Windows', '\\\\srv\\C$\\Windows']
  ])('%s -> %s', (input, expected) => {
    expect(normaliseWindowsSpelling(input)).toBe(expected)
  })
})

describe('isSystemPath (win32 flavour)', () => {
  it('builds the list from the environment, keeping the usual C: folders as well', () => {
    const list = systemBlockedPrefixes('win32', env)
    expect(list).toEqual(expect.arrayContaining(['D:\\WINNT', 'D:\\Programs', 'D:\\Programs (x86)', 'D:\\Data', 'C:\\Windows']))
  })

  it.each([
    'D:\\WINNT\\System32\\cmd.exe',
    'd:\\winnt\\system32',
    'D:\\Programs (x86)\\app\\a.exe',
    'D:\\Data\\x',
    '\\\\localhost\\D$\\WINNT\\system32',
    '\\\\127.0.0.1\\C$\\Windows\\System32',
    '\\\\?\\UNC\\localhost\\C$\\Windows',
    'C:\\Windows\\x'
  ])('blocks %s', (value) => {
    expect(isSystemPath([value], 'win32', env)).toBe(true)
  })

  it.each(['D:\\work\\proj\\a.md', '\\\\localhost\\D$\\work\\a.md', '\\\\srv\\C$\\Windows\\x'])(
    'allows %s',
    (value) => {
      expect(isSystemPath([value], 'win32', env)).toBe(false)
    }
  )

  it('falls back to the C: folders without an environment', () => {
    expect(isSystemPath(['C:\\Windows\\x'], 'win32', {})).toBe(true)
    expect(isSystemPath(['C:\\Users\\a'], 'win32', {})).toBe(false)
  })

  it.each([
    'C:\\Program Files (x86)\\app\\a.ini',
    'C:\\System Volume Information\\x',
    'C:/Windows/x',
    'E:\\Windows\\x',
    'E:\\ProgramData\\x'
  ])('blocks %s by its usual name on C: and on the system drive', (value) => {
    expect(isSystemPath([value], 'win32', { SystemDrive: 'E:' })).toBe(true)
  })

  it.each(['C:\\WindowsApps-notes\\a.md', 'C:\\Program Files old\\a.md', 'C:\\Users\\a\\Windows\\a.md', 'F:\\Windows\\a.md'])(
    'allows %s, which only looks like a system folder',
    (value) => {
      expect(isSystemPath([value], 'win32', { SystemDrive: 'E:' })).toBe(false)
    }
  )

  it('ignores a variable that names a whole drive or no absolute path', () => {
    expect(isSystemPath(['D:\\work\\a.md'], 'win32', { ProgramData: 'D:\\', SystemRoot: 'work' })).toBe(false)
  })

  it('checks every spelling it is given', () => {
    expect(isSystemPath(['C:\\work\\link\\x', 'C:\\Windows\\x'], 'win32', {})).toBe(true)
  })
})

describe('isSystemPath (POSIX)', () => {
  it('blocks the system folders on either spelling', () => {
    expect(isSystemPath(['/etc/hosts'], 'linux', {})).toBe(true)
    expect(isSystemPath(['/private/etc/hosts'], 'darwin', {})).toBe(true)
    expect(isSystemPath(['/home/a/x', '/etc/hosts'], 'linux', {})).toBe(true)
    expect(isSystemPath(['/home/a/x'], 'linux', {})).toBe(false)
  })

  it.each<[NodeJS.Platform, string]>([
    ['darwin', '/var/db/x'],
    ['darwin', '/private/var/log/system.log'],
    ['darwin', '/library/Preferences/x'],
    ['linux', '/var/lib/dpkg/status'],
    ['linux', '/boot/grub/grub.cfg'],
    ['linux', '/root/.bashrc'],
    ['linux', '/proc/self/environ'],
    ['linux', '/run/systemd/x'],
    ['linux', '/lib64/x.so'],
    ['linux', '/etc']
  ])('%s blocks %s', (platform, value) => {
    expect(isSystemPath([value], platform, { HOME: '/home/a' })).toBe(true)
  })

  it.each<[NodeJS.Platform, string]>([
    ['darwin', '/usrdata/a.md'],
    ['darwin', '/Library-old/a.md'],
    ['darwin', '/Users/a/Library/notes.md'],
    ['darwin', '/Users/Shared/a.md'],
    ['darwin', '/tmp/a.md'],
    ['darwin', '/private/tmp/a.md'],
    ['darwin', '/var/folders/x/T/a.md'],
    ['darwin', '/private/var/folders/x/T/a.md'],
    ['darwin', '/Volumes/disk/etc/a.md'],
    ['darwin', '/opt/homebrew/etc/a.conf'],
    ['linux', '/usrdata/a.md'],
    ['linux', '/variables/a.md'],
    ['linux', '/library/a.md'],
    ['linux', '/tmp/a.md'],
    ['linux', '/var/tmp/a.md'],
    ['linux', '/var/home/a/a.md'],
    ['linux', '/run/media/a/disk/a.md'],
    ['linux', '/mnt/disk/a.md'],
    ['linux', '/srv/site/a.md']
  ])('%s allows %s', (platform, value) => {
    expect(isSystemPath([value], platform, { HOME: '/home/a' })).toBe(false)
  })

  it('does not reopen a system folder that starts like an open place', () => {
    expect(isSystemPath(['/var/tmpfiles/x'], 'linux', {})).toBe(true)
    expect(isSystemPath(['/private/var/folders-x/a'], 'darwin', {})).toBe(true)
  })

  it('opens /root to a user whose home it is', () => {
    expect(isSystemPath(['/root/work/a.md'], 'linux', { HOME: '/root' })).toBe(false)
  })
})
