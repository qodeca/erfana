// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as monaco from 'monaco-editor'
import type { Terminal } from '@xterm/xterm'
import { editorSaveRegistry } from '../services/editorSaveRegistry'
import { registerTestEditor } from './editorTestHook'
import { registerTestTerminal } from './terminalTestHook'

interface FakeEditor {
  editor: monaco.editor.ICodeEditor
  container: HTMLElement
  /** Every position the hook asked the editor to scroll into view */
  revealed: Array<{ lineNumber: number; column: number }>
  dispose: () => void
}

function fakeEditor(
  value: string | null,
  view: { scrollTop: number; line: number | null } = { scrollTop: 0, line: 1 }
): FakeEditor {
  const container = document.createElement('div')
  const dom = document.createElement('div')
  container.appendChild(dom)
  document.body.appendChild(container)
  const onDispose: Array<() => void> = []
  let position: { lineNumber: number; column: number } | null = view.line === null ? null : { lineNumber: view.line, column: 1 }
  const lines = (value ?? '').split('\n')
  // Clamps like Monaco's ITextModel.validatePosition: line into 1..lineCount,
  // column into 1..(line length + 1).
  const validatePosition = (p: { lineNumber: number; column: number }): { lineNumber: number; column: number } => {
    const lineNumber = Math.min(Math.max(p.lineNumber, 1), lines.length)
    const column = Math.min(Math.max(p.column, 1), lines[lineNumber - 1].length + 1)
    return { lineNumber, column }
  }
  const revealed: Array<{ lineNumber: number; column: number }> = []
  const editor = {
    getContainerDomNode: () => dom,
    getModel: () => (value === null ? null : { getValue: () => value, validatePosition }),
    getScrollTop: () => view.scrollTop,
    getPosition: () => position,
    setPosition: (p: { lineNumber: number; column: number }) => {
      position = { ...p }
    },
    revealPositionInCenterIfOutsideViewport: (p: { lineNumber: number; column: number }) => {
      revealed.push({ ...p })
    },
    onDidDispose: (listener: () => void) => {
      onDispose.push(listener)
      return { dispose: () => {} }
    }
  } as unknown as monaco.editor.ICodeEditor
  return { editor, container, revealed, dispose: () => onDispose.forEach((l) => l()) }
}

const enable = (): void => {
  ;(window as unknown as Record<string, unknown>).api = { testHooks: { enabled: true } }
}

