// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { useEffect, useRef } from 'react'
import {
  DockviewReact,
  DockviewReadyEvent,
  ISplitviewPanelProps,
  IDockviewPanelProps,
  type IDockviewPanel
} from 'dockview'
import { MarkdownPreviewPanel, type MarkdownPreviewPanelParams } from '../../Panels/MarkdownPreviewPanel'
import { SourceCodePanel, type SourceCodePanelParams } from '../../Panels/SourceCodePanel'
import { ImageViewerPanel, type ImageViewerPanelParams } from '../../Panels/ImageViewerPanel'
import { SwitchableHtmlPreviewPanel, type HtmlPreviewPanelParams } from '../../Panels/HtmlPreviewPanel'
import { BrowserPanel } from '../../Panels/BrowserPanel'
import { PanelErrorBoundary } from '../../Panels/PanelErrorBoundary'
import { WelcomePanel } from '../../Panels/WelcomePanel'
import { WelcomeTab } from '../../Panels/WelcomeTab'
import { EditorTab, SourceCodeTab, ImageTab, HtmlPreviewTab, BrowserTab, NewBrowserTabButton } from '../../Tabs'
import { closePanel } from '../../Tabs/tabOperations'
import { useOptionalDialog } from '../../Dialog/DialogContext'
import { getOverlayGuard } from '../../../services/preview/OverlayGuardService'
import { mountPreviewLinkRouter } from '../../../services/preview/PreviewLinkRouter'
import { useUnsavedSourcesFeed } from '../../../hooks/useUnsavedSourcesFeed'
import { useActivityBarStore } from '../../../stores/useActivityBarStore'
import { useProjectStore } from '../../../stores/useProjectStore'
import { usePromptDraftStore } from '../../../stores/usePromptDraftStore'
import { usePreviewTabStore } from '../../../stores/usePreviewTabStore'
import { logger } from '../../../utils/logger'
import { filePanelKindOf, getFilePanelId, getSourcePanelId } from '../../../utils/openFileInPanel'
import { useProjectManagementContext } from '../../../context/ProjectManagementContext'
import { mountBrowserTabEvents } from '../../../services/browser/browserTabEvents'
import { closeBrowserTab } from '../../../services/browser/browserTabLifecycle'
import {
  BROWSER_PANEL_COMPONENT,
  BROWSER_TAB_COMPONENT,
  focusInEditorArea,
  isBrowserPanelId,
  openBrowserTab,
  type BrowserPanelParams
} from '../../../utils/openBrowserTab'
import { useActiveTabInView } from '../hooks/useActiveTabInView'
import { useTabOverflowOccluder } from '../hooks/useTabOverflowOccluder'
import { isModalOpen } from '../../../utils/modalShortcutGate'
import { TabOverflowMenu } from './TabOverflowMenu'
import { TEST_IDS } from '../../../constants/testids'
import { WELCOME_PANEL_ID } from '../../../constants/panels'

/**
 * Image viewer registration wrapper.
 *
 * The error boundary is mounted **here**, at the registration site, rather than
 * inside `ImageViewerPanel`: a boundary rendered by the component it is meant to
 * protect cannot catch that component's own hook errors, and the #70 work puts
 * the file-watch subscription and the decode pipeline in exactly those hooks.
 *
 * Keyed by `filePath` so a panel that failed on one image does not stay stuck at
 * "unavailable" after the tab is pointed at another file.
 *
 * Declared at module scope: an inline arrow in `editorComponents` would be a new
 * component type on every render and remount every image tab.
 */
const ImageViewerPanelWithBoundary = (
  props: IDockviewPanelProps<ImageViewerPanelParams>
): JSX.Element => (
  <PanelErrorBoundary
    key={props.params?.filePath ?? 'none'}
    componentName="Image viewer"
  >
    <ImageViewerPanel {...props} />
  </PanelErrorBoundary>
)

/** Source code tab registration wrapper: same rationale as {@link ImageViewerPanelWithBoundary}. */
const SourceCodePanelWithBoundary = (props: IDockviewPanelProps<SourceCodePanelParams>): JSX.Element => (
  <PanelErrorBoundary key={props.params?.filePath ?? 'none'} componentName="Source code">
    <SourceCodePanel {...props} />
  </PanelErrorBoundary>
)

/** Markdown preview registration wrapper: same rationale as {@link ImageViewerPanelWithBoundary}. */
const MarkdownPreviewPanelWithBoundary = (props: IDockviewPanelProps<MarkdownPreviewPanelParams>): JSX.Element => (
  <PanelErrorBoundary key={props.params?.filePath ?? 'none'} componentName="Markdown preview">
    <MarkdownPreviewPanel {...props} />
  </PanelErrorBoundary>
)

