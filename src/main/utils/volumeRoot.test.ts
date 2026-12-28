// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.

import { describe, expect, it } from 'vitest'
import { volumeRoot } from './volumeRoot'

describe('volumeRoot', () => {
  it.each<[NodeJS.Platform, string, string]>([
    ['darwin', '/Volumes/Work Drive/a/b', '/Volumes/Work Drive'],
    ['darwin', '/Volumes/Drive', '/Volumes/Drive'],
    ['darwin', '/volumes/Drive/a', '/volumes/Drive'],
    ['darwin', '/Volumes/Drive/../Other/a', '/Volumes/Other'],
    ['darwin', '/Volumes', '/'],
    ['darwin', '/VolumesOld/Drive/a', '/'],
    ['darwin', '/Users/ann/Volumes/Drive/a', '/'],
    ['darwin', '/mnt/nas/a', '/'],
    ['linux', '/media/ann/USB/a/b', '/media/ann/USB'],
    ['linux', '/media/ann', '/'],
    ['linux', '/run/media/ann/USB/a', '/run/media/ann/USB'],
    ['linux', '/run/media/ann', '/'],
    ['linux', '/mnt/nas/a', '/mnt/nas'],
    ['linux', '/mnt', '/'],
    ['linux', '/home/ann/mnt/nas/a', '/'],
    ['linux', '/Volumes/Drive/a', '/'],
    ['win32', 'Z:\\work\\a', 'Z:\\'],
    ['win32', 'z:/work/a', 'z:\\'],
    ['win32', 'C:\\', 'C:\\'],
    ['win32', '\\\\server\\share\\a\\b', '\\\\server\\share\\'],
    ['win32', '\\\\server\\share', '\\\\server\\share\\']
  ])('%s: %s is on %s', (platform, path, root) => {
    expect(volumeRoot(path, platform)).toBe(root)
  })
})
