// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Test harness for Markdown Preview comments (spec 024 commit 13): the real
 * preview, the real host and the real shared components, with the
 * `window.api.fileComments` bridge replaced by mocks and the panel reduced to
 * what `useMarkdownComments` needs.
 */
import { useState } from 'react'
import { expect, vi, type Mock } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { TEST_IDS } from '../../../../constants/testids'
import type { CommentFileView, CommentThreadView } from '../../../../../../shared/ipc/comment-common-schema'
import type { ThreadPlacement } from '../../../../../../shared/ipc/file-comment-schema'
import type { CommentIdentitySettings } from '../../../../../../shared/ipc/global-settings-schema'
import { useGlobalSettingsStore } from '../../../../stores/useGlobalSettingsStore'
import { usePreviewCommentStore, commentDrafts } from '../../../../stores/usePreviewCommentStore'
import { useProjectStore } from '../../../../stores/useProjectStore'
import { globalSettings } from '../../../../test-utils/globalSettings'
import { DialogProvider } from '../../../Dialog'
import { DialogManager } from '../../../Dialog/DialogManager'
import { ToastProvider } from '../../../Toast/ToastContext'
import { MarkdownPreview } from '../../MarkdownPreview'
import type { ViewMode } from '../../MarkdownEditorPanel/types'
import { useMarkdownComments, type UseMarkdownCommentsOptions } from '../useMarkdownComments'
import { SearchBar } from '../../../Search'
import type { SearchProvider } from '../../../../providers/search'

/** The boxes {@link layOutForBubble} gives where jsdom has none: the scroller, and a block inside it. */
const SCROLLER_BOX = { x: 0, y: 0, width: 800, height: 600 } as const
const BLOCK_BOX = { x: 40, y: 100, width: 300, height: 20 } as const

function giveBox(element: Element, box: { x: number; y: number; width: number; height: number }): void {
  const rect = element.getBoundingClientRect()
  if (rect.width > 0 && rect.height > 0) return
  vi.spyOn(element, 'getBoundingClientRect').mockImplementation(() => DOMRect.fromRect(box))
}

/**
 * jsdom lays nothing out, and the "…" bubble only shows for a target in view
 * (`selectBubble.ts`): give the preview's scroller and `element` a box where
 * they have none. A box a test already gave is kept.
 *
 * @param element - The block the bubble is about.
 */
export function layOutForBubble(element: HTMLElement): void {
  const scroller = element.closest('.markdown-preview')
  if (scroller !== null) giveBox(scroller, SCROLLER_BOX)
  giveBox(element, BLOCK_BOX)
}

/**
 * Click the "…" bubble of what Select mode has selected (owner decisions
 * 2026-12-16), and wait for the Select menu it opens.
 *
 * @param user - The test's user.
 * @returns The open Select menu.
 */
export async function openSelectMenu(user: UserEvent): Promise<HTMLElement> {
  await user.click(await screen.findByTestId(TEST_IDS.COMMENT_HOST_ACTIONS_BUBBLE))
  return screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
}

/**
 * Select mode's way to a block's Select menu (owner decisions 2026-12-16): a
 * click selects the block and shows its "…" bubble; the bubble opens the menu.
 *
 * @param user - The test's user.
 * @param block - The block; Select mode must be on.
 * @returns The open Select menu.
 */
export async function selectMenuOn(user: UserEvent, block: HTMLElement): Promise<HTMLElement> {
  layOutForBubble(block)
  await user.click(block)
  return openSelectMenu(user)
}

/** Where {@link dragWords} presses and lets go: farther apart than a click may travel (`overlayCore/gesture`). */
const DRAG_FROM = { clientX: 10, clientY: 10 } as const
const DRAG_TO = { clientX: 80, clientY: 10 } as const

/**
 * A drag over `element` that leaves the words `select` sets selected, as a
 * drag does: in Select mode it selects them and puts the "…" bubble at their
 * end, and opens nothing. The test gives the selection its line boxes (jsdom
 * has no layout for ranges); the scroller gets a box here.
 *
 * @param element - Where the drag runs.
 * @param select - Sets the selection the drag leaves.
 */
export function dragWords(element: HTMLElement, select: () => void): void {
  const scroller = element.closest('.markdown-preview')
  if (scroller !== null) giveBox(scroller, SCROLLER_BOX)
  fireEvent.mouseDown(element, { button: 0, ...DRAG_FROM })
  select()
  fireEvent.mouseUp(element, { button: 0, ...DRAG_TO })
  fireEvent.click(element, { button: 0, ...DRAG_TO })
}