/**
 * HTML preview registration wrapper (Issue #74, work item 80).
 *
 * Same rationale as {@link ImageViewerPanelWithBoundary}: the error boundary is
 * mounted at the registration site so it can catch the panel's own hook errors
 * (bounds loop, lifecycle open/close, the find provider). Declared at module
 * scope so it is not a new component type each render — a remount would tear
 * down and re-open the native `WebContentsView`.
 *
 * KEYED BY PANEL ID, NOT BY FILE (issue #124, part 3 §3.4) – unlike the image
 * viewer. A preview tab moves to another page inside the same view, and
 * `params.filePath` changes with it; a key on the file would remount the panel
 * on every move, destroying the view and the tab's history. The page goes in
 * as `resetKey` instead, so a panel stuck on its fallback recovers when the tab
 * shows another page, with no remount while it is healthy. After a crash,
 * Retry remounts the panel, which opens `params.filePath` – the page the tab
 * shows now, not the one it was opened on.
 */
const HtmlPreviewPanelWithBoundary = (
  props: IDockviewPanelProps<HtmlPreviewPanelParams>
): JSX.Element => (
  <PanelErrorBoundary
    key={props.params?.panelId || props.api.id}
    resetKey={props.params?.filePath ?? null}
    componentName="HTML preview"
  >
    <SwitchableHtmlPreviewPanel {...props} />
  </PanelErrorBoundary>
)

/**
 * Built-in browser registration wrapper (spec 025, commit 17).
 *
 * The boundary is keyed by the project and the panel: a browser tab belongs to
 * one project's profile, so a panel that failed under one project never stays
 * "unavailable" under the next (src/renderer/CLAUDE.md, error containment).
 * The tab itself outlives a boundary remount (`browserTabLifecycle`).
 */
const BrowserPanelWithBoundary = (props: IDockviewPanelProps<BrowserPanelParams>): JSX.Element => {
  const { projectPath } = useProjectManagementContext()
  return (
    <PanelErrorBoundary key={`${projectPath ?? 'none'}:${props.api.id}`} componentName="Browser tab">
      <BrowserPanel {...props} />
    </PanelErrorBoundary>
  )
}

/**
 * Closes a tab by id for the preview move coordinator: the one-file-one-tab
 * rule closes the other tabs showing a page once main accepted the move.
 * `closePanel` clears the dirty flag first, which is how a "Don't save"
 * answer drops the edits – only after the commit (issue #124, part 3 §3.6).
 *
 * @param panelId - The tab to close
 */
function closeTabById(panelId: string): void {
  const api = useProjectStore.getState().dockviewApi
  if (api) closePanel(api, panelId)
}

/**
 * Drops the prompt drafts of a tab that closes. The menus of a text tab keep them
 * under the id made from its file, and a tab whose file was renamed has the id of the old name.
 */
function forgetDraftsOf(panel: IDockviewPanel): void {
  const { forgetTab } = usePromptDraftStore.getState()
  forgetTab(panel.id)
  const filePath = (panel.params as { filePath?: unknown } | undefined)?.filePath
  if (typeof filePath !== 'string') return
  const kind = filePanelKindOf(panel)
  if (kind === 'editor') forgetTab(getSourcePanelId(filePath))
  if (kind === 'markdown') forgetTab(getFilePanelId(filePath))
}

/**
 * Center splitview panel that hosts the nested DockviewReact instance holding
 * every editor and image-viewer tab.
 *
 * Mounted by `AppDockLayout` as the `editorArea` splitview component. It hands
 * its `DockviewApi` back to the parent through `params.setDockviewApi` once
 * dockview is ready, which is how the rest of the app opens files into tabs.
 *
 * @param props - Splitview panel props; `params.setDockviewApi` receives the API
 * @returns The editor-area dockview container
 */
