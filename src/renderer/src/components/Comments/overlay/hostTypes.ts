// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The types of the renderer's comment overlay host (`useCommentOverlayHost.ts`,
 * which re-exports them): its source, its options and what it hands the
 * preview. Kept apart from the hook only because of the 500-line ratchet.
 *
 * @module components/Comments/overlay/hostTypes
 */
import type {
  FileCommentListResult,
  FileCommentOpenDraftResult,
  FileCommentSaveRequest,
  FileCommentSaveResult,
  PickedTargetRequest,
  ThreadPlacement
} from '../../../../../shared/ipc/file-comment-schema'
import type { CommentFileView } from '../../../../../shared/ipc/comment-common-schema'
import type { SelectModePlace } from '../../../../../shared/selectMode/selectModeCopy'
import type { BubbleBox } from '../../../../../shared/comments/overlayCore/actionBubble'
import type { ContextMenuItem } from '../../ContextMenu/ContextMenu'
import type { CommentDrawerProps } from '../CommentDrawer'
import type { ModeEscapeKey } from '../commentModeEscape'
import type { HostStepKey } from './useHostStepKeys'
import type { CommentToolbarToolsProps } from '../CommentToolbarTools'
import type { CommentWindowProps } from '../CommentWindow'
import type { PreviewCommentAdapter } from './previewAdapter'

/** One file's comments as the host reads and writes them (`fileCommentGateway`, bound to a panel and a file). */
export interface RendererCommentSource {
  readonly list: (bufferText?: string) => Promise<FileCommentListResult>
  /**
   * A new draft. With `target` – the pick a window opens on – main also says
   * whether that pick sits in a generated region (W-08), from its own parse;
   * a keep-alive renewal sends none.
   */
  readonly openDraft: (target?: PickedTargetRequest) => Promise<FileCommentOpenDraftResult>
  readonly save: (request: FileCommentSaveRequest) => Promise<FileCommentSaveResult>
  /** Called when main says the file changed on disk; returns the unsubscribe. */
  readonly onChanged: (callback: () => void) => () => void
  /** A write answered "still saving" landed (W-10): as after a save answered in time, the preview needs the new text. */
  readonly written?: () => void
}

/** Options for `useCommentOverlayHost`. */
export interface CommentOverlayHostOptions {
  readonly panelId: string
  readonly filePath: string
  /** Comments are on for this preview (Settings, bridge, file kind). Off: nothing at all. */
  readonly enabled: boolean
  /** The preview is shown where comments live (Markdown: preview-only view, tab visible). */
  readonly shown: boolean
  /** The panel is in the view comments live in, tab shown or not. Leaving it leaves comment mode (024-FR-005); hiding the tab does not. */
  readonly previewView: boolean
  /** This panel is the active one: the mode shortcut is its own (src/renderer/CLAUDE.md). */
  readonly activePanel: boolean
  readonly adapter: PreviewCommentAdapter
  readonly source: RendererCommentSource
  /** The scrolling element of the preview: pointer, keys and scroll are read there. */
  readonly scroller: HTMLElement | null
  /** The pane the overlay covers: its box is the overlay's and the window's area. */
  readonly area: HTMLElement | null
  /** The tab's own panel: focus outside it is "out" (#530 "The violet label"); none, focus is never out. */
  readonly home?: () => HTMLElement | null
  /** The scroller's accessible name while live (C-08.1). */
  readonly scrollerLabel: string
  /** Why comments are paused (unsaved editor edits, F-02/F-03), or `null`. */
  readonly paused: string | null
  /** The editor's text while it differs from the file: listed for display only (C-09). */
  readonly bufferText?: string
  readonly onOpenInSource: (line: number) => void
}

/** The open menu: where, about what, and its comment items. */
export interface HostMenu {
  readonly x: number
  readonly y: number
  readonly label: string
  readonly items: ContextMenuItem[]
  readonly mode: boolean
  /**
   * `null` for a click in Select mode off every target (`targetlessMenu`), and
   * for the basic menu outside it (`mode: false`; Copy, Select all – #530 A6).
   */
  readonly target: HTMLElement | null
  /** The selected text, when the menu is about a selection (the prompt items read it). */
  readonly selectedText?: string
}

/** Everything the preview draws for comments. */
export interface CommentOverlayHost {
  readonly enabled: boolean
  readonly shown: boolean
  readonly mode: boolean
  /** A key on the panel root, or on its dockview group: Esc leaves comment mode from there (`commentModeEscape.ts`). */
  readonly onPanelKey: (event: ModeEscapeKey & HostStepKey) => void
  /** The same on its way down through the panel root, for the Find bar, which stops its keys. */
  readonly onPanelKeyCapture: (event: React.KeyboardEvent) => void
  readonly showIcons: boolean
  readonly toolbar: CommentToolbarToolsProps
  readonly drawer: CommentDrawerProps | null
  readonly menu: HostMenu | null
  readonly closeMenu: () => void
  readonly window: CommentWindowProps | null
  /**
   * The tab's one polite region's text (#530 "Announcements"): the mode, the picker, step keys, sends, notes
   * and errors – one region per tab, always mounted by the panel.
   */
  readonly polite: string
  /** Says a sentence in the tab's polite region (`comment-announce`): a prompt's "Sent {action} to {terminal}" (D33). */
  readonly say: (text: string) => void
  /** Where focus is while Select mode is on: the mode tab's words follow it (D20). */
  readonly place: SelectModePlace
  /** The target under the pointer or picked by key in comment mode. */
  readonly outlined: HTMLElement | null
  /** The element Select mode has selected: its outline and the "…" bubble stay (owner decisions 2026-12-16). */
  readonly selected: HTMLElement | null
  /** The "…" bubble's viewport box, or `null` with nothing selected in view. */
  readonly bubble: (avoid?: readonly BubbleBox[]) => BubbleBox | null
  /** The comment icons the layer drew, told after its commit: a menu opened by key goes under the bubble as drawn. */
  readonly avoidIcons: (avoid: readonly BubbleBox[]) => void
  /** The bubble's click: the Select menu, anchored to the bubble. */
  readonly onBubble: () => void
  readonly placements: readonly ThreadPlacement[]
  readonly file: CommentFileView | null
  /** Open the thread window on these threads, and the damaged blocks of a warning icon (an icon, S-07). */
  readonly openThreads: (
    threadKeys: readonly string[],
    anchor: HTMLElement | null,
    opener?: 'page' | 'drawer',
    blockKeys?: readonly string[]
  ) => void
  /** The same for a step key: the window shows the thread, and has left any target it was opened on (C-13). */
  readonly openStepped: (threadKeys: readonly string[], anchor: HTMLElement | null) => void
  readonly scrollTick: number
  /** The key the layer registers its marks under; clicks are hit-tested against it (C-17). */
  readonly markOwner: string
  /** The threads of the open window: their words wear the active mark (R-01). */
  readonly activeThreads: readonly string[]
  /** The target wearing "Show in preview"'s flash (K-22). */
  readonly flash: HTMLElement | null
  /** The element the open window belongs to (I-9). */
  readonly windowTarget: HTMLElement | null
}
