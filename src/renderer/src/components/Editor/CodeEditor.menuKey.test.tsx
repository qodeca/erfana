// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Shift+F10 and the Menu key open the editor's context menu under the caret
 * (#90), the native `contextmenu` Windows sends after the Menu key is not taken
 * as a second open, and the binding belongs to ONE editor.
 *
 * Why the last point: standalone Monaco's `addCommand` registers a keybinding
 * for every editor, so with two editors the last-mounted one would answer the
 * key and open the menu for a hidden file (#350 review). The binding must be
 * an `addAction`, which Monaco scopes to its own editor.
 *
 * The real `monaco-editor` import does not resolve in the renderer test env,
 * so the wrapper is replaced by one that mounts a small fake editor per
 * instance, and the value sync (covered by CodeEditor.sync.test.tsx)
 * is stubbed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import { useEffect } from 'react'
import { resetKeyboardMenuEcho } from '../ContextMenu/contextMenuKey'

const KeyMod = { CtrlCmd: 2048, Shift: 1024 }
const KeyCode = { KeyB: 32, KeyI: 39, KeyK: 41, KeyF: 36, KeyG: 37, F10: 68, ContextMenu: 58 }

interface FakeAction {
  id: string
  keybindings?: number[]
  run: (editor: unknown) => void
}

interface FakeEditor {
  actions: FakeAction[]
  commandKeybindings: number[]
  contextMenu: null | ((e: unknown) => void)
  /** Move the selection: the text now inside it, '' for a bare caret. */
  select: (text: string) => void
  edits: string[]
  options: Record<string, unknown>
}

const harness = vi.hoisted(() => ({ editors: [] as FakeEditor[], nextCaretLeft: 42, selectionEndColumn: 5 }))

function createFakeEditor(caretLeft: number) {
  const model = { getValueInRange: (range?: { text?: string }) => range?.text ?? 'picked' }
  const host = document.createElement('div')
  host.getBoundingClientRect = () =>
    ({ left: 100, top: 50, right: 600, bottom: 450, width: 500, height: 400, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect
  const record: FakeEditor = { actions: [], commandKeybindings: [], contextMenu: null, select: () => {}, edits: [], options: {} }
  harness.editors.push(record)
  return {
    getModel: () => model,
    getValue: () => '',
    getSelection: () => ({ startLineNumber: 3, endLineNumber: 4, endColumn: harness.selectionEndColumn, isEmpty: () => false }),
    getPosition: () => ({ lineNumber: 4, column: 7 }),
    getScrolledVisiblePosition: () => ({ left: caretLeft, top: 60, height: 20 }),
    getDomNode: () => host,
    onDidChangeModelContent: () => ({ dispose: () => {} }),
    onDidChangeCursorSelection: (listener: (e: unknown) => void) => {
      record.select = (text) => listener({ selection: { text } })
      return { dispose: () => {} }
    },
    onContextMenu: (listener: (e: unknown) => void) => {
      record.contextMenu = listener
      return { dispose: () => {} }
    },
    addCommand: (keybinding: number) => {
      record.commandKeybindings.push(keybinding)
      return null
    },
    addAction: (action: FakeAction) => {
      record.actions.push(action)
      return { dispose: () => {} }
    },
    updateOptions: (options: Record<string, unknown>) => {
      Object.assign(record.options, options)
    },
    executeEdits: (_source: string, edits: { text: string }[]) => void record.edits.push(...edits.map((edit) => edit.text)),
    setSelection: () => {},
    dispose: () => {}
  }
}

vi.mock('@monaco-editor/react', () => ({
  default: function MockEditor(props: { onMount?: (editor: unknown, monaco: unknown) => void }) {
    useEffect(() => {
      const caretLeft = harness.nextCaretLeft
      harness.nextCaretLeft += 100
      props.onMount?.(createFakeEditor(caretLeft), { KeyMod, KeyCode })
      // Mount once, as the real wrapper does.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    return <div data-testid="mock-monaco" />
  },
  loader: { config: vi.fn() }
}))
vi.mock('../../utils/monacoLanguageServices', () => ({ disableWorkerLanguageServices: vi.fn() }))
vi.mock('../../utils/monacoClipboardCommands', () => ({ registerClipboardActions: vi.fn() }))
vi.mock('../../utils/monacoValueSync', () => ({
  createEditorValueSync: () => ({
    resetTo: vi.fn(),
    reconcile: vi.fn(),
    confirm: vi.fn(),
    isApplying: () => false,
    recordEmit: vi.fn()
  })
}))
vi.mock('monaco-editor', () => ({}))

import { CodeEditor } from './CodeEditor'

const MENU_KEYS = [KeyMod.Shift | KeyCode.F10, KeyCode.ContextMenu]

function menuAction(editor: FakeEditor): FakeAction {
  const action = editor.actions.find((candidate) => candidate.id === 'erfana.openContextMenu')
  if (!action) throw new Error('no context-menu action registered')
  return action
}

describe('CodeEditor keyboard context menu (#90)', () => {
  beforeEach(() => {
    harness.editors.length = 0
    harness.nextCaretLeft = 42
    harness.selectionEndColumn = 5
    resetKeyboardMenuEcho()
  })

  it('binds Shift+F10 and the Menu key as an editor action, never as a global command', () => {
    render(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" onContextMenu={vi.fn()} />)
    const [editor] = harness.editors

    expect(menuAction(editor).keybindings).toEqual(MENU_KEYS)
    for (const key of MENU_KEYS) expect(editor.commandKeybindings).not.toContain(key)
  })

  it('opens the menu under the caret', () => {
    const onContextMenu = vi.fn()
    render(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" onContextMenu={onContextMenu} />)

    menuAction(harness.editors[0]).run(null)

    // Host left + caret left; host top + caret top + line height.
    expect(onContextMenu).toHaveBeenCalledWith({
      x: 142,
      y: 130,
      selectedText: 'picked',
      startLine: 3,
      endLine: 4
    })
  })

  it('leaves out the line a selection only touches at its start (a whole line marked)', () => {
    harness.selectionEndColumn = 1
    const onContextMenu = vi.fn()
    render(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" onContextMenu={onContextMenu} />)

    menuAction(harness.editors[0]).run(null)

    expect(onContextMenu).toHaveBeenCalledWith(expect.objectContaining({ startLine: 3, endLine: 3 }))
  })

  it('with two editors open, each action opens its own editor’s menu', () => {
    const first = vi.fn()
    const second = vi.fn()
    render(
      <>
        <CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" onContextMenu={first} />
        <CodeEditor value="" onChange={vi.fn()} filePath="/p/b.md" onContextMenu={second} />
      </>
    )
    expect(harness.editors).toHaveLength(2)

    // The FIRST-mounted editor's key still reaches the first editor, which a
    // global addCommand (last registration wins) would not.
    menuAction(harness.editors[0]).run(null)
    expect(first).toHaveBeenCalledWith(expect.objectContaining({ x: 142 }))
    expect(second).not.toHaveBeenCalled()

    resetKeyboardMenuEcho()
    menuAction(harness.editors[1]).run(null)
    expect(second).toHaveBeenCalledWith(expect.objectContaining({ x: 242 }))
    expect(first).toHaveBeenCalledTimes(1)
  })

  it('drops the native contextmenu that follows a keyboard open, but not a later right-click', () => {
    const onContextMenu = vi.fn()
    render(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" onContextMenu={onContextMenu} />)
    const [editor] = harness.editors
    const native = (x: number, y: number) => ({
      event: { posx: x, posy: y, preventDefault: vi.fn(), stopPropagation: vi.fn() }
    })

    menuAction(editor).run(null)
    editor.contextMenu?.(native(300, 250))
    expect(onContextMenu).toHaveBeenCalledTimes(1)

    // A real right-click is preceded by a pointer press.
    document.dispatchEvent(new Event('pointerdown'))
    editor.contextMenu?.(native(310, 260))
    expect(onContextMenu).toHaveBeenCalledTimes(2)
    expect(onContextMenu).toHaveBeenLastCalledWith(expect.objectContaining({ x: 310, y: 260 }))
  })
})

describe('CodeEditor as the source code editor', () => {
  beforeEach(() => {
    harness.editors.length = 0
  })
  const FORMAT_KEYS = [KeyCode.KeyB, KeyCode.KeyI, KeyCode.KeyK].map((key) => KeyMod.CtrlCmd | key)
  const keysOf = (editor: FakeEditor): number[] => editor.actions.flatMap((action) => action.keybindings ?? [])

  it('binds Bold, Italic and Insert link in a Markdown file, scoped to this editor', () => {
    render(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" />)
    expect(keysOf(harness.editors[0])).toEqual(expect.arrayContaining(FORMAT_KEYS))
    for (const key of FORMAT_KEYS) expect(harness.editors[0].commandKeybindings).not.toContain(key)
  })

  it.each(['/p/a.py', '/p/a.html', '/p/a.svg'])('leaves those keys alone in %s, where ** is not bold', (path) => {
    render(<CodeEditor value="" onChange={vi.fn()} filePath={path} />)
    for (const key of FORMAT_KEYS) {
      expect(keysOf(harness.editors[0])).not.toContain(key)
      expect(harness.editors[0].commandKeybindings).not.toContain(key)
    }
  })

  it('opens no word list by itself in Markdown, and draws no box around an en dash', () => {
    render(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" />)
    const { quickSuggestions, unicodeHighlight } = harness.editors[0].options
    const { allowedCharacters } = unicodeHighlight as { allowedCharacters: Record<string, true> }

    expect(quickSuggestions).toBe(false)
    expect(allowedCharacters['\u2013']).toBe(true)
    // A zero-width space and a Cyrillic "а" keep their box in prose too
    expect(allowedCharacters).not.toHaveProperty('\u200b')
    expect(allowedCharacters).not.toHaveProperty('\u0430')
  })

  it('keeps the word list and the box in code', () => {
    render(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.py" />)
    expect(harness.editors[0].options).not.toHaveProperty('quickSuggestions')
    expect(harness.editors[0].options).not.toHaveProperty('unicodeHighlight')
  })

  it('scrolls long lines sideways until wrapping is on, and back', () => {
    const { rerender } = render(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" />)
    const [editor] = harness.editors
    expect(editor.options.wordWrap).toBe('off')
    rerender(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" wrapLines />)
    expect(editor.options.wordWrap).toBe('on')
    rerender(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" wrapLines={false} />)
    expect(editor.options.wordWrap).toBe('off')
  })
})

describe('formatting keys in a Markdown file', () => {
  it.each([
    ['B', KeyCode.KeyB, '**picked**'],
    ['I', KeyCode.KeyI, '*picked*'],
    ['K', KeyCode.KeyK, '[picked](url)']
  ])('Cmd/Ctrl+%s writes its Markdown around the selection', (_key, code, written) => {
    render(<CodeEditor value="" onChange={vi.fn()} filePath="/proj/a.md" />)
    const editor = harness.editors.at(-1)!
    const action = editor.actions.find(({ keybindings }) => keybindings?.includes(KeyMod.CtrlCmd | code))
    action?.run(null)
    expect(editor.edits).toEqual([written])
  })
})

describe('CodeEditor selection', () => {
  it('tells the selected text, and tells when nothing is selected any more', () => {
    harness.editors.length = 0
    const onSelectionChange = vi.fn()
    render(<CodeEditor value="" onChange={vi.fn()} filePath="/p/a.md" onSelectionChange={onSelectionChange} />)
    harness.editors[0].select('two words')
    harness.editors[0].select('')
    expect(onSelectionChange.mock.calls).toEqual([['two words'], ['']])
  })
})
