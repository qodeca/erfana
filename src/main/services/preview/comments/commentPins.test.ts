// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pins, counts and the overlay theme main sends
 * (docs/designs/comments/html-preview-comments.md §8 `icons`, §10.1, §10.9).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { accentRgb, COMMENT_OVERLAY_THEME, selectRgb, type CommentOverlayTheme } from './commentOverlayTheme'
import { addCounts, countsOf, groupPins, NO_COUNTS, threadsOfWords } from './commentPins'
import type { AnchorSelection } from '../../../../shared/comments/anchorSel'
import type { CommentLoadView } from './ElementTokenTable'

type Block = CommentLoadView['blocks'][number]

const TOKENS_CSS = readFileSync(join(__dirname, '../../../../renderer/src/styles/design-tokens.css'), 'utf8')

/** A token's value in design-tokens.css, following `var()` chains. */
function tokenValue(name: string): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(TOKENS_CSS)
  if (match === null) throw new Error(`${name} not in design-tokens.css`)
  const value = match[1].replace(/\s+/g, ' ').trim()
  const ref = /^var\((--[\w-]+)\)$/.exec(value)
  return ref === null ? value : tokenValue(ref[1])
}

const open = (id: string, token?: string, runtime?: Block['runtime']): Block => ({
  kind: 'ok',
  id,
  status: 'open',
  ...(token === undefined ? {} : { token }),
  ...(runtime === undefined ? {} : { runtime })
})

describe('groupPins', () => {
  it('groups open threads and damaged blocks by element, and leaves resolved ones out', () => {
    const blocks: Block[] = [
      open('c-1', 'aaaaaaaaaaaa'),
      { kind: 'ok', id: 'c-2', status: 'resolved', token: 'aaaaaaaaaaaa' },
      open('c-3', 'aaaaaaaaaaaa'),
      { kind: 'damaged', token: 'aaaaaaaaaaaa' },
      open('c-4', 'bbbbbbbbbbbb', { path: 'li:nth-of-type(2)', tag: 'li' }),
      open('c-5', 'bbbbbbbbbbbb'),
      { kind: 'newer', token: 'cccccccccccc' },
      open('c-6')
    ]
    expect(groupPins({ blocks })).toEqual([
      { id: 'aaaaaaaaaaaa', token: 'aaaaaaaaaaaa', threadIds: ['c-1', 'c-3'], attention: 1, count: 3, status: 'damaged' },
      {
        id: 'bbbbbbbbbbbb li li:nth-of-type(2)',
        token: 'bbbbbbbbbbbb',
        runtime: { path: 'li:nth-of-type(2)', tag: 'li' },
        threadIds: ['c-4'],
        attention: 0,
        count: 1,
        status: 'open'
      },
      { id: 'bbbbbbbbbbbb', token: 'bbbbbbbbbbbb', threadIds: ['c-5'], attention: 0, count: 1, status: 'open' },
      { id: 'cccccccccccc', token: 'cccccccccccc', threadIds: [], attention: 1, count: 1, status: 'damaged' }
    ])
  })
})

describe('C-06 (HTML) pin changed', () => {
  it('C-06 (HTML) pin: a pin is changed when one of its open threads is, and says nothing otherwise', () => {
    const changed = { ...open('c-1', 'aaaaaaaaaaaa'), changed: true as const }
    const [pin, other] = groupPins({ blocks: [open('c-2', 'aaaaaaaaaaaa'), changed, open('c-3', 'bbbbbbbbbbbb')] })
    expect(pin.changed).toBe(true)
    expect(other).not.toHaveProperty('changed')
  })
})

describe('countsOf and addCounts', () => {
  it('OD-04 counts every open thread as open, found or not; attention is damaged blocks only; newer-format blocks in neither', () => {
    const blocks: Block[] = [
      open('c-1', 'aaaaaaaaaaaa'),
      open('c-2'),
      { kind: 'ok', id: 'c-3', status: 'resolved' },
      { kind: 'damaged' },
      { kind: 'newer', token: 'bbbbbbbbbbbb' }
    ]
    expect(countsOf({ blocks })).toEqual({ open: 2, resolved: 1, attention: 1 })
    expect(addCounts([{ open: 1, resolved: 2, attention: 3 }, { open: 4, resolved: 0, attention: 1 }])).toEqual({ open: 5, resolved: 2, attention: 4 })
    expect(addCounts([])).toEqual(NO_COUNTS)
  })
})

