// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Edit > Undo, Redo and Select All picked in the app menu: where the command lands in the window (DT-008). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as monaco from 'monaco-editor'
import type { EditCommandEvent } from '../../../../shared/ipc/app-menu-schema'
import { appMenuGateway } from '../../services/appMenuGateway'
import { installEditMenuCommands } from './editMenuCommands'

vi.mock('../../services/appMenuGateway', () => ({ appMenuGateway: { onEditCommand: vi.fn() } }))

const execCommand = vi.fn(() => true)
const unsubscribe = vi.fn()
let pick: (event: EditCommandEvent) => void

/** An element in the page that can take the focus. */
function place(tag: string): HTMLElement {
  const element = document.createElement(tag)
  element.tabIndex = 0
  document.body.appendChild(element)
  return element
}

function fakeEditor() {
  const root = place('div')
  const field = document.createElement('textarea')
  root.appendChild(field)
  return { field, getDomNode: () => root, focus: vi.fn(), trigger: vi.fn() }
}

function install(editors: ReturnType<typeof fakeEditor>[] = []): void {
  installEditMenuCommands({ editor: { getEditors: () => editors } } as unknown as typeof monaco)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(appMenuGateway.onEditCommand).mockImplementation((callback) => {
    pick = callback
    return unsubscribe
  })
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true })
})
afterEach(() => {
  document.body.replaceChildren()
  Reflect.deleteProperty(document, 'execCommand')
})

it.each([
  ['undo', 'undo'],
  ['redo', 'redo'],
  ['selectAll', 'editor.action.selectAll']
] as const)('%s runs in the source editor that has the focus, and in no other', (command, monacoCommand) => {
  const other = fakeEditor()
  const focused = fakeEditor()
  install([other, focused])
  focused.field.focus()
  pick({ command, runEngineCommand: true })
  expect(focused.trigger).toHaveBeenCalledExactlyOnceWith('menu', monacoCommand, null)
  expect(focused.focus.mock.invocationCallOrder[0]).toBeLessThan(focused.trigger.mock.invocationCallOrder[0])
  expect(other.trigger).not.toHaveBeenCalled()
  // The engine's own command would act on Monaco's hidden field
  expect(execCommand).not.toHaveBeenCalled()
})

it('leaves an editor alone when the focus is elsewhere, and repeats nothing that main has run', () => {
  const editor = fakeEditor()
  install([editor])
  place('input').focus()
  pick({ command: 'undo', runEngineCommand: false })
  expect(editor.trigger).not.toHaveBeenCalled()
  expect(execCommand).not.toHaveBeenCalled()
})

it('runs the command in the text field that has the focus, not in the browser tab beside it', () => {
  const tab = Object.assign(place('webview'), { undo: vi.fn() })
  install()
  place('input').focus()
  pick({ command: 'undo', runEngineCommand: true })
  expect(execCommand).toHaveBeenCalledExactlyOnceWith('undo')
  expect(tab.undo).not.toHaveBeenCalled()
})

it('runs the command in the browser tab when its page has the focus', () => {
  const tab = Object.assign(place('webview'), { selectAll: vi.fn() })
  install()
  tab.focus()
  pick({ command: 'selectAll', runEngineCommand: true })
  expect(tab.selectAll).toHaveBeenCalledOnce()
  expect(execCommand).not.toHaveBeenCalled()
})

it('survives a browser page that is not ready', () => {
  const tab = Object.assign(place('webview'), {
    undo: () => {
      throw new Error('The WebView must be attached to the DOM')
    }
  })
  install()
  tab.focus()
  expect(() => pick({ command: 'undo', runEngineCommand: true })).not.toThrow()
})

it('a second install takes the place of the first, so a command never runs twice', () => {
  install()
  unsubscribe.mockClear()
  install()
  expect(unsubscribe).toHaveBeenCalledOnce()
})
