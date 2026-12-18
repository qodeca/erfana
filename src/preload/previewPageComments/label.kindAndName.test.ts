// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * `kindAndName`: the element's kind and name with no suffix, within the
 * label's 40 characters – what a `menu` pick tells main (#530, spec frame
 * #dialog-change). Its own file because `./elementName` is mocked at module
 * scope (docs/windows/contributing.md "Test-file split policy"): the real
 * kind table is used unless a test hands in a kind word, so the guard for a
 * kind too long to leave a name any room can be reached at all – no word in
 * today's table is that long.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LABEL_MAX_CHARS } from './constants'

const kindWord = vi.hoisted(() => ({ value: null as string | null }))

vi.mock('./elementName', async importOriginal => {
  const actual = await importOriginal<typeof import('./elementName')>()
  return {
    ...actual,
    elementKind: (element: Element): string => kindWord.value ?? actual.elementKind(element)
  }
})

const { kindAndName } = await import('./label')

function element(html: string): Element {
  document.body.innerHTML = html
  return document.body.firstElementChild as Element
}

afterEach(() => {
  kindWord.value = null
  document.body.innerHTML = ''
})

describe('kindAndName', () => {
  it('says the kind and the quoted name', () => {
    expect(kindAndName(element('<button>Dark mode</button>'))).toBe('Button “Dark mode”')
    expect(kindAndName(element('<a href="#" aria-label="Pricing">→</a>'))).toBe('Link “Pricing”')
  })

  it('says the kind alone for an element with no name', () => {
    expect(kindAndName(element('<div></div>'))).toBe('Section')
  })

  it('cuts a long name so the whole stays within the label\'s length', () => {
    const text = kindAndName(element(`<p>${'word '.repeat(30)}</p>`))
    expect(text.startsWith('Paragraph “word')).toBe(true)
    expect(text.endsWith('”')).toBe(true)
    expect([...text].length).toBeLessThanOrEqual(LABEL_MAX_CHARS)
  })

  it('carries no control character from the page into the words main gets', () => {
    expect(kindAndName(element('<button>Save\u0007\u200Bnow</button>'))).not.toMatch(/[\p{Cc}\u200B]/u)
  })

  it('says the kind alone when the kind leaves no room for a quoted name, however named the element is', () => {
    // 37 characters: 3 left, exactly the space and quotes – no room for a single character of name.
    kindWord.value = 'K'.repeat(LABEL_MAX_CHARS - 3)
    expect(kindAndName(element('<button>Dark mode</button>'))).toBe(kindWord.value)
    // One shorter leaves room for one character of name, so a name is given.
    kindWord.value = 'K'.repeat(LABEL_MAX_CHARS - 4)
    expect(kindAndName(element('<button>Dark mode</button>'))).toMatch(new RegExp(`^${kindWord.value} “.+”$`))
  })
})
