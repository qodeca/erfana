// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import type * as monaco from 'monaco-editor'

/** The Markdown format commands of the source code tab's toolbar and keys. */
export interface MarkdownFormatting {
  formatBold: () => void
  formatItalic: () => void
  formatStrikethrough: () => void
  formatCode: () => void
  formatCodeBlock: () => void
  insertLink: () => void
  insertImage: () => void
  insertHeading: (level: number) => void
  insertList: (ordered: boolean) => void
}

/** Where the caret is after `text` is written at the start of `range`. */
function positionAfter(range: monaco.IRange, text: string): monaco.IPosition {
  const lines = text.split('\n')
  const last = lines[lines.length - 1].length
  return {
    lineNumber: range.startLineNumber + lines.length - 1,
    column: lines.length === 1 ? range.startColumn + last : last + 1
  }
}

/**
 * The commands for the editor `getEditor` answers at the time of the call; with
 * no editor mounted they do nothing.
 */
export function markdownFormatting(getEditor: () => monaco.editor.IStandaloneCodeEditor | null): MarkdownFormatting {
  /** Replaces the selection with what `make` returns for its text. */
  const replaceSelection = (make: (selected: string) => string): monaco.Selection | null => {
    const editor = getEditor()
    const selection = editor?.getSelection()
    const model = editor?.getModel()
    if (!editor || !selection || !model) return null
    editor.executeEdits('', [{ range: selection, text: make(model.getValueInRange(selection)) }])
    return selection
  }

  /** Puts `wrapper` on both sides; the same text stays selected, inside it. */
  const wrapSelection = (wrapper: string): void => {
    const before = replaceSelection((selected) => `${wrapper}${selected}${wrapper}`)
    if (!before) return
    // The opening sign moves the end only when both ends are on one line
    const isOneLine = before.startLineNumber === before.endLineNumber
    getEditor()?.setSelection({
      startLineNumber: before.startLineNumber,
      startColumn: before.startColumn + wrapper.length,
      endLineNumber: before.endLineNumber,
      endColumn: before.endColumn + (isOneLine ? wrapper.length : 0)
    })
  }

  /** Writes what `make` returns and selects `part` of it, the words to type over; with no `part`, the caret goes to the end. */
  const insert = (make: (selected: string) => string, part?: (selected: string) => string): void => {
    let text = ''
    let picked = ''
    const before = replaceSelection((selected) => {
      picked = part?.(selected) ?? ''
      return (text = make(selected))
    })
    if (!before) return
    const start = picked === '' ? text.length : text.lastIndexOf(picked)
    const from = positionAfter(before, text.slice(0, start))
    const to = positionAfter(before, text.slice(0, start + picked.length))
    getEditor()?.setSelection({
      startLineNumber: from.lineNumber,
      startColumn: from.column,
      endLineNumber: to.lineNumber,
      endColumn: to.column
    })
  }

  return {
    formatBold: () => wrapSelection('**'),
    formatItalic: () => wrapSelection('*'),
    formatStrikethrough: () => wrapSelection('~~'),
    formatCode: () => wrapSelection('`'),
    formatCodeBlock: () => void replaceSelection((selected) => `\n\`\`\`\n${selected}\n\`\`\`\n`),
    insertLink: () => insert((selected) => `[${selected || 'link text'}](url)`, (selected) => (selected ? 'url' : 'link text')),
    insertImage: () => insert((selected) => `![${selected || 'image'}](url)`, (selected) => (selected ? 'url' : 'image')),
    insertHeading: (level) =>
      insert((selected) => `${'#'.repeat(level)} ${selected || 'Heading'}`, (selected) => (selected ? '' : 'Heading')),
    insertList: (ordered) =>
      insert(
        (selected) =>
          (selected ? selected.split('\n') : ['List item'])
            .map((line, i) => (ordered ? `${i + 1}. ${line}` : `- ${line}`))
            .join('\n'),
        (selected) => (selected ? '' : 'List item')
      )
  }
}
