// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { trimSentence } from './trimSentence'

describe('trimSentence', () => {
  it.each([
    ['a.md', 'a.md'],
    ['a.md.', 'a.md'],
    ['a.md),', 'a.md'],
    ['a.md]:', 'a.md'],
    ['file(1)', 'file(1)'],
    ['file(1).md)', 'file(1).md'],
    ['...', ''],
    ['', '']
  ])('%j becomes %j', (text, kept) => expect(trimSentence(text)).toBe(kept))
})