describe('COMMENT_OVERLAY_THEME', () => {
  const mapping: Record<keyof CommentOverlayTheme, string> = {
    accent: '--color-accent-primary',
    accentDeep: '--color-brand-indigo',
    accentHover: '--color-brand-violet-hover',
    ink: '--color-brand-black',
    paper: '--color-brand-white',
    muted: '--color-text-primary',
    warning: '--color-warning',
    font: '--font-mono',
    sans: '--font-sans',
    size: '--text-sm',
    labelSize: '--text-base',
    ring: '--border-width-thick',
    pinTarget: '--btn-height-sm',
    hairline: '--border-width',
    space1: '--space-1',
    space2: '--space-2',
    space4: '--space-4',
    leading: '--leading-snug',
    select: '--color-brand-violet-active',
    selectFill: '--color-brand-violet-muted'
  }

  it.each(Object.entries(mapping))('%s mirrors %s', (key, cssName) => {
    expect(COMMENT_OVERLAY_THEME[key as keyof CommentOverlayTheme].toLowerCase()).toBe(tokenValue(cssName).toLowerCase())
  })

  // The preload's own defaults are pinned to the same tokens (`state.test.ts`),
  // so a frame looks the same before and after its first state.
  it('is frozen', () => {
    expect(Object.isFrozen(COMMENT_OVERLAY_THEME)).toBe(true)
  })

  it('accentRgb reads the accent as three channels', () => {
    expect(accentRgb()).toEqual([0xa0, 0xa8, 0xff])
    expect(accentRgb({ ...COMMENT_OVERLAY_THEME, accent: '#010203' })).toEqual([1, 2, 3])
  })

  it('#507 selectRgb reads the Select line as three channels – what the fresh still\'s ring check looks for', () => {
    expect(selectRgb()).toEqual([0x76, 0x80, 0xff])
    expect(selectRgb({ ...COMMENT_OVERLAY_THEME, select: '#010203' })).toEqual([1, 2, 3])
  })
})

describe('I-13 which thread a mark belongs to', () => {
  const sel = (exact: string): AnchorSelection => ({ exact, prefix: '', suffix: '' })
  const ok = (id: string, words?: AnchorSelection): CommentLoadView['blocks'][number] =>
    ({ kind: 'ok', token: 'a'.repeat(12), status: 'open', id, ...(words === undefined ? {} : { sel: words }) }) as CommentLoadView['blocks'][number]

  it('K-20 each of a pin\'s words says whether its own thread changed: a neighbour on the element stays plain', () => {
    const changed = { ...ok('t1', sel('one')), changed: true } as CommentLoadView['blocks'][number]
    const [pin] = groupPins({ blocks: [changed, ok('t2', sel('two'))] })
    expect(pin.words?.map(words => words.changed)).toEqual([true, undefined])
    expect(threadsOfWords(pin, 0)).toEqual(['t1'])
  })

  it('I-13 one thread per words; the same words on two threads open both', () => {
    const [pin] = groupPins({ blocks: [ok('t1', sel('one')), ok('t2', sel('two')), ok('t3', sel('one')), ok('t4')] })
    expect(threadsOfWords(pin, 1)).toEqual(['t2'])
    expect(threadsOfWords(pin, 0)).toEqual(['t1', 't3'])
    expect(threadsOfWords(pin, 2)).toEqual(['t1', 't3'])
  })

  it('I-13 a place the pin does not have names no thread', () => {
    const [pin] = groupPins({ blocks: [ok('t1', sel('one'))] })
    expect(threadsOfWords(pin, 1)).toEqual([])
  })

  it('I-13 a pin with no words names no thread', () => {
    const [pin] = groupPins({ blocks: [ok('t1')] })
    expect(pin).not.toHaveProperty('words')
    expect(threadsOfWords(pin, 0)).toEqual([])
  })

  it('I-13 words with no thread beside them name none', () => {
    expect(threadsOfWords({ words: [sel('one')] }, 0)).toEqual([])
  })
})
