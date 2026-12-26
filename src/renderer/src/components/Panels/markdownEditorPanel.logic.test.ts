// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for MarkdownEditorPanel Pure Logic
 *
 * Tests extracted pure functions without React rendering.
 * All tests are synchronous and deterministic.
 */

import { describe, it, expect } from 'vitest'
import {
  calculateStats,
  shouldRecreateParentDirs,
  shouldToastSaveError,
  extractFileName,
  extractBaseFileName,
  trackSaveInFlight,
  settleSavedFile
} from './markdownEditorPanel.logic'

// ============================================================================
// Document Statistics Tests
// ============================================================================

describe('calculateStats', () => {
  it('should calculate basic statistics for simple content', () => {
    const content = 'Hello world'
    const stats = calculateStats(content)

    expect(stats.words).toBe(2)
    expect(stats.characters).toBe(11)
    expect(stats.charactersNoSpaces).toBe(10)
    expect(stats.lines).toBe(1)
    expect(stats.readingTimeMinutes).toBe(1)
  })

  it('should handle empty content', () => {
    const stats = calculateStats('')

    expect(stats.words).toBe(0)
    expect(stats.characters).toBe(0)
    expect(stats.charactersNoSpaces).toBe(0)
    expect(stats.lines).toBe(0) // Empty/null content returns 0 lines
    expect(stats.readingTimeMinutes).toBe(0)
  })

  it('should handle null content', () => {
    const stats = calculateStats(null)

    expect(stats.words).toBe(0)
    expect(stats.characters).toBe(0)
    expect(stats.charactersNoSpaces).toBe(0)
    expect(stats.lines).toBe(0)
    expect(stats.readingTimeMinutes).toBe(0)
  })

  it('should handle undefined content', () => {
    const stats = calculateStats(undefined)

    expect(stats.words).toBe(0)
    expect(stats.characters).toBe(0)
    expect(stats.charactersNoSpaces).toBe(0)
    expect(stats.lines).toBe(0)
    expect(stats.readingTimeMinutes).toBe(0)
  })

  it('should count multiple lines correctly', () => {
    const content = 'Line 1\nLine 2\nLine 3'
    const stats = calculateStats(content)

    expect(stats.lines).toBe(3)
    expect(stats.words).toBe(6)
  })

  it('should handle content with only whitespace', () => {
    const content = '   \n\t\n  '
    const stats = calculateStats(content)

    expect(stats.words).toBe(0)
    expect(stats.charactersNoSpaces).toBe(0)
    expect(stats.characters).toBe(8)
  })

  it('should calculate reading time for long content', () => {
    // 200 words = 1 minute, 400 words = 2 minutes, etc.
    const words = Array(250).fill('word').join(' ')
    const stats = calculateStats(words)

    expect(stats.words).toBe(250)
    expect(stats.readingTimeMinutes).toBe(2) // ceil(250/200) = 2
  })

  it('should calculate reading time rounding up', () => {
    const words = Array(201).fill('word').join(' ')
    const stats = calculateStats(words)

    expect(stats.readingTimeMinutes).toBe(2) // ceil(201/200) = 2
  })

  it('should handle special characters and punctuation', () => {
    const content = 'Hello, world! How are you?'
    const stats = calculateStats(content)

    expect(stats.words).toBe(5)
    expect(stats.characters).toBe(26)
  })

  it('should handle multiple consecutive spaces', () => {
    const content = 'word1    word2     word3'
    const stats = calculateStats(content)

    expect(stats.words).toBe(3)
  })

  it('should handle tabs and newlines in word count', () => {
    const content = 'word1\tword2\nword3'
    const stats = calculateStats(content)

    expect(stats.words).toBe(3)
  })

  it('should match original component output', () => {
    // Test case matching real-world usage
    const content = `# Heading

This is a paragraph with **bold** and *italic* text.

- List item 1
- List item 2
- List item 3

\`\`\`javascript
const code = 'example';
\`\`\`
`
    const stats = calculateStats(content)

    expect(stats.lines).toBeGreaterThan(1)
    expect(stats.words).toBeGreaterThan(0)
    expect(stats.characters).toBeGreaterThan(0)
    expect(stats.readingTimeMinutes).toBeGreaterThanOrEqual(1)
  })
})

// ============================================================================
// Utility Functions Tests
// ============================================================================

describe('extractFileName', () => {
  it('should extract file name from Unix path', () => {
    expect(extractFileName('/path/to/document.md')).toBe('document.md')
  })

  it('should handle simple file name', () => {
    expect(extractFileName('document.md')).toBe('document.md')
  })

  it('should return "(Untitled)" for empty path', () => {
    expect(extractFileName('')).toBe('(Untitled)')
  })

  it('should ignore a trailing slash and return the final segment', () => {
    expect(extractFileName('/path/to/')).toBe('to')
  })

  it('should handle deeply nested paths', () => {
    expect(extractFileName('/a/b/c/d/e/file.txt')).toBe('file.txt')
  })

  it('should extract the file name from a Windows backslash path', () => {
    expect(extractFileName('C:\\path\\to\\document.md')).toBe('document.md')
  })
})

