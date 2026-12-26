// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** What {@link extractFrontmatter} writes to the log when the YAML is broken: never the document's text. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { extractFrontmatter } from './frontmatterParser'
import { logger } from './logger'

const MARKER = 'MARKER-private-words'

describe('extractFrontmatter – the log line of a YAML error', () => {
  beforeEach(() => vi.spyOn(logger, 'warn').mockImplementation(() => {}))
  afterEach(() => vi.restoreAllMocks())

  it.each([
    ['a broken flow list', `title: ${MARKER}\ntags: [${MARKER}\nnext: 1`],
    // js-yaml quotes the name of an unknown alias in its message
    ['an unknown alias', `title: *${MARKER}`]
  ])('names the error and its place, and holds no document text: %s', (_name, yaml) => {
    expect(extractFrontmatter(`---\n${yaml}\n---\n\nBody`).parseError).toBe(true)

    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('[frontmatterParser] Failed to parse YAML', {
      name: 'YAMLException',
      line: expect.any(Number),
      column: expect.any(Number)
    })
    const [, context] = vi.mocked(logger.warn).mock.calls[0]
    // An Error's message and stack are not enumerable, so they are read by name
    const { error } = context as { error?: Error }
    expect(JSON.stringify([context, error?.message, error?.stack])).not.toContain(MARKER)
  })

  it('counts the line in the file, the opening --- included', () => {
    extractFrontmatter('---\ntitle: ok\nalias: *nothing\n---\n\nBody')
    expect(logger.warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ line: 3 }))
  })
})