/**
 * Select mode's way to the menu about words: a drag selects them, and their
 * "…" bubble opens the Select menu.
 *
 * @param user - The test's user.
 * @param element - Where the drag runs; Select mode must be on.
 * @param select - Sets the selection the drag leaves.
 * @returns The open Select menu.
 */
export async function wordsMenuOn(user: UserEvent, element: HTMLElement, select: () => void): Promise<HTMLElement> {
  dragWords(element, select)
  return openSelectMenu(user)
}

/**
 * Select mode's way to a new comment: a click selects the block, its "…"
 * bubble opens the Select menu, and the menu's "Add comment" opens the window.
 *
 * @param user - The test's user.
 * @param block - The block to comment on; Select mode must be on.
 */
export async function addCommentOn(user: UserEvent, block: HTMLElement): Promise<void> {
  await selectMenuOn(user, block)
  await user.click(await screen.findByTestId(TEST_IDS.COMMENT_MENU_ADD))
}

const COMMENT_DIALOG_TITLE = { new: 'Add comment', threads: 'Comment thread' } as const

/**
 * The comment dialog (#530 slice 7): titled with its action, the target named
 * once – in its context box. Waits until the box names `name` exactly.
 *
 * @param kind - `new` ("Add comment") or `threads` ("Comment thread").
 * @param name - The context box's name line, e.g. "List item".
 * @returns The dialog.
 */
export async function findCommentDialog(kind: keyof typeof COMMENT_DIALOG_TITLE, name: string): Promise<HTMLElement> {
  let found: HTMLElement | null = null
  await waitFor(() => {
    const dialog = screen.getByRole('dialog', { name: COMMENT_DIALOG_TITLE[kind] })
    expect(dialog.querySelector('.erf-context-box__name')?.textContent?.trim()).toBe(name)
    found = dialog
  })
  return found as unknown as HTMLElement
}

export const PANEL_ID = 'editor-notes'
export const FILE_PATH = '/project/notes.md'
export const DRAFT_TOKEN = '0123456789abcdef0123456789abcdef'
export const RAW_HASH = 'a'.repeat(64)

/** The mocked `window.api.fileComments`. */
export interface FileCommentsMock {
  list: Mock
  openDraft: Mock
  save: Mock
  release: Mock
  onChanged: Mock
  /** Fire `file-comment:changed` for the harness panel. */
  emitChanged: () => void
  /** Fire `file-comment:saveSettled` for the harness panel. */
  emitSettled: (payload: Record<string, unknown>) => void
}

/** One open thread on the block that starts on `line` with `tag`. */
export function thread(key: string, line: number, tag: string, patch: Partial<CommentThreadView> = {}): CommentThreadView {
  return {
    threadKey: key,
    rawHash: RAW_HASH,
    status: 'open',
    line,
    tag,
    classes: [],
    attached: true,
    notVisible: false,
    messages: [{ id: 'm1', by: { name: 'Ada' }, at: '2026-10-29T10:00:00Z', text: `Comment ${key}` }],
    ...patch
  }
}

/** The file view main answers with. */
export function fileView(threads: CommentThreadView[] = [], patch: Partial<CommentFileView> = {}): CommentFileView {
  return {
    fileKey: 'file-key',
    displayPath: 'notes.md',
    filePath: FILE_PATH,
    frame: false,
    writable: true,
    threads,
    damaged: [],
    newer: [],
    ...patch
  }
}

/** Install the bridges the preview and the host call; returns the comment bridge's mocks. */
export function installApi(file: CommentFileView = fileView(), placements: ThreadPlacement[] = []): FileCommentsMock {
  const listeners = new Set<(payload: unknown) => void>()
  const settleListeners = new Set<(payload: unknown) => void>()
  const mock = {
    list: vi.fn(async () => ({ ok: true, file, placements })),
    openDraft: vi.fn(async () => ({ ok: true, draftToken: DRAFT_TOKEN })),
    save: vi.fn(async () => ({ ok: true, threadKey: 'new-thread' })),
    release: vi.fn(async () => ({ ok: true, released: true })),
    onChanged: vi.fn((callback: (payload: unknown) => void) => {
      listeners.add(callback)
      return () => listeners.delete(callback)
    }),
    onSaveSettled: vi.fn((callback: (payload: unknown) => void) => {
      settleListeners.add(callback)
      return () => settleListeners.delete(callback)
    }),
    onBulkSettled: vi.fn(() => () => {})
  }
  window.api = {
    file: {
      getProjectPath: vi.fn().mockResolvedValue('/project'),
      getStats: vi.fn().mockRejectedValue(new Error('ENOENT'))
    },
    fileComments: mock
  } as unknown as typeof window.api
  return {
    ...mock,
    emitChanged: () => listeners.forEach(listener => listener({ panelId: PANEL_ID, filePath: FILE_PATH, stamp: 1 })),
    emitSettled: payload => settleListeners.forEach(listener => listener({ panelId: PANEL_ID, ...payload }))
  }
}