describe('extractBaseFileName', () => {
  it('should remove .md extension', () => {
    expect(extractBaseFileName('/path/to/document.md')).toBe('document')
  })

  it('should remove .MD extension (case insensitive)', () => {
    expect(extractBaseFileName('/path/to/DOCUMENT.MD')).toBe('DOCUMENT')
  })

  it('should handle custom extension', () => {
    expect(extractBaseFileName('/path/to/readme.markdown', '.markdown')).toBe('readme')
  })

  it('should return "document" for empty result', () => {
    expect(extractBaseFileName('.md')).toBe('document')
  })

  it('should handle file without extension', () => {
    expect(extractBaseFileName('/path/to/README')).toBe('README')
  })
})

// ============================================================================
// Integration Tests
// ============================================================================

describe('Integration: Document stats for various content types', () => {
  it('should handle markdown with code blocks', () => {
    const content = '# Title\n\nSome text here.\n\n```javascript\nfunction hello() {\n  console.log(\'Hello\');\n}\n```\n\nMore text.'
    const stats = calculateStats(content)

    expect(stats.lines).toBe(11)
    expect(stats.words).toBeGreaterThan(5)
  })

  it('should handle markdown with tables', () => {
    const content = `| Header 1 | Header 2 |
|----------|----------|
| Cell 1   | Cell 2   |
| Cell 3   | Cell 4   |`

    const stats = calculateStats(content)

    expect(stats.lines).toBe(4)
  })

  it('should handle unicode content', () => {
    const content = 'Hello, world. Witaj swiecie.'

    const stats = calculateStats(content)

    expect(stats.words).toBe(4)
    expect(stats.characters).toBeGreaterThan(0)
  })
})

describe('shouldRecreateParentDirs', () => {
  it('only the tab’s own Cmd+S of a deleted-state tab may recreate the folder', () => {
    expect(shouldRecreateParentDirs('user', true)).toBe(true)
  })

  it('never for an autosave, a save by id (preview move prompt), or a tab that is not deleted', () => {
    expect(shouldRecreateParentDirs('autosave', true)).toBe(false)
    expect(shouldRecreateParentDirs('registry', true)).toBe(false)
    expect(shouldRecreateParentDirs('user', false)).toBe(false)
  })
})

describe('shouldToastSaveError', () => {
  it('always shows a Cmd+S failure, even one already shown', () => {
    expect(shouldToastSaveError('user', 'm', 'm')).toBe(true)
    expect(shouldToastSaveError('user', 'm', null)).toBe(true)
  })

  it('shows an autosave failure once per distinct reason', () => {
    expect(shouldToastSaveError('autosave', 'm', null)).toBe(true)
    expect(shouldToastSaveError('autosave', 'm', 'm')).toBe(false)
    expect(shouldToastSaveError('autosave', 'other', 'm')).toBe(true)
  })

  it('never shows one for a save by id: the registry caller toasts on false (one failure, one toast)', () => {
    expect(shouldToastSaveError('registry', 'm', null)).toBe(false)
  })
})

describe('trackSaveInFlight', () => {
  it('publishes a promise that settles when the save finishes, then clears the ref', async () => {
    const ref: { current: Promise<void> | null } = { current: null }
    const finish = trackSaveInFlight(ref)
    const inFlight = ref.current
    expect(inFlight).not.toBeNull()

    finish()
    await inFlight

    expect(ref.current).toBeNull()
  })

  it('leaves a newer save in the ref when an older one finishes', async () => {
    const ref: { current: Promise<void> | null } = { current: null }
    const finishOlder = trackSaveInFlight(ref)
    const finishNewer = trackSaveInFlight(ref)
    const newer = ref.current

    finishOlder()
    expect(ref.current).toBe(newer)

    finishNewer()
    expect(ref.current).toBeNull()
  })
})

describe('settleSavedFile', () => {
  const file = { path: '/p/a.md', content: 'old', modified: true }

  it('marks the file clean when the buffer still equals what was written', () => {
    expect(settleSavedFile(file, 'saved', 'saved')).toEqual({ path: '/p/a.md', content: 'saved', modified: false })
  })

  it('keeps the newer buffer and stays modified when the user typed during the write', () => {
    // One update, never the written (older) text: the editor must not be
    // handed a value that is behind its buffer
    expect(settleSavedFile(file, 'saved', 'saved plus typing')).toEqual({
      path: '/p/a.md',
      content: 'saved plus typing',
      modified: true
    })
  })

  it('takes the written text when no editor is mounted', () => {
    expect(settleSavedFile(file, 'saved', undefined)).toEqual({ path: '/p/a.md', content: 'saved', modified: false })
  })

  it('leaves a closed file closed', () => {
    expect(settleSavedFile(null, 'saved', 'saved')).toBeNull()
  })
})
