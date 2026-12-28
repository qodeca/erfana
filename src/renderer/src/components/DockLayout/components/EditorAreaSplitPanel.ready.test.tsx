// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What {@link EditorAreaSplitPanel} does once dockview is ready: the Home tab,
 * what goes away with a closed tab, what a tab switch does, and the browser
 * events it hands on. Kept apart from the registration tests because the
 * module mocks differ (docs/windows/contributing.md § "Test-file split policy").
 */
import type { DockviewReadyEvent, ISplitviewPanelProps } from 'dockview'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WELCOME_PANEL_ID } from '../../../constants/panels'
import type { BrowserTabEventDeps } from '../../../services/browser/browserTabEvents'
import { useActivityBarStore } from '../../../stores/useActivityBarStore'
import { useProjectStore } from '../../../stores/useProjectStore'
import { promptDraftKey, usePromptDraftStore } from '../../../stores/usePromptDraftStore'
import { getFilePanelId, getSourcePanelId } from '../../../utils/openFileInPanel'

const seen = vi.hoisted(() => ({
  onReady: undefined as ((event: DockviewReadyEvent) => void) | undefined,
  events: undefined as BrowserTabEventDeps | undefined,
  openBrowserTab: vi.fn(),
  closeBrowserTab: vi.fn(),
  sync: vi.fn()
}))
vi.mock('dockview', () => ({
  DockviewReact: (props: { onReady: (event: DockviewReadyEvent) => void }) => {
    seen.onReady = props.onReady
    return <input aria-label="in the editor area" />
  }
}))
vi.mock('../../Panels/SourceCodePanel', () => ({ SourceCodePanel: () => null }))
vi.mock('../../Panels/MarkdownPreviewPanel', () => ({ MarkdownPreviewPanel: () => null }))
vi.mock('../../../services/preview/PreviewLinkRouter', () => ({ mountPreviewLinkRouter: () => ({ move: vi.fn(), dispose: vi.fn() }) }))
vi.mock('../../../services/preview/OverlayGuardService', () => ({ getOverlayGuard: () => ({ sync: seen.sync }) }))
vi.mock('../../../services/browser/browserTabLifecycle', async original => ({ ...(await original<object>()), closeBrowserTab: seen.closeBrowserTab }))
vi.mock('../../../utils/openBrowserTab', async original => ({ ...(await original<object>()), openBrowserTab: seen.openBrowserTab }))
vi.mock('../../../services/browser/browserTabEvents', () => ({
  mountBrowserTabEvents: (deps: BrowserTabEventDeps) => {
    seen.events = deps
    return () => {}
  }
}))

import { EditorAreaSplitPanel } from './EditorAreaSplitPanel'

/** A panel as dockview names it in its events, with a content element to focus. */
function panelOf(id: string) {
  const element = document.createElement('div')
  const content = document.createElement('div')
  content.className = 'panel-content'
  content.tabIndex = -1
  element.append(content)
  document.body.append(element)
  return { id, group: { element, focus: vi.fn(), locked: false }, content }
}

/** The area drawn and dockview ready; the callbacks dockview would call. */
function ready() {
  const home = panelOf(WELCOME_PANEL_ID)
  const on: { remove?: (panel: unknown) => void; active?: (panel: unknown) => void } = {}
  const api = {
    addPanel: vi.fn(() => home),
    onDidRemovePanel: (listener: (panel: unknown) => void) => void (on.remove = listener),
    onDidActivePanelChange: (listener: (panel: unknown) => void) => void (on.active = listener)
  }
  const setDockviewApi = vi.fn()
  const view = render(<EditorAreaSplitPanel {...({ params: { setDockviewApi } } as unknown as ISplitviewPanelProps)} />)
  act(() => seen.onReady!({ api } as unknown as DockviewReadyEvent))
  return { api, home, setDockviewApi, view, removed: on.remove!, active: on.active! }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
  useProjectStore.setState({ dockviewApi: null })
  useActivityBarStore.getState().setTerminalExpanded(false)
})

describe('EditorAreaSplitPanel – once dockview is ready', () => {
  it('opens the Home tab and locks its group, so no tab is dropped into it', () => {
    const { api, home } = ready()
    expect(api.addPanel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: WELCOME_PANEL_ID, component: 'welcome', tabComponent: 'welcomeTab' }))
    expect(home.group.locked).toBe(true)
  })

  it('hands its api up, which is how the rest of the app opens files', () => {
    const { api, setDockviewApi } = ready()
    expect(setDockviewApi).toHaveBeenCalledExactlyOnceWith(api)
  })
})

