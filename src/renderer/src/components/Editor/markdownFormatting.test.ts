// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import type * as monaco from 'monaco-editor'
import { markdownFormatting } from './markdownFormatting'

const RANGE = { startLineNumber: 3, startColumn: 5, endLineNumber: 3, endColumn: 9 }

function setup(selected: string, range = RANGE) {
  const editor = {
    getSelection: () => range,
    getModel: () => ({ getValueInRange: () => selected }),
    executeEdits: vi.fn(),
    setSelection: vi.fn()
  }
  const commands = markdownFormatting(() => editor as unknown as monaco.editor.IStandaloneCodeEditor)
  return { commands, editor, written: () => editor.executeEdits.mock.calls[0][1][0].text }
}

describe('markdownFormatting', () => {
  it.each([
    ['formatBold', '**word**'],
    ['formatItalic', '*word*'],
    ['formatStrikethrough', '~~word~~'],
    ['formatCode', '`word`'],
    ['formatCodeBlock', '\n```\nword\n```\n'],
    ['insertLink', '[word](url)'],
    ['insertImage', '![word](url)']
  ] as const)('%s writes %j around the selected text', (name, text) => {
    const { commands, editor, written } = setup('word')
    commands[name]()
    expect(written()).toBe(text)
    expect(editor.executeEdits.mock.calls[0][1][0].range).toBe(RANGE)
  })

  it('keeps the same text selected inside the signs, so a second key works on it', () => {
    const { commands, editor } = setup('word')
    commands.formatBold()
    expect(editor.setSelection).toHaveBeenCalledWith({ startLineNumber: 3, startColumn: 7, endLineNumber: 3, endColumn: 11 })
  })

  it('keeps the same text selected over more than one line: the last line did not move', () => {
    const { commands, editor } = setup('one\ntwo', { startLineNumber: 3, startColumn: 5, endLineNumber: 4, endColumn: 4 })
    commands.formatBold()
    expect(editor.setSelection).toHaveBeenCalledWith({ startLineNumber: 3, startColumn: 7, endLineNumber: 4, endColumn: 4 })
  })

  it('writes a sample text when nothing is selected', () => {
    for (const [run, text] of [
      [(c) => c.insertLink(), '[link text](url)'],
      [(c) => c.insertImage(), '![image](url)'],
      [(c) => c.insertHeading(2), '## Heading'],
      [(c) => c.insertList(false), '- List item']
    ] as [(c: ReturnType<typeof markdownFormatting>) => void, string][]) {
      const { commands, written } = setup('')
      run(commands)
      expect(written()).toBe(text)
    }
  })

  it('makes one list item of each selected line', () => {
    const numbered = setup('a\nb')
    numbered.commands.insertList(true)
    expect(numbered.written()).toBe('1. a\n2. b')
    const plain = setup('a\nb')
    plain.commands.insertList(false)
    expect(plain.written()).toBe('- a\n- b')
  })

  describe('the text selected after an insert (DT-019): the words to type over', () => {
    /** Runs `command` in `text` with `[` and `]` around the selection; answers the same way. */
    function runIn(marked: string, command: (commands: ReturnType<typeof markdownFormatting>) => void): string {
      let text = marked.replace('[', '').replace(']', '')
      const place = (offset: number) => {
        const lines = text.slice(0, offset).split('\n')
        return { line: lines.length, column: lines[lines.length - 1].length + 1 }
      }
      const offsetOf = (line: number, column: number) =>
        text.split('\n').slice(0, line - 1).reduce((sum, row) => sum + row.length + 1, 0) + column - 1
      const rangeOf = (from: number, to: number) => {
        const [start, end] = [place(from), place(to)]
        return { startLineNumber: start.line, startColumn: start.column, endLineNumber: end.line, endColumn: end.column }
      }
      const slice = (range: typeof RANGE) => [offsetOf(range.startLineNumber, range.startColumn), offsetOf(range.endLineNumber, range.endColumn)] as const
      let selection = rangeOf(marked.indexOf('['), marked.indexOf(']') - 1)
      const editor = {
        getSelection: () => selection,
        getModel: () => ({ getValueInRange: (range: typeof RANGE) => text.slice(...slice(range)) }),
        executeEdits: (_source: string, [edit]: { range: typeof RANGE; text: string }[]) => {
          const [from, to] = slice(edit.range)
          text = text.slice(0, from) + edit.text + text.slice(to)
        },
        setSelection: (range: typeof RANGE) => void (selection = range)
      }
      command(markdownFormatting(() => editor as unknown as monaco.editor.IStandaloneCodeEditor))
      const [from, to] = slice(selection)
      return `${text.slice(0, from)}{${text.slice(from, to)}}${text.slice(to)}`
    }

    it.each([
      ['a link with nothing selected: its sample words', 'one\ntwo []', 'insertLink', 'one\ntwo [{link text}](url)'],
      ['a link from words: the address', 'one\ntwo [words] end', 'insertLink', 'one\ntwo [words]({url}) end'],
      ['a link from the word "url": the address, not the word', '[url]', 'insertLink', '[url]({url})'],
      ['a link from two lines: the address on the second', 'x [a\nb] y', 'insertLink', 'x [a\nb]({url}) y'],
      ['an image with nothing selected: its sample words', '[]', 'insertImage', '![{image}](url)'],
      ['an image from words: the address', '[cat]', 'insertImage', '![cat]({url})']
    ] as const)('%s', (_name, before, command, after) => {
      expect(runIn(before, (commands) => commands[command]())).toBe(after)
    })

    it('a heading: its sample word, or the end of the words it was made from', () => {
      expect(runIn('one\n[]', (commands) => commands.insertHeading(2))).toBe('one\n## {Heading}')
      expect(runIn('one\n[Two]', (commands) => commands.insertHeading(3))).toBe('one\n### Two{}')
    })

    it('a list: its sample words, or the end of the last item', () => {
      expect(runIn('[]', (commands) => commands.insertList(true))).toBe('1. {List item}')
      expect(runIn('[a\nb]\nc', (commands) => commands.insertList(false))).toBe('- a\n- b{}\nc')
    })
  })

  it('does nothing while no editor is mounted', () => {
    expect(() => markdownFormatting(() => null).formatBold()).not.toThrow()
  })
})