export const EditorAreaSplitPanel = (props: ISplitviewPanelProps): JSX.Element => {
  // The ONLY creator of the preview link router and its move coordinator
  // (issue #124, RA2-5): mounted here with the unsaved-changes prompt and
  // `closePanel`, disposed on unmount, so a remounted dialog provider binds its
  // own prompt. Optional on purpose: outside a provider the router still
  // routes, and refuses any move that would need the prompt.
  const prompt = useOptionalDialog()?.showUnsavedChanges
  useEffect(() => {
    const router = mountPreviewLinkRouter({ prompt, closePanel: closeTabById })
    return () => router.dispose()
  }, [prompt])

  // HTML Preview comments (decision 13): main refuses a comment write into a
  // file this window holds unsaved editor changes for. Once per window.
  useUnsavedSourcesFeed()

  // The built-in browser's window-wide events, once per window: tab state and
  // focus into the store, local addresses for the empty tab, and an editor tab
  // for each tab a page opened.
  const areaRef = useRef<HTMLDivElement>(null)
  // The list of tabs that do not fit opens over the page area: a native page steps aside.
  useTabOverflowOccluder(areaRef)
  useActiveTabInView(areaRef)
  useEffect(
    () =>
      mountBrowserTabEvents({
        openPageTab: (event) =>
          openBrowserTab(useProjectStore.getState().dockviewApi, { tabId: event.tabId, background: event.background }),
        // Main closed the tab (its close went through, Forget, the page): the editor tab goes.
        removePanel: (panelId) => useProjectStore.getState().dockviewApi?.getPanel(panelId)?.api.close(),
        // App menu → New browser tab. From Ctrl/Cmd+T only while focus is in the editor
        // area (or nowhere), so a terminal or another panel keeps the key (025-FR-014).
        newTabCommand: (byKey) => {
          if (byKey && (isModalOpen() || !focusInEditorArea(areaRef.current))) return
          openBrowserTab(useProjectStore.getState().dockviewApi)
        }
      }),
    []
  )

  const onEditorReady = (event: DockviewReadyEvent) => {
    logger.info('📝 Editor DockView ready')

    // Create the welcome/home panel
    const welcomePanel = event.api.addPanel({
      id: WELCOME_PANEL_ID,
      component: 'welcome',
      title: '',
      tabComponent: 'welcomeTab'
    })

    // Disable dragging for welcome tab
    if (welcomePanel) {
      welcomePanel.group.locked = true
    }

    // A preview tab's UI state (its link mode, its Back and Forward state)
    // lives as long as the TAB, not its React tree: the error boundary
    // remounts a crashed panel, and that must not reset the mode (part 3 §3.4).
    // So it is dropped here, when dockview removes the panel, and nowhere else.
    event.api.onDidRemovePanel((panel) => {
      usePreviewTabStore.getState().removePanel(panel.id)
      // A tab's prompt drafts last until it closes (#530): the editor's and the previews' are keyed by panel id.
      forgetDraftsOf(panel)
      // A browser tab lives as long as its editor tab: main closes it now.
      if (isBrowserPanelId(panel.id)) closeBrowserTab(panel.id)
    })

    // Listen for active panel changes and focus the panel content
    event.api.onDidActivePanelChange((panel) => {
      // Recompute preview visibility on every tab switch (design §1.8 X18): a
      // tab switch changes no occluder count, so the overlay guard has no other
      // trigger to hide the preview when you switch away / show it when you
      // switch back. Safe for non-preview panels — the guard is a no-op unless a
      // preview is live.
      getOverlayGuard().sync(panel?.id ?? null)

      if (panel) {
        if (panel.id !== WELCOME_PANEL_ID) {
          // Revealing any editor/image file exits terminal-expand (decision: auto-collapse).
          useActivityBarStore.getState().setTerminalExpanded(false)
        }

        // Focus the group to show the active indicator
        panel.group.focus()

        // Use setTimeout to ensure the DOM is ready and focus the content
        setTimeout(() => {
          const panelElement = panel.group.element.querySelector('.panel-content, .markdown-editor-panel')
          if (panelElement instanceof HTMLElement) {
            panelElement.focus()
          }
        }, 0)
      }
    })

    // Pass the API to parent via params callback
    if (props.params?.setDockviewApi) {
      props.params.setDockviewApi(event.api)
    }
  }

  // Dockview components registry for editor area. The `htmlPreview` /
  // `htmlPreviewTab` ids MUST match `openFileInPanel`'s PANEL_KIND_DESCRIPTORS
  // (issue #74, work item 80) or a `.html` file opens on an unknown component.
  const editorComponents = {
    editor: SourceCodePanelWithBoundary,
    markdownPreview: MarkdownPreviewPanelWithBoundary,
    imageViewer: ImageViewerPanelWithBoundary,
    htmlPreview: HtmlPreviewPanelWithBoundary,
    [BROWSER_PANEL_COMPONENT]: BrowserPanelWithBoundary,
    welcome: WelcomePanel
  }

  return (
    <div ref={areaRef} style={{ width: '100%', height: '100%' }} data-testid={TEST_IDS.EDITOR_AREA}>
      <DockviewReact
        components={editorComponents}
        tabComponents={{
          welcomeTab: WelcomeTab,
          editorTab: SourceCodeTab,
          markdownTab: EditorTab,
          imageTab: ImageTab,
          htmlPreviewTab: HtmlPreviewTab,
          [BROWSER_TAB_COMPONENT]: BrowserTab
        }}
        leftHeaderActionsComponent={NewBrowserTabButton}
        onReady={onEditorReady}
        className="dockview-theme-dark"
        // Dockview is used for editor tabs only — never docking/splitting (see
        // docs/architecture.md). Disabling DnD drops the `dv-draggable` class from the
        // tab-header void area, removing the misleading open-hand "grab" cursor at its
        // source and preventing accidental group splits/tear-outs. Tabs still switch and
        // close normally.
        //
        // Drag occluder (issue #74, work item 80): the 'drag' OccluderKind exists
        // to hide the native preview view during a tab drag. It is deliberately
        // NOT wired here because `disableDnd` means no drag can start — a producer
        // for an event that cannot fire would be dead code (and untestable). If
        // DnD is ever enabled, push `useOccluder('drag', dragging)` from the drag
        // start/end events; OverlayGuardService already consumes that kind.
        disableDnd
      />
      <TabOverflowMenu areaRef={areaRef} />
    </div>
  )
}