describe('EditorAreaSplitPanel – a tab that closes', () => {
  it('takes its own prompt drafts along and leaves those of the other tabs', () => {
    const { removed } = ready()
    const drafts = usePromptDraftStore.getState()
    const gone = promptDraftKey('editor-a', '1-2', 'editor-ask')
    const stays = promptDraftKey('editor-b', '1-2', 'editor-ask')
    drafts.set(gone, 'words of a')
    drafts.set(stays, 'words of b')
    removed({ id: 'editor-a' })
    expect(drafts.get(gone)).toBe('')
    expect(drafts.get(stays)).toBe('words of b')
  })

  it.each([
    ['source code', 'editor', getSourcePanelId, getFilePanelId],
    ['Markdown preview', 'markdownPreview', getFilePanelId, getSourcePanelId]
  ])('a %s tab whose file was renamed takes the drafts kept under the new name, not those of the other tab of that file', (_name, contentComponent, own, other) => {
    const { removed } = ready()
    const drafts = usePromptDraftStore.getState()
    const gone = promptDraftKey(own('/p/new.md'), '1-2', 'ask')
    const stays = promptDraftKey(other('/p/new.md'), '1-2', 'ask')
    drafts.set(gone, 'words of this tab')
    drafts.set(stays, 'words of the other tab')
    removed({ id: 'tab-of-the-old-name', params: { filePath: '/p/new.md' }, view: { contentComponent } })
    expect(drafts.get(gone)).toBe('')
    expect(drafts.get(stays)).toBe('words of the other tab')
    drafts.clear(stays)
  })

  it('closes the page in main when it was a browser tab', () => {
    ready().removed({ id: 'browser-panel-7' })
    expect(seen.closeBrowserTab).toHaveBeenCalledExactlyOnceWith('browser-panel-7')
  })

  it('asks main for nothing when it was a file tab', () => {
    ready().removed({ id: 'editor-a' })
    expect(seen.closeBrowserTab).not.toHaveBeenCalled()
  })
})

describe('EditorAreaSplitPanel – a tab that comes to the front', () => {
  it('a file tab ends the expanded terminal, so the file is in view', () => {
    const { active } = ready()
    useActivityBarStore.getState().setTerminalExpanded(true)
    active(panelOf('editor-a'))
    expect(useActivityBarStore.getState().terminalExpanded).toBe(false)
  })

  it('the Home tab leaves the expanded terminal as it is', () => {
    const { active, home } = ready()
    useActivityBarStore.getState().setTerminalExpanded(true)
    active(home)
    expect(useActivityBarStore.getState().terminalExpanded).toBe(true)
  })

  it('takes the keyboard focus into its content', () => {
    const { active } = ready()
    const panel = panelOf('editor-a')
    active(panel)
    vi.runAllTimers()
    expect(document.activeElement).toBe(panel.content)
  })

  it('has the preview guard look again, also when no tab is left', () => {
    const { active } = ready()
    active(panelOf('preview-a'))
    active(undefined)
    expect(seen.sync.mock.calls).toEqual([['preview-a'], [null]])
  })
})

describe('EditorAreaSplitPanel – what the browser events ask for', () => {
  it('a tab a page opened gets an editor tab, in the back when the page asked so', () => {
    ready()
    seen.events!.openPageTab({ tabId: 't9', background: true } as never)
    expect(seen.openBrowserTab).toHaveBeenCalledExactlyOnceWith(null, { tabId: 't9', background: true })
  })

  it('a tab main closed closes here too, and one already gone is no error', () => {
    const close = vi.fn()
    useProjectStore.setState({ dockviewApi: { getPanel: (id: string) => (id === 'browser-panel-1' ? { api: { close } } : undefined) } as never })
    ready()
    seen.events!.removePanel('browser-panel-1')
    seen.events!.removePanel('browser-panel-2')
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('the New browser tab key does nothing while another part of the window has the focus', () => {
    ready()
    const outside = document.createElement('input')
    document.body.append(outside)
    outside.focus()
    seen.events!.newTabCommand(true)
    expect(seen.openBrowserTab).not.toHaveBeenCalled()
  })

  it('the New browser tab key works while the focus is in the editor area', () => {
    const { view } = ready()
    view.getByLabelText('in the editor area').focus()
    seen.events!.newTabCommand(true)
    expect(seen.openBrowserTab).toHaveBeenCalledTimes(1)
  })

  it('the New browser tab menu item works wherever the focus is', () => {
    ready()
    const outside = document.createElement('input')
    document.body.append(outside)
    outside.focus()
    seen.events!.newTabCommand(false)
    expect(seen.openBrowserTab).toHaveBeenCalledTimes(1)
  })
})
