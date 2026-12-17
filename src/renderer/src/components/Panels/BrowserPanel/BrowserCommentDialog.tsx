// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Add comment in the built-in browser (#530 slice 13, plan T18): the shared
 * comment window (`CommentWindow`, slice 7) for the held capture's element,
 * with the context box's picture cropped from the capture's own image
 * (slice 6) and named and placed as main read the file.
 *
 * Main decided everything the window shows when the menu opened
 * (`summary.comment`, QG SEC-8): the file's project path, the element's tag
 * and line, the element's text for "Narrow to words". The save sends the text
 * and the chosen words only (`useBrowserPick.saveComment`); main finds the
 * file again from the tab. The browser keeps no comment list: the window
 * opens on a new comment and closes when it is written.
 */
import { useMemo } from 'react'
import type { BrowserCommentItem } from '../../../../../shared/ipc/browser-tab-comment-schema'
import type { HeldCapture } from '../../../stores/useBrowserPickStore'
import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import type { CommentListState } from '../../../stores/usePreviewCommentStore'
import { textClipboard } from '../../../services/textClipboard'
import { CommentWindow } from '../../Comments/CommentWindow'
import type { CommentWindowRequest } from '../../Comments/commentWindowTypes'
import { useSaveCommentIdentity } from '../../Comments/useIdentityGate'
import { contextPicture } from './contextPicture'
import type { BrowserPick } from './useBrowserPick'

/** The browser shows no comment list: the window is only ever about a new comment. */
const NO_LIST: CommentListState = Object.freeze({ status: 'idle', files: [] })
const NOT_VISIBLE: readonly string[] = Object.freeze([])

/** The comment window's "panel": the browser tab, so typed text carried by "Pick again" stays with it. */
export function browserCommentPanelId(tabId: string): string {
  return `browser-comment-${tabId}`
}

/**
 * The comment window's request for an enabled comment item.
 *
 * @param tabId - The browser tab
 * @param captureId - The held capture: the window's draft token, so a new capture is a new window
 * @param item - Main's comment item for the capture
 * @returns The `new` request
 */
export function browserCommentRequest(
  tabId: string,
  captureId: string,
  item: Extract<BrowserCommentItem, { state: 'enabled' }>
): Extract<CommentWindowRequest, { kind: 'new' }> {
  return {
    kind: 'new',
    panelId: browserCommentPanelId(tabId),
    draftToken: captureId,
    draftKey: item.draftKey,
    target: item.target,
    // The browser page is the file itself, never a frame of it (main reads only the top document).
    file: { fileKey: item.draftKey, displayPath: item.displayPath, filePath: item.filePath, frame: false },
    opener: 'page',
    ...(item.words === undefined ? {} : { words: item.words })
  }
}

/** Props for {@link BrowserCommentDialog}. */
export interface BrowserCommentDialogProps {
  readonly pick: BrowserPick
  readonly capture: HeldCapture
  readonly item: Extract<BrowserCommentItem, { state: 'enabled' }>
  /** How large the page is drawn, in percent (the context picture's scale). */
  readonly zoomPercent: number
}

/**
 * The comment window over the browser page.
 *
 * @param props - {@link BrowserCommentDialogProps}
 * @returns The window
 */
export function BrowserCommentDialog({ pick, capture, item, zoomPercent }: BrowserCommentDialogProps): JSX.Element | null {
  const identity = useGlobalSettingsStore(s => s.settings?.comments ?? null)
  const saveIdentity = useSaveCommentIdentity()
  const { still, captureId, summary } = capture
  const { box } = summary
  // Cropped once per capture: its image does not change while it is held.
  const picture = useMemo(() => {
    const ratio = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
    return contextPicture(still, box, (zoomPercent / 100) * ratio, ratio)
  }, [still, box, zoomPercent])
  const tabId = pick.tabId
  const request = useMemo(
    () => (tabId === null ? null : browserCommentRequest(tabId, captureId, item)),
    [tabId, captureId, item]
  )
  if (request === null) return null
  return (
    <CommentWindow
      key={captureId}
      request={request}
      list={NO_LIST}
      identity={identity}
      notVisible={NOT_VISIBLE}
      picture={picture}
      onClose={() => pick.close('cancel')}
      onSaveIdentity={saveIdentity}
      onSave={(save, sel) => pick.saveComment(save.op === 'add' ? save.text : '', sel)}
      onWritten={(_save, file) => pick.commentSaved(file)}
      onRefresh={() => undefined}
      onPickAgain={() => pick.close('cancel')}
      onOpenInSource={pick.openCommentSource}
      onCopyRaw={text => void textClipboard.writeText(text)}
    />
  )
}