describe('editor test hook', () => {
  afterEach(() => {
    delete window.__erfanaTest
    delete (window as unknown as Record<string, unknown>).api
    document.body.innerHTML = ''
  })

  it('installs nothing when the launcher did not switch the hooks on', () => {
    const forget = registerTestEditor(fakeEditor('secret').editor)

    expect(window.__erfanaTest).toBeUndefined()
    expect(() => forget()).not.toThrow()
  })

  it('does not install on a truthy value other than true', () => {
    ;(window as unknown as Record<string, unknown>).api = { testHooks: { enabled: 'yes' } }

    registerTestEditor(fakeEditor('x').editor)

    expect(window.__erfanaTest).toBeUndefined()
  })

  describe('when the hooks are on', () => {
    it('returns the model value of the editor inside the container', () => {
      enable()
      const a = fakeEditor('alpha\n')
      const b = fakeEditor('beta\n')
      const forgetA = registerTestEditor(a.editor)
      const forgetB = registerTestEditor(b.editor)

      expect(window.__erfanaTest!.editorValue(a.container)).toBe('alpha\n')
      expect(window.__erfanaTest!.editorValue(b.container)).toBe('beta\n')
      forgetA()
      forgetB()
    })

    it('returns null for a container with no editor in it', () => {
      enable()
      const forget = registerTestEditor(fakeEditor('x').editor)

      expect(window.__erfanaTest!.editorValue(document.createElement('div'))).toBeNull()
      forget()
    })

    it('returns null for an editor with no model', () => {
      enable()
      const e = fakeEditor(null)
      const forget = registerTestEditor(e.editor)

      expect(window.__erfanaTest!.editorValue(e.container)).toBeNull()
      forget()
    })

    it('returns the scroll position and cursor line of the editor inside the container', () => {
      enable()
      const e = fakeEditor('a\nb\nc\n', { scrollTop: 340, line: 3 })
      const forget = registerTestEditor(e.editor)

      expect(window.__erfanaTest!.editorView(e.container)).toEqual({ scrollTop: 340, cursorLine: 3 })
      expect(window.__erfanaTest!.editorView(document.createElement('div'))).toBeNull()
      forget()
    })

    it('returns no view for an editor with no cursor', () => {
      enable()
      const e = fakeEditor('x', { scrollTop: 0, line: null })
      const forget = registerTestEditor(e.editor)

      expect(window.__erfanaTest!.editorView(e.container)).toBeNull()
      forget()
    })

    it('puts the cursor at a model position and scrolls it into view', () => {
      enable()
      const e = fakeEditor('---\ntitle: x\n---\nTyping anchor paragraph.\n')
      const forget = registerTestEditor(e.editor)

      const placed = window.__erfanaTest!.editorSetCursor(e.container, 4, 25)

      expect(placed).toEqual({ lineNumber: 4, column: 25 })
      expect(window.__erfanaTest!.editorView(e.container)?.cursorLine).toBe(4)
      expect(e.revealed).toEqual([{ lineNumber: 4, column: 25 }])
      forget()
    })

    it('reports a clamped position when asked for one outside the model', () => {
      enable()
      const e = fakeEditor('ab\ncd')
      const forget = registerTestEditor(e.editor)

      expect(window.__erfanaTest!.editorSetCursor(e.container, 9, 1)).toEqual({ lineNumber: 2, column: 1 })
      expect(window.__erfanaTest!.editorSetCursor(e.container, 1, 99)).toEqual({ lineNumber: 1, column: 3 })
      expect(window.__erfanaTest!.editorSetCursor(e.container, 0, 0)).toEqual({ lineNumber: 1, column: 1 })
      forget()
    })

    it('places no cursor when the container has no editor or the editor no model', () => {
      enable()
      const e = fakeEditor(null)
      const forget = registerTestEditor(e.editor)

      expect(window.__erfanaTest!.editorSetCursor(document.createElement('div'), 1, 1)).toBeNull()
      expect(window.__erfanaTest!.editorSetCursor(e.container, 1, 1)).toBeNull()
      expect(e.revealed).toEqual([])
      forget()
    })

    it('holds a tab\'s autosave once and lets it go once', () => {
      enable()
      const forget = registerTestEditor(fakeEditor('x').editor)
      const release = vi.fn()
      const hold = vi.fn(() => release)
      const unregister = editorSaveRegistry.register('editor-a', { save: async () => true, hasConflict: () => false, holdAutosave: hold })

      expect(window.__erfanaTest!.autosaveHold('editor-a', true)).toBe(true)
      expect(window.__erfanaTest!.autosaveHold('editor-a', true)).toBe(true)
      expect(hold).toHaveBeenCalledTimes(1)
      expect(release).not.toHaveBeenCalled()

      expect(window.__erfanaTest!.autosaveHold('editor-a', false)).toBe(false)
      expect(window.__erfanaTest!.autosaveHold('editor-a', false)).toBe(false)
      expect(release).toHaveBeenCalledTimes(1)
      unregister()
      forget()
    })

    it('forgets an editor when it is disposed', () => {
      enable()
      const e = fakeEditor('gone')
      registerTestEditor(e.editor)

      e.dispose()

      expect(window.__erfanaTest!.editorValue(e.container)).toBeNull()
    })

    it('forgets an editor when it is unregistered', () => {
      enable()
      const e = fakeEditor('gone')
      const forget = registerTestEditor(e.editor)

      forget()

      expect(window.__erfanaTest!.editorValue(e.container)).toBeNull()
    })

    it('keeps the terminal readers working when an editor registers first', () => {
      enable()
      const e = fakeEditor('x')
      const forgetEditor = registerTestEditor(e.editor)

      expect(window.__erfanaTest!.terminalText('terminal-1')).toBeNull()
      expect(window.__erfanaTest!.terminalCursor('terminal-1')).toBeNull()

      const xterm = {
        buffer: {
          active: {
            length: 1,
            cursorX: 0,
            cursorY: 0,
            getLine: () => ({ isWrapped: false, translateToString: () => 'prompt' })
          }
        }
      } as unknown as Terminal
      const forgetTerminal = registerTestTerminal('terminal-1', xterm)

      expect(window.__erfanaTest!.terminalText('terminal-1')).toBe('prompt')
      expect(window.__erfanaTest!.editorValue(e.container)).toBe('x')
      forgetTerminal()
      forgetEditor()
    })
  })
})
