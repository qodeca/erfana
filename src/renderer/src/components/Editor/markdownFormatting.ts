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

  return {
    formatBold: () => wrapSelection('**'),
    formatItalic: () => wrapSelection('*'),
    formatStrikethrough: () => wrapSelection('~~'),
    formatCode: () => wrapSelection('`'),
    formatCodeBlock: () => void replaceSelection((selected) => `\n\`\`\`\n${selected}\n\`\`\`\n`),
    insertLink: () => void replaceSelection((selected) => `[${selected || 'link text'}](url)`),
    insertImage: () => void replaceSelection((selected) => `![${selected || 'image'}](url)`),
    insertHeading: (level) => void replaceSelection((selected) => `${'#'.repeat(level)} ${selected || 'Heading'}`),
    insertList: (ordered) =>
      void replaceSelection((selected) =>
        (selected ? selected.split('\n') : ['List item'])
          .map((line, i) => (ordered ? `${i + 1}. ${line}` : `- ${line}`))
          .join('\n')
      )
  }
}
