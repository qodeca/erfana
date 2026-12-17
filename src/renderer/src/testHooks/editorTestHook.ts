// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * E2E test hooks: `window.__erfanaTest.editorValue(container)`,
 * `window.__erfanaTest.editorView(container)` and
 * `window.__erfanaTest.editorSetCursor(container, lineNumber, column)`.
 *
 * `editorValue` returns the model value of the Monaco editor rendered inside
 * `container` (the `editor-monaco` element an e2e locator resolved), so a test
 * reads the editor directly instead of through select-all, copy and the OS
 * clipboard, which is machine-wide and can hand back a stale copy (lens review
 * finding 37). `editorView` returns where that editor is scrolled and which
 * line holds the cursor, so a test can prove an outside reload left the view
 * where the user had it (#478 P2, F15). `editorSetCursor` is the one writer:
 * it places the cursor by model position, because a click on a rendered line
 * cannot – Monaco renders only lines near the viewport, and with word wrap on a
 * long line is split across several `.view-line` rows, none of which holds the
 * whole line.
 *
 * `autosaveHold(panelId, on)` pauses and re-arms one editor tab's autosave
 * (`editorSaveRegistry.holdAutosave`), so a test of what an unsaved tab blocks
 * does not race the fixed autosave delay on a slow host: it holds the tab
 * after its edit, walks to the place under test, and lets go there – the
 * autosave then has its full delay again.
 *
 * Installed only when the launcher switched the hooks on (see
 * testHookSurface.ts); in every other run nothing is recorded.
 */
import type * as monaco from 'monaco-editor'
import { editorSaveRegistry } from '../services/editorSaveRegistry'

import { hooksEnabled, provideTestHook } from './testHookSurface'

const editors = new Set<monaco.editor.ICodeEditor>()

/** The registered editor rendered inside `container`, if any. */
function editorIn(container: Element): monaco.editor.ICodeEditor | null {
  for (const editor of editors) {
    if (container.contains(editor.getContainerDomNode())) return editor
  }
  return null
}

function editorValue(container: Element): string | null {
  return editorIn(container)?.getModel()?.getValue() ?? null
}

function editorView(container: Element): { scrollTop: number; cursorLine: number } | null {
  const editor = editorIn(container)
  const position = editor?.getPosition()
  if (!editor || !position) return null
  return { scrollTop: editor.getScrollTop(), cursorLine: position.lineNumber }
}

/**
 * Put the cursor of the editor inside `container` at a model position and
 * scroll it into view. An out-of-range position is clamped by the model, so
 * the caller compares what it asked for with what it got back.
 *
 * @returns Where the cursor ended up, or null when no live editor with a model
 * is there
 */
function editorSetCursor(
  container: Element,
  lineNumber: number,
  column: number
): { lineNumber: number; column: number } | null {
  const editor = editorIn(container)
  const model = editor?.getModel()
  if (!editor || !model) return null
  const position = model.validatePosition({ lineNumber, column })
  editor.setPosition(position)
  editor.revealPositionInCenterIfOutsideViewport(position)
  const placed = editor.getPosition()
  return placed ? { lineNumber: placed.lineNumber, column: placed.column } : null
}

/** The autosave holds a test took, by panel id. */
const autosaveHolds = new Map<string, () => void>()

/**
 * Hold (`on`) or let go the autosave of the editor tab `panelId`. Holding a
 * held tab, or letting go one not held, changes nothing.
 *
 * @returns Whether the tab is held now
 */
function autosaveHold(panelId: string, on: boolean): boolean {
  const release = autosaveHolds.get(panelId)
  if (on && release === undefined) autosaveHolds.set(panelId, editorSaveRegistry.holdAutosave(panelId))
  if (!on && release !== undefined) {
    autosaveHolds.delete(panelId)
    release()
  }
  return autosaveHolds.has(panelId)
}

/**
 * Make an editor's model readable through the hook. A no-op unless the hooks
 * are on. The editor is forgotten when it is disposed, or when the returned
 * function is called, whichever comes first.
 *
 * @returns A function that forgets the editor again
 */
export function registerTestEditor(editor: monaco.editor.ICodeEditor): () => void {
  if (!hooksEnabled()) return () => {}
  provideTestHook('editorValue', editorValue)
  provideTestHook('editorView', editorView)
  provideTestHook('editorSetCursor', editorSetCursor)
  provideTestHook('autosaveHold', autosaveHold)
  editors.add(editor)
  const forget = (): void => {
    editors.delete(editor)
  }
  editor.onDidDispose(forget)
  return forget
}
