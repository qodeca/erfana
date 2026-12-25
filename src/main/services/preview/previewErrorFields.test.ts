// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** What a preview error leaves in the log (`previewErrorFields.ts`). */
import { describe, expect, it } from 'vitest'

import { errorFieldsOf } from './previewErrorFields'

describe('errorFieldsOf', () => {
  it('keeps the name and the code, never the message with its path', () => {
    const error = Object.assign(new TypeError("ENOENT: open '/Users/alice/a.html'"), { code: 'ENOENT' })
    expect(errorFieldsOf(error)).toEqual({ error: 'TypeError', code: 'ENOENT' })
  })

  it('leaves the code out when there is none, or when it is no string', () => {
    expect(errorFieldsOf(new Error('x'))).toEqual({ error: 'Error' })
    expect(errorFieldsOf(Object.assign(new Error('x'), { code: 5 }))).toEqual({ error: 'Error' })
  })

  it.each([['a string', '/Users/alice', 'string'], ['nothing', undefined, 'undefined']])('names only the type of %s', (_name, thrown, type) => {
    expect(errorFieldsOf(thrown)).toEqual({ error: type })
  })
})
