// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { extractFrontmatter, formatFrontmatterValue } from './frontmatterParser'

describe('frontmatterParser', () => {
  describe('extractFrontmatter', () => {
    it('should extract valid YAML frontmatter', () => {
      const content = `---
title: My Document
author: John Doe
date: 2025-12-20
---

# Main Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({
        title: 'My Document',
        author: 'John Doe',
        date: '2025-12-20'
      })
      expect(result.body).toBe('\n# Main Content')
      expect(result.parseError).toBe(false)
      expect(result.frontmatterLineCount).toBe(5) // 3 YAML lines + 2 delimiters (--- lines)
    })

    it('should handle arrays in frontmatter', () => {
      const content = `---
tags:
  - markdown
  - yaml
  - documentation
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({
        tags: ['markdown', 'yaml', 'documentation']
      })
      expect(result.parseError).toBe(false)
    })

    it('should handle inline arrays in frontmatter', () => {
      const content = `---
tags: [one, two, three]
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({
        tags: ['one', 'two', 'three']
      })
    })

    it('should handle nested objects in frontmatter', () => {
      const content = `---
author:
  name: John Doe
  email: john@example.com
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({
        author: {
          name: 'John Doe',
          email: 'john@example.com'
        }
      })
    })

    it('should handle boolean values', () => {
      const content = `---
draft: true
published: false
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({
        draft: true,
        published: false
      })
    })

    it('should handle numeric values', () => {
      const content = `---
version: 1.5
count: 42
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({
        version: 1.5,
        count: 42
      })
    })

    it('should handle null values', () => {
      const content = `---
description: null
notes: ~
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({
        description: null,
        notes: null
      })
    })

    it('should return null frontmatter for content without frontmatter', () => {
      const content = `# Just a heading

Regular paragraph.`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toBeNull()
      expect(result.body).toBe(content)
      expect(result.parseError).toBe(false)
      expect(result.frontmatterLineCount).toBe(0)
    })

    it('should return null frontmatter for content with only dashes', () => {
      const content = `---

Regular paragraph.`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toBeNull()
      expect(result.body).toBe(content)
    })

    it('should handle empty frontmatter block', () => {
      // Empty frontmatter (no content between delimiters) is not detected as frontmatter
      // because there's no meaningful YAML to parse
      const content = `---
---

Content`

      const result = extractFrontmatter(content)

      // Empty frontmatter block is not matched - treated as regular content
      expect(result.frontmatter).toBeNull()
      expect(result.body).toBe(content)
      expect(result.parseError).toBe(false)
      // frontmatterLineCount stays 0, so the preview body line offset is 0 here (no off-by-one).
      expect(result.frontmatterLineCount).toBe(0)
    })

    it('counts a blank-line-only frontmatter block as exactly the lines before the body', () => {
      // This block DOES match (a blank line sits between the delimiters):
      // 1 ---, 2 (blank), 3 ---, 4 Content  -> body starts at file line 4.
      const content = `---

---
Content`

      const result = extractFrontmatter(content)

      expect(result.body).toBe('Content')
      // The body offset relies on this equalling the number of lines preceding the body (3),
      // so a body element at body-relative line 1 maps back to file line 4.
      expect(result.frontmatterLineCount).toBe(3)
    })

    it('should handle invalid YAML and set parseError', () => {
      const content = `---
invalid: yaml: syntax
  bad indentation
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toBeNull()
      expect(result.parseError).toBe(true)
      expect(result.rawFrontmatter).toContain('invalid: yaml: syntax')
      expect(result.body).toBe('\nContent')
    })

    it('should preserve raw frontmatter for error display', () => {
      const content = `---
key1: value1
key2: value2
---

Body`

      const result = extractFrontmatter(content)

      expect(result.rawFrontmatter).toBe('key1: value1\nkey2: value2')
    })

    it('should handle frontmatter with Windows line endings', () => {
      const content = '---\r\ntitle: Test\r\n---\r\n\r\nContent'

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({ title: 'Test' })
      expect(result.body).toBe('\r\nContent')
    })

    it('should handle frontmatter at end of file without trailing content', () => {
      const content = `---
title: End of file
---`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({ title: 'End of file' })
      expect(result.body).toBe('')
    })

    it('should handle special characters in values', () => {
      const content = `---
title: "Hello: World!"
emoji: "🎉"
path: "/path/to/file"
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toEqual({
        title: 'Hello: World!',
        emoji: '🎉',
        path: '/path/to/file'
      })
    })

    it('should not match dashes that are not at the start', () => {
      const content = `Some content first

---
not: frontmatter
---

More content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toBeNull()
      expect(result.body).toBe(content)
    })

    it('should handle multiline string values', () => {
      const content = `---
description: |
  This is a long
  multiline description
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter?.description).toBe('This is a long\nmultiline description\n')
    })

    it('does not draw a small block that repeats itself into a huge one', () => {
      // 500 items, named 500 times: about 3 KB of text, 250,000 values
      const list = Array(500).fill('1').join(',')
      const repeated = Array(500).fill('*a').join(',')
      const result = extractFrontmatter(`---\na: &a [${list}]\nb: [${repeated}]\n---\nContent`)

      expect(result.frontmatter).toBeNull()
      expect(result.parseError).toBe(true)
      expect(result.rawFrontmatter).toContain('too many values')
      expect(result.rawFrontmatter?.length).toBeLessThan(1100)
      expect(result.body).toBe('Content')
    })

    it.each([
      // 70,000 letters, named 9,900 times: 693 million letters to draw
      ['a long text', `a: &a "${'x'.repeat(70_000)}"\nb: [${Array(9_900).fill('*a').join(',')}]`],
      // A list as a key becomes one joined text while the block is read, so a count after that is too late
      ['a list of long texts that is a key', `s: &s "${'x'.repeat(60_000)}"\nk: &k [${Array(20).fill('*s').join(',')}]\nb: [{*k : 1}]`],
      // The list is still being read while it is named, and each name is all of the list so far
      ['a list that is a key inside itself', `s: &s "${'x'.repeat(1_800)}"\nk: &k [${Array(20).fill('*s').join(',')},${Array(40).fill('*k : 1').join(',')}]`],
      // js-yaml reads an empty item without a word to its listener
      ['a list of empty items that is a key', `? &k\n${'-\n'.repeat(20_000)}: 1\nb: [${Array(60).fill('*k : 1').join(',')}]`],
      ['a long name inside a list', `a: &a {${'x'.repeat(50_000)}: 1}\nb: [${Array(50).fill('*a').join(',')}]`]
    ])('stops reading at %s that is named many times', (_name, yamlText) => {
      // The fault at the end shows that the parse stopped before it: a count after the parse would be too late
      const result = extractFrontmatter(`---\n${yamlText}\n"not closed\n---\nContent`)
      expect(result.frontmatter).toBeNull()
      expect(result.rawFrontmatter).toContain('too many values')
    })

    it('does not draw more letters than the limit, also when the parse may go on', () => {
      // 300,000 letters: under the rough limit of the parse, over the limit of what is shown
      const result = extractFrontmatter(`---\na: &a "${'x'.repeat(30_000)}"\nb: [${Array(9).fill('*a').join(',')}]\n---\nContent`)
      expect(result.frontmatter).toBeNull()
      expect(result.rawFrontmatter).toContain('too many values')
    })

    it('still draws a text that is named a few times in a block list', () => {
      const text = 'x'.repeat(5_000)
      const result = extractFrontmatter(`---\na: &a ${text}\nb:\n${'  - *a\n'.repeat(20)}---\n`)
      expect(result.frontmatter).toEqual({ a: text, b: Array(20).fill(text) })
    })

    it('still draws one long text just under the size limit', () => {
      const text = 'x'.repeat(99_000)
      expect(extractFrontmatter(`---\na: "${text}"\n---\n`).frontmatter).toEqual({ a: text })
    })

    it('does not draw a block that holds itself', () => {
      expect(extractFrontmatter('---\na: &a [1, *a]\n---\nContent').frontmatter).toBeNull()
    })

    it('still draws a long plain list, and a name used a few times', () => {
      const long = extractFrontmatter(`---\nlist: [${Array(5000).fill('1').join(',')}]\n---\n`)
      expect(long.frontmatter?.list).toHaveLength(5000)
      expect(extractFrontmatter('---\na: &a [1, 2]\nb: *a\n---\n').frontmatter).toEqual({ a: [1, 2], b: [1, 2] })
    })

    it('should reject frontmatter exceeding size limit (100KB)', () => {
      // Create frontmatter larger than 100KB
      const largeValue = 'x'.repeat(101_000)
      const content = `---
large: ${largeValue}
---

Content`

      const result = extractFrontmatter(content)

      expect(result.frontmatter).toBeNull()
      expect(result.parseError).toBe(true)
      expect(result.rawFrontmatter).toContain('truncated')
      expect(result.rawFrontmatter).toContain('exceeds 100KB limit')
      expect(result.body).toBe('\nContent')
    })
  })

  describe('formatFrontmatterValue', () => {
    it('should format string values', () => {
      expect(formatFrontmatterValue('hello')).toBe('hello')
    })

    it('should format number values', () => {
      expect(formatFrontmatterValue(42)).toBe('42')
      expect(formatFrontmatterValue(3.14)).toBe('3.14')
    })

    it('should format boolean values', () => {
      expect(formatFrontmatterValue(true)).toBe('true')
      expect(formatFrontmatterValue(false)).toBe('false')
    })

    it('should format null values', () => {
      expect(formatFrontmatterValue(null)).toBe('')
    })

    it('should format arrays', () => {
      expect(formatFrontmatterValue(['one', 'two', 'three'])).toBe('one, two, three')
    })

    it('should format nested arrays', () => {
      expect(formatFrontmatterValue([['a', 'b'], ['c', 'd']])).toBe('a, b, c, d')
    })

    it('should format objects as JSON', () => {
      const obj = { name: 'John', age: 30 }
      expect(formatFrontmatterValue(obj)).toBe('{"name":"John","age":30}')
    })

    it('should handle mixed arrays', () => {
      expect(formatFrontmatterValue(['text', 42, true])).toBe('text, 42, true')
    })
  })
})
