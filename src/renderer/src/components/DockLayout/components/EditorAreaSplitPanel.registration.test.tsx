// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests that {@link EditorAreaSplitPanel} registers the HTML preview component
 * and tab under the exact ids `openFileInPanel` opens them with (Issue #74,
 * work item 80). A mismatch means a `.html` file opens on an unknown component.
 *
 * It is also the ONLY creator of the preview link router (issue #124, RA2-5):
 * mounted with the unsaved-changes prompt and `closePanel`, disposed on
 * unmount. Rendered inside a `DialogProvider`, as in the app (changed on
 * purpose, WI-19).
 *
 * `dockview` is mocked to capture the `components` / `tabComponents` props;
 * `SourceCodePanel` is mocked because it transitively imports the
 * `monaco-editor` value module, which does not resolve in the renderer test env.
 *
 * @see EditorAreaSplitPanel.tsx
 * @see openFileInPanel.ts (PANEL_KIND_DESCRIPTORS)
 */

import type { ComponentType } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ISplitviewPanelProps } from 'dockview'

import { DialogProvider } from '../../Dialog/DialogContext'
import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import { useOverlayOccluderStore } from '../../../stores/useOverlayOccluderStore'
import { useProjectStore } from '../../../stores/useProjectStore'

/** The props the mocked DockviewReact received. */
const captured: {
  components?: Record<string, unknown>
  tabComponents?: Record<string, unknown>
  leftHeaderActionsComponent?: unknown
} = {}

/** A panel that draws its file, or breaks on one named "bad". */
const brokenPanel = vi.hoisted(() => (kind: string, filePath: string): string => {
  if (filePath.includes('bad')) throw new Error(`the ${kind} panel broke`)
  return `${kind} of ${filePath}`
})
vi.mock('dockview', () => ({
  DockviewReact: (props: {
    components: Record<string, unknown>
    tabComponents: Record<string, unknown>
    leftHeaderActionsComponent?: unknown
  }) => {
    captured.components = props.components
    captured.tabComponents = props.tabComponents
    captured.leftHeaderActionsComponent = props.leftHeaderActionsComponent
    // Where the real one opens its list of tabs that do not fit.
    return <div className="dv-popover-anchor" />
  }
}))

// SourceCodePanel pulls in monaco-editor (unresolvable in the test env).
vi.mock('../../Panels/SourceCodePanel', () => ({ SourceCodePanel: ({ params }: { params: { filePath: string } }) => brokenPanel('source', params.filePath) }))
vi.mock('../../Panels/MarkdownPreviewPanel', () => ({ MarkdownPreviewPanel: ({ params }: { params: { filePath: string } }) => brokenPanel('preview', params.filePath) }))

// The renderer logger has no bridge here; mocked so a run stays quiet.
const mockLogger = vi.hoisted(() => ({
  trace: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  fatal: vi.fn()
}))
vi.mock('../../../utils/logger', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  logger: mockLogger
}))

/** Each router the panel mounted: the deps it got and its dispose spy. */
const routers = vi.hoisted(
  () =>
    [] as Array<{
      deps: { prompt?: unknown; closePanel: (panelId: string) => void }
      dispose: Mock
    }>
)
vi.mock('../../../services/preview/PreviewLinkRouter', () => ({
  mountPreviewLinkRouter: (deps: (typeof routers)[number]['deps']) => {
    const dispose = vi.fn()
    routers.push({ deps, dispose })
    return { move: vi.fn(), dispose }
  }
}))

// The built-in browser's window events need the preload bridge; spied here.
const browserEvents = vi.hoisted(() => ({ mounted: 0, disposed: 0 }))
vi.mock('../../../services/browser/browserTabEvents', () => ({
  mountBrowserTabEvents: () => {
    browserEvents.mounted += 1
    return () => {
      browserEvents.disposed += 1
    }
  }
}))

import { EditorAreaSplitPanel } from './EditorAreaSplitPanel'

const props = (): ISplitviewPanelProps =>
  ({ params: { setDockviewApi: vi.fn() } }) as unknown as ISplitviewPanelProps

/** Renders the panel the way the app does – inside a dialog provider. */
const renderInApp = () =>
  render(
    <DialogProvider>
      <EditorAreaSplitPanel {...props()} />
    </DialogProvider>
  )

beforeEach(() => {
  captured.components = undefined
  captured.tabComponents = undefined
  routers.length = 0
  browserEvents.mounted = 0
  browserEvents.disposed = 0
})

afterEach(() => {
  useProjectStore.setState({ dockviewApi: null })
})

