// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The overlay host's pure parts: the toolbar counts (OD-04).
 */
import { describe, expect, it } from 'vitest'
import { fileView, thread } from '../../Panels/HtmlPreviewPanel/comments/__test-helpers__/commentTestKit'
import { countsOf } from './hostParts'

describe('hostParts', () => {
  it('OD-04 countsOf: every open thread found or not, ▲ damaged only, newer in neither', () => {
    const file = fileView({
      threads: [thread(1), thread(2, { attached: false }), thread(3, { status: 'resolved' })],
      damaged: [{ blockKey: 'b1', rawHash: 'a'.repeat(64), reason: 'schema', line: 3, raw: 'x' }],
      newer: [{ blockKey: 'n1', version: 2, line: 4 }]
    })
    expect(countsOf(file)).toEqual({ open: 2, resolved: 1, attention: 1 })
    expect(countsOf(null)).toBeNull()
  })
})
