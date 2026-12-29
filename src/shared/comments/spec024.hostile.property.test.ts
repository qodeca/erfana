// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Hostile selections and block text against both parsers (spec 024,
 * 024-FR-008 third criterion, 024-NFR security checklist item 8): whatever the
 * selected words, the Markdown source line and the comment hold, a block
 * written with its kind's note and hint lines reads `ok` in this version and
 * in the frozen v0.23.1 copy. `anchor.sel` is stored whether or not it is a
 * valid selection, so an invalid one is exercised too.
 *
 * One kind of message is Damaged in v0.23.1 whoever wrote it, and the property
 * expects exactly that ({@link v0231CannotRead}); its own test pins the rule.
 */
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { analyzeCommentDocument as frozenAnalyze } from './__fixtures__/frozen-v0.23.1/parse'
import { serializeBlock as frozenSerialize } from './__fixtures__/frozen-v0.23.1/format'
import { HOSTILE_PIECES, PROPERTY_TIMEOUT_MS, commentDataArb, fcParams, hostileText, layoutArb } from './__fixtures__/arbitraries'
import { LINE_SEP, LONE_HIGH, LONE_LOW, RLO, ch, makeComment, pageWith } from './__fixtures__/commentTestData'
import { HTML_AGENT_NOTE_LINES, MARKDOWN_AGENT_NOTE_LINES } from './agentNotes'
import { serializeBlock, type CommentData } from './format'
import { markdownTargetHint, selectionHints, wordsHint } from './noteLines'
import { analyzeCommentDocument } from '../htmlComments/parse'

/** The pieces 024-FR-008 names, on top of the shared hostile pieces. */
const NAMED_PIECES = ['-->', '\nstatus: open', '\n@data {}', '<<<<<<<', LONE_HIGH, LONE_LOW, RLO, LINE_SEP]

const piece = fc.constantFrom(...NAMED_PIECES, ...HOSTILE_PIECES)
const hostile = fc
  .tuple(hostileText(0, 20, 120), fc.array(piece, { maxLength: 6 }), hostileText(0, 10, 60))
  .map(([a, pieces, b]) => a + pieces.join('') + b)

const selArb = fc.record({ exact: hostile, prefix: hostile, suffix: hostile })

const kinds = (blocks: readonly { kind: string; reason?: string }[]): string[] =>
  blocks.map(block => (block.kind === 'damaged' ? `damaged: ${block.reason}` : block.kind))

/**
 * A message line that starts with white space wider than a space or tab, then `@data` or a merge marker. Both
 * readers skip any white space there, so v0.23.1, which wrote such a line as it is, took its own block for a broken
 * data line or a conflict. Since v0.23.1 the writer escapes the line (docs/html-comments/format-v1.md § Escaping):
 * the current parser reads it, and v0.23.1 misses the line it would have written.
 */
const V0231_UNREADABLE_LINE = /^[\p{Zs}\t]*(?! )\p{Zs}[\p{Zs}\t]*(?:@data(?:[\p{Zs}\t]|$)|<{7}|={7}|>{7}|\|{7})/u

const v0231CannotRead = (data: CommentData): boolean =>
  data.msgs.some(msg => msg.text.split(/\r\n|\r|\n/).some(line => V0231_UNREADABLE_LINE.test(line)))

describe('024-FR-008 hostile selections and block text', () => {
  it(
    '024-AC-009 every block with hostile anchor.sel, words hint and Markdown target hint reads ok in the current and the frozen v0.23.1 parser',
    () => {
      fc.assert(
        fc.property(
          commentDataArb,
          selArb,
          hostile,
          hostile,
          layoutArb,
          fc.boolean(),
          (base, sel, target, sourceLine, layout, markdown) => {
            const data: CommentData = { ...base, anchor: { ...base.anchor, sel } }
            const note = [
              ...(markdown ? MARKDOWN_AGENT_NOTE_LINES : HTML_AGENT_NOTE_LINES),
              ...(markdown ? [markdownTargetHint(target, sourceLine)] : []),
              wordsHint(sel.exact),
              ...selectionHints(data)
            ]
            const result = serializeBlock(data, layout, note)
            if (!result.ok) throw new Error(`serialize: ${result.reason}`)
            const page = pageWith(result.block)
            const current = analyzeCommentDocument(page).state.blocks
            expect(kinds(current)).toEqual(['ok'])
            expect(JSON.stringify(current[0].kind === 'ok' && current[0].data.anchor.sel)).toBe(JSON.stringify(sel))
            expect(kinds(frozenAnalyze(page).state.blocks)).toEqual([v0231CannotRead(data) ? 'damaged: readable-mismatch' : 'ok'])
          }
        ),
        fcParams()
      )
    },
    PROPERTY_TIMEOUT_MS
  )

  // Seed -1201992436 of the property above: a message that starts with U+202F and then `||||||| base`.
  it.each(['||||||| base', '<<<<<<< HEAD', '=======', '>>>>>>> theirs', '@data {}', '@data'])(
    '024-AC-009 a message line of wide white space and then "%s" reads ok now; v0.23.1 cannot read it even as it wrote it itself',
    lead => {
      for (const space of [ch(0x202f), ch(0xa0), ` ${ch(0x3000)}\t`]) {
        const data = makeComment({ msgs: [{ ...makeComment().msgs[0], text: `${space}${lead}` }] })
        expect(v0231CannotRead(data)).toBe(true)
        const layout = { indent: '  ', eol: '\n' } as const
        const now = serializeBlock(data, layout)
        const then = frozenSerialize(data, layout)
        if (!now.ok || !then.ok) throw new Error('serialize')

        const [current] = analyzeCommentDocument(pageWith(now.block)).state.blocks
        expect(current).toMatchObject({ kind: 'ok', data })
        expect(kinds(frozenAnalyze(pageWith(now.block)).state.blocks)).toEqual(['damaged: readable-mismatch'])
        // Nothing is lost against v0.23.1: its own block of the same message is Damaged in both versions.
        const own = [lead.startsWith('@') ? 'damaged: bad-json' : 'damaged: conflict-marker']
        expect(kinds(frozenAnalyze(pageWith(then.block)).state.blocks)).toEqual(own)
        expect(kinds(analyzeCommentDocument(pageWith(then.block)).state.blocks)).toEqual(own)
      }
    }
  )

  it('024-AC-009 the exception is no wider: a plain space, a tab or a near miss reads ok in v0.23.1 too', () => {
    for (const text of [' ||||||| base', '\t@data {}', `${ch(0x202f)}|||||| base`, `${ch(0x202f)}@datax`, `x${ch(0x202f)}=======`]) {
      const data = makeComment({ msgs: [{ ...makeComment().msgs[0], text }] })
      expect(v0231CannotRead(data), text).toBe(false)
      const result = serializeBlock(data, { indent: '  ', eol: '\n' })
      if (!result.ok) throw new Error('serialize')
      expect(kinds(frozenAnalyze(pageWith(result.block)).state.blocks), text).toEqual(['ok'])
    }
  })
})
