// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { formatExportError } from './exportErrorText'

describe('formatExportError', () => {
  it.each([
    ["ENOSPC: no space left on device, write", 'The disk is full. Free some space, then export again.'],
    ["Error invoking remote method 'pdf:exportToPdf': Error: ENOSPC: no space left on device, write", 'The disk is full. Free some space, then export again.'],
    ["EACCES: permission denied, open '/x/export.pdf'", 'Erfana is not allowed to write this file. Choose another name or folder.'],
    ["EBUSY: resource busy or locked, open 'C:\\x\\a.docx'", 'The file is open in another program. Close it there, then export again.'],
    ["EROFS: read-only file system, open '/x/a.pdf'", 'The file could not be written. Choose another name or folder.'],
    ['Export already in progress', 'Export already in progress'],
    [undefined, 'Unknown error']
  ])('%s', (message, expected) => {
    expect(formatExportError(message)).toBe(expected)
  })
})