describe('EditorAreaSplitPanel registration', () => {
  it('registers the htmlPreview component and htmlPreviewTab', () => {
    renderInApp()

    expect(captured.components).toBeDefined()
    expect(captured.components).toHaveProperty('htmlPreview')
    expect(captured.tabComponents).toHaveProperty('htmlPreviewTab')
  })

  it('keeps the editor and image registrations alongside it', () => {
    renderInApp()

    expect(captured.components).toHaveProperty('editor')
    expect(captured.components).toHaveProperty('imageViewer')
    expect(captured.tabComponents).toHaveProperty('editorTab')
    expect(captured.tabComponents).toHaveProperty('imageTab')
    expect(captured.components).toHaveProperty('markdownPreview')
    expect(captured.tabComponents).toHaveProperty('markdownTab')
  })

  it.each([
    ['editor', 'source'],
    ['markdownPreview', 'preview']
  ])('a broken %s tab breaks alone, and the next file in it shows again', (component, kind) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderInApp()
    const Panel = captured.components![component] as ComponentType<Record<string, unknown>>
    const { rerender } = render(<Panel params={{ filePath: '/project/bad.md' }} />)
    expect(screen.queryByText(/of \/project/)).toBeNull()
    rerender(<Panel params={{ filePath: '/project/good.md' }} />)
    expect(screen.getByText(`${kind} of /project/good.md`)).toBeInTheDocument()
    quiet.mockRestore()
  })

  it('registers the browser panel, its tab and the New browser tab tool, and mounts the browser events once', () => {
    const { unmount } = renderInApp()

    expect(captured.components).toHaveProperty('browser')
    expect(captured.tabComponents).toHaveProperty('browserTab')
    expect(captured.leftHeaderActionsComponent).toBeDefined()
    expect(browserEvents.mounted).toBe(1)
    unmount()
    expect(browserEvents.disposed).toBe(1)
  })
})

describe('EditorAreaSplitPanel – what it wires around a live preview', () => {
  afterEach(() => {
    // Unmounted first: with the settings gone the tab would run its page.
    cleanup()
    useGlobalSettingsStore.setState({ settings: null })
    useOverlayOccluderStore.getState().reset()
  })

  it('a preview tab says so when "Run HTML files" is off, instead of staying an empty white page', () => {
    renderInApp()
    useGlobalSettingsStore.setState({ settings: { htmlPreview: { enabled: false } } as never })
    const Preview = captured.components!.htmlPreview as ComponentType<Record<string, unknown>>
    render(<Preview params={{ filePath: '/project/a.html' }} api={{ id: 'preview-1', isActive: false, onDidActiveChange: () => ({ dispose: () => {} }) }} containerApi={{}} />)
    expect(screen.getByRole('alert')).toHaveTextContent('This page is not running because “Run HTML files” is off. Turn it on in Settings to see the page.')
  })

  it('the open list of tabs that do not fit covers a live page', async () => {
    const { container } = renderInApp()
    await act(async () => {
      container.querySelector('.dv-popover-anchor')!.append(document.createElement('div'))
      await Promise.resolve()
    })
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
  })
})

describe('EditorAreaSplitPanel – the one preview link router (issue #124)', () => {
  it('mounts the router once, with the dialog prompt, and disposes it on unmount', () => {
    const view = renderInApp()

    expect(routers).toHaveLength(1)
    expect(typeof routers[0].deps.prompt).toBe('function')

    view.unmount()

    expect(routers[0].dispose).toHaveBeenCalledTimes(1)
  })

  it('still mounts outside a dialog provider, with no prompt (moves that need one are refused)', () => {
    render(<EditorAreaSplitPanel {...props()} />)

    expect(routers).toHaveLength(1)
    expect(routers[0].deps.prompt).toBeUndefined()
  })

  it('closes a tab through the project store api, clearing its dirty flag first', () => {
    const close = vi.fn()
    const getPanel = vi.fn((id: string) => (id === 'editor-b' ? { api: { close } } : undefined))
    useProjectStore.setState({ dockviewApi: { getPanel } as never })
    useProjectStore.getState().setEditorDirty('editor-b', true)
    renderInApp()

    routers[0].deps.closePanel('editor-b')
    routers[0].deps.closePanel('editor-gone')

    expect(close).toHaveBeenCalledTimes(1)
    expect(useProjectStore.getState().dirtyPanelIds.has('editor-b')).toBe(false)
  })

  it('does nothing when asked to close a tab with no project open', () => {
    renderInApp()

    expect(() => routers[0].deps.closePanel('editor-b')).not.toThrow()
  })
})
