// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the comment window asks of a listed thread's target, by its opaque key
 * (`preview:commentCommand` `reveal`): show it on the page.
 *
 * The key is this view's (`resolve` refuses any other), so a renderer can name
 * only a thread main listed for it. The pin comes from main's own record of
 * the load; the page is not asked anything.
 */
import { ErrorCode } from '../../../../shared/errors'
import type { CommentAck } from '../../../../shared/ipc/preview-comment-schema'
import { samePathKey } from '../../comments/commentUnsavedSources'
import type { CommentBinding, CommentKeyStore } from '../../comments/commentKeyStore'
import type { CommentDraft } from './commentDraftBuilder'
import type { CommentFrameLike, CommentFrames, FrameRecord } from './commentFrames'

/** The actions' collaborators. */
export interface ThreadActionDeps {
  readonly binding: CommentBinding
  readonly keys: Pick<CommentKeyStore<CommentDraft>, 'resolve'>
  readonly frames: Pick<CommentFrames, 'liveFrames' | 'get'>
  /** Ask `frame` to scroll to its pin. */
  readonly showPin: (frame: CommentFrameLike, pinKey: string) => void
  readonly platform?: NodeJS.Platform
}

/** What the window asks of a thread's target. */
export interface ThreadActions {
  reveal(threadKey: string): CommentAck
}

/** Build one view's actions. */
export function createThreadActions(deps: ThreadActionDeps): ThreadActions {
  /** The frames showing `realPath`, each with its record. */
  function* framesOf(realPath: string): Generator<readonly [CommentFrameLike, FrameRecord]> {
    const wanted = samePathKey(realPath, deps.platform)
    for (const frame of deps.frames.liveFrames()) {
      const record = deps.frames.get(frame.frameTreeNodeId)
      if (record?.file !== undefined && samePathKey(record.file.realPath, deps.platform) === wanted) yield [frame, record]
    }
  }

  return {
    reveal(threadKey) {
      const thread = deps.keys.resolve(deps.binding, threadKey, 'thread')
      if (!thread.ok) return { ok: false, code: ErrorCode.COMMENT_KEY_INVALID }
      for (const [frame, record] of framesOf(thread.value.realPath)) {
        for (const [pinKey, pin] of record.pins) {
          if (!pin.threadIds.includes(thread.value.threadId)) continue
          deps.showPin(frame, pinKey)
          return { ok: true }
        }
      }
      // Resolved, orphaned or not on screen: there is no pin to scroll to.
      return { ok: false, code: ErrorCode.COMMENT_TARGET_MOVED }
    }
  }
}
