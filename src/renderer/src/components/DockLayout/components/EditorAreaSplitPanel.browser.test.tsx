// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * EditorAreaSplitPanel's built-in browser wiring (spec 025, commit 17): a
 * removed browser editor tab closes main's tab; a page-opened tab gets an
 * editor tab.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { DockviewReadyEvent, ISplitviewPanelProps } from 'dockview'

const captured = vi.hoisted(() => ({ onReady: undefined as undefined | ((event: DockviewReadyEvent) => void) }))
vi.mock('dockview', () => ({
  DockviewReact: (props: { onReady: (event: DockviewReadyEvent) => void }) => {
    captured.onReady = props.onReady
    return null
  }
}))
vi.mock('../../Panels/SourceCodePanel', () => ({ SourceCodePanel: () => null }))
vi.mock('../../Panels/MarkdownPreviewPanel', () => ({ MarkdownPreviewPanel: () => null }))
vi.mock('../../../utils/logger', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))
vi.mock('../../../services/preview/PreviewLinkRouter', () => ({
  mountPreviewLinkRouter: () => ({ move: vi.fn(), dispose: vi.fn() })
}))
const events = vi.hoisted(() => ({
  openPageTab: undefined as undefined | ((event: unknown) => void),
  newTabCommand: undefined as undefined | ((byKey: boolean) => void)
}))
vi.mock('../../../services/browser/browserTabEvents', () => ({
  mountBrowserTabEvents: (deps: { openPageTab: (event: unknown) => void; newTabCommand: (byKey: boolean) => void }) => {
    events.openPageTab = deps.openPageTab
    events.newTabCommand = deps.newTabCommand
    return () => undefined
  }
}))
const closeBrowserTab = vi.hoisted(() => vi.fn())
vi.mock('../../../services/browser/browserTabLifecycle', () => ({ closeBrowserTab }))
const openBrowserTab = vi.hoisted(() => vi.fn())
vi.mock('../../../utils/openBrowserTab', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/openBrowserTab')>()),
  openBrowserTab
}))

import { EditorAreaSplitPanel } from './EditorAreaSplitPanel'
import { useProjectStore } from '../../../stores/useProjectStore'
import { usePromptDraftStore } from '../../../stores/usePromptDraftStore'
import { TEST_IDS } from '../../../constants/testids'
import { registerOverlay, resetOverlayStackForTests } from '../../../utils/overlayStack'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  resetOverlayStackForTests()
  useProjectStore.setState({ dockviewApi: null })
})

describe('EditorAreaSplitPanel – built-in browser', () => {
  it('closes main’s tab when dockview removes a browser panel, and only then', () => {
    render(<EditorAreaSplitPanel {...({ params: {} } as unknown as ISplitviewPanelProps)} />)
    let removed: ((panel: { id: string }) => void) | undefined
    const dispose = { dispose: vi.fn() }
    captured.onReady?.({
      api: {
        addPanel: vi.fn(() => ({ group: {} })),
        onDidActivePanelChange: vi.fn(() => dispose),
        onDidRemovePanel: vi.fn((listener: (panel: { id: string }) => void) => {
          removed = listener
          return dispose
        })
      }
    } as unknown as DockviewReadyEvent)
    usePromptDraftStore.getState().set('editor-a.md|4-9|ask', 'why?')
    usePromptDraftStore.getState().set('editor-b.md|1-1|ask', 'kept')
    removed?.({ id: 'editor-a.md' })
    expect(closeBrowserTab).not.toHaveBeenCalled()
    // #530 F11: a closed editor tab takes its prompt drafts with it, and only its own.
    expect([...usePromptDraftStore.getState().drafts.keys()]).toEqual(['editor-b.md|1-1|ask'])
    usePromptDraftStore.setState({ drafts: new Map() })
    removed?.({ id: 'browser-panel-2' })
    expect(closeBrowserTab).toHaveBeenCalledExactlyOnceWith('browser-panel-2')
  })

  it('opens an editor tab for a tab the page opened, in the background when asked', () => {
    const api = { marker: true }
    useProjectStore.setState({ dockviewApi: api as never })
    render(<EditorAreaSplitPanel {...({ params: {} } as unknown as ISplitviewPanelProps)} />)
    events.openPageTab?.({ tabId: 'browser-tab-4', openerTabId: 'browser-tab-1', background: true })
    expect(openBrowserTab).toHaveBeenCalledWith(api, { tabId: 'browser-tab-4', background: true })
  })

  it('opens no tab from the new-tab key behind an open dialog, and does so once it is closed', () => {
    render(<EditorAreaSplitPanel {...({ params: {} } as unknown as ISplitviewPanelProps)} />)
    const inArea = document.createElement('button')
    screen.getByTestId(TEST_IDS.EDITOR_AREA).append(inArea)
    inArea.focus()
    const dialog = document.body.appendChild(document.createElement('div'))
    registerOverlay({ ref: { current: dialog }, zIndex: 1, modal: true, getEscapeHandler: () => null })

    events.newTabCommand?.(true)
    expect(openBrowserTab).not.toHaveBeenCalled()

    resetOverlayStackForTests()
    dialog.remove()
    events.newTabCommand?.(true)
    expect(openBrowserTab).toHaveBeenCalledOnce()
  })
})