/** Settings with both previews' comments on and the given identity. */
export function setSettings(identity: CommentIdentitySettings = { authorName: 'Ada', identityNoticeSeen: true }, markdownOn = true): void {
  useGlobalSettingsStore.setState({
    settings: globalSettings({
      comments: identity,
      editor: { ...globalSettings().editor, preserveLineBreaks: false },
      markdownPreview: { comments: { enabled: markdownOn } }
    }),
    isLoading: false,
    error: null,
    isInitialized: true,
    wasCorruptionRecovered: false,
    updateCommentIdentity: vi.fn(async (next: CommentIdentitySettings) => {
      useGlobalSettingsStore.setState(s => ({ settings: s.settings ? { ...s.settings, comments: next } : s.settings }))
      return true
    })
  })
}

/** Forget every store the host writes to. */
export function resetStores(): void {
  usePreviewCommentStore.getState().reset()
  commentDrafts.reset()
  useProjectStore.setState({ dirtyPanelIds: new Set<string>(), dockviewApi: null })
}

/** Props for {@link Harness}. */
export interface HarnessProps {
  readonly content: string
  readonly viewMode?: ViewMode
  readonly onViewMode?: (mode: ViewMode) => void
  /** The panel's re-read after a comment save (`MarkdownEditorPanel` passes its reload). */
  readonly onFileWritten?: () => void
  /** dockview draws this tab. */
  readonly isVisible?: boolean
  /** The panel's dockview api, for its group element. */
  readonly panelApi?: UseMarkdownCommentsOptions['panelApi']
  /** Mount the real Find bar, as the preview pane does (it opens from the search store). */
  readonly withFind?: boolean
  /** dockview's active panel is this one (the mode shortcuts' gate; leaving it ends Select mode, #507 D23). */
  readonly isActivePanel?: boolean
}

/** Enough provider for the Find bar to open and close: these tests never search. */
const NO_SEARCH = {
  id: 'harness',
  name: 'Harness',
  capabilities: { randomAccess: true, matchList: true, wholeWord: true },
  search: async () => [],
  clearHighlights: () => {},
  onCountChange: () => () => {}
} as unknown as SearchProvider

/** The panel, reduced: tools, band, and the pane with the preview and the overlay. */
export function Harness({ content, viewMode = 'preview', onViewMode = () => {}, onFileWritten, isVisible = true, panelApi, withFind = false, isActivePanel = true }: HarnessProps): React.JSX.Element {
  const [editorRef] = useState(() => ({ current: null }))
  const comments = useMarkdownComments({
    panelId: PANEL_ID,
    filePath: FILE_PATH,
    content,
    viewMode,
    setViewMode: onViewMode,
    editorRef,
    isActivePanel,
    isVisible,
    ...(panelApi === undefined ? {} : { panelApi }),
    ...(onFileWritten === undefined ? {} : { onFileWritten })
  })
  return (
    <ToastProvider>
      <DialogProvider>
      <div className="markdown-editor-panel" data-testid="harness-panel" {...comments.panelKeys}>
      <div className="markdown-toolbar" role="toolbar" aria-label="Markdown formatting" data-testid="harness-toolbar">
        {comments.modeTool}
        {comments.tools}
      </div>
      {comments.band}
      {viewMode !== 'editor' && (
        <div className="preview-pane" data-testid="harness-pane">
          {withFind && <SearchBar provider={NO_SEARCH} />}
          <MarkdownPreview content={content} filePath={FILE_PATH} />
          {viewMode === 'preview' && comments.overlay}
        </div>
      )}
      </div>
      {/* The prompt dialogs a Select-menu item opens (#509 F9). */}
      <DialogManager />
      </DialogProvider>
    </ToastProvider>
  )
}
