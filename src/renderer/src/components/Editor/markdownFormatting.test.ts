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

  it('does nothing while no editor is mounted', () => {
    expect(() => markdownFormatting(() => null).formatBold()).not.toThrow()
  })
})
