// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Add comment in the built-in browser, main side (#530 slice 13, plan T18;
 * QG A7, SEC-7, SEC-8; owner decisions 2026-12-13 and 2026-12-14).
 *
 * - {@link BrowserComments.target} – once per confirm, while the capture is
 *   taken and before any freeze: is the page a project HTML file
 *   (`browserCommentFile.ts`)? No → no comment item. Yes → can the picked
 *   element be tied to the file as saved? Its anchor steps (read in the page by
 *   `PICK_ANCHOR_FACTS`, main frame only, no shadow root) are walked down a
 *   fresh parse of the file in the comment parse worker (`pathDraft`); found –
 *   a draft, Add comment enabled; anything else (a script made, moved or
 *   renamed it; comments off in Settings; the parse failed or ran past
 *   {@link TARGET_PARSE_DEADLINE_MS}) – greyed out. The result is held with
 *   the capture, frozen at menu open (SEC-8).
 * - {@link BrowserComments.add} – `browser-tab:addComment`. The request names
 *   only the tab and the capture. The file comes from the capture's own record
 *   and is re-derived from the tab's document address NOW: another
 *   document, any navigation under the dialog, or an in-page navigation
 *   (`pushState`) that moved the shown address since the menu opened refuses
 *   (fragments aside); the path is confined again and must be the same real
 *   path. Then the one comment writer (`CommentWriter`) writes it – the HTML
 *   Preview's add, the same anchor, the same dirty-source guard (any window's
 *   unsaved editor refuses), the same identity rule. One write per capture: a
 *   second save while one runs, or after one landed, is refused.
 *
 * Both key on the main frame's document address – its last cross-document
 * navigation (`page/tabDocumentAddress.ts`) – never on `getURL()`, which a
 * page moves with `pushState` (#530 QG-7 S4).
 *
 * Logs carry no path, no text and no page words.
 */
import { createHash } from 'node:crypto'
import { relative, sep } from 'node:path'
import type { AnchorStep } from '../../../../shared/comments/overlayCore/htmlAnchor'
import { SEL_EXACT_MAX_CHARS } from '../../../../shared/comments/anchorSel'
import type { CommentAnchor, CommentView } from '../../../../shared/comments/format'
import { ErrorCode } from '../../../../shared/errors'
import type { BrowserCommentItem } from '../../../../shared/ipc/browser-tab-comment-schema'
import type { CommentPickSel } from '../../../../shared/ipc/preview-comment-page-schema'
import type { CommentSaveResult } from '../../../../shared/ipc/comment-common-schema'
import { withTimeout } from '../../../utils/withTimeout'
import { logger } from '../../LoggingService'
import { readConfinedCommentBytes } from '../../comments/commentFileAccess'
import { refusalCode } from '../../comments/commentRefusals'
import { boundedWrite, SAVE_TIMEOUT_MS } from '../../comments/commentSaveFlow'
import { samePathKey, type CommentUnsavedSources } from '../../comments/commentUnsavedSources'
import { CommentWriter, type CommentIdentity, type CommentWriterDeps } from '../../comments/CommentWriter'
import type { HtmlFileJobRunner } from '../../preview/comments/htmlCommentJobs'
import { verifiedSel } from '../../preview/comments/commentWordsCore'
import { projectHtmlFileOf, withoutFragment, type DisplayAddress } from './browserCommentFile'

/** Longest the menu waits for the file's parse before Add comment greys out. */
export const TARGET_PARSE_DEADLINE_MS = 2_000

/** What a comment write needs from the app: the unsaved editors, the reviewer, the Settings switch. */
export interface BrowserCommentAccess {
  /** Every window's unsaved editor files (the HTML Preview's own record). */
  readonly unsaved: Pick<CommentUnsavedSources, 'hasAny'>
  /** The reviewer from the app settings – never from the renderer. */
  readonly identity: () => CommentIdentity | undefined
  /** HTML comments are on in Settings. */
  readonly isEnabled: () => boolean
}

/** What main keeps of an enabled target for the save; never sent anywhere. */
export interface BrowserCommentDraft {
  readonly realRoot: string
  readonly realPath: string
  readonly offset: number
  readonly fileHash: string
  readonly anchor: CommentAnchor
  /** The element's text the window chose its words from. */
  readonly wordsText?: string
}

/** The capture's comment target, held with it from menu open (SEC-8). */
export type BrowserCommentTarget =
  | { readonly state: 'unavailable'; readonly url: string }
  | {
      readonly state: 'enabled'
      /** The document address the capture was taken at. */
      readonly url: string
      /** The address the tab showed at the capture (`getURL()`, in-page navigations included). */
      readonly shownUrl: string
      readonly draft: BrowserCommentDraft
      readonly item: Extract<BrowserCommentItem, { state: 'enabled' }>
      readonly view: CommentView
    }

/** What a target is worked out from, all read by main at the confirm. */
export interface BrowserCommentTargetInput {
  /** The main frame's document address: its last cross-document navigation, never a `pushState` one. */
  readonly url: string
  /** The address the tab shows (`getURL()`); an in-page navigation away from it before the save refuses. */
  readonly shownUrl: string
  readonly projectRoot: string | null
  /** The element's anchor steps; null when they could not be read, or it is not in the top document. */
  readonly steps: readonly AnchorStep[] | null
  /** The selected words the pick was for, page-written. */
  readonly selectedText?: string
  /** The capture's viewport (CSS px) and the page's pixel ratio, for the stored view. */
  readonly viewport: { readonly width: number; readonly height: number }
  readonly devicePixelRatio: number | null
}

/** The held capture's part a save reads. */
export interface BrowserCommentHold {
  readonly comment: BrowserCommentTarget | null
  /** Set when the page navigated under the dialog (plan D32). */
  readonly afterNavigation: string | null
}

/** The tab's addresses at the save, read by main. */
export interface BrowserCommentAddresses {
  /** The main frame's document address now; null before the first navigation committed. */
  readonly documentUrl: string | null
  /** What the tab shows now (`getURL()`). */
  readonly shownUrl: string
}

/** A save request, as the handler checked it. */
export interface BrowserCommentSave {
  readonly text: string
  readonly sel?: CommentPickSel
}

export interface BrowserCommentsDeps {
  /** `LocalFileServers.displayAddress`. */
  readonly displayAddress: DisplayAddress
  /** Where the parse runs: the comment parse worker in the app. */
  readonly jobs: HtmlFileJobRunner
  /** Null where the app has no HTML comments: every project page's item is greyed out, every save refused. */
  readonly access: BrowserCommentAccess | null
  readonly platform?: NodeJS.Platform
  /** A test seam: the writer; one `CommentWriter` by default. */
  readonly writer?: Pick<CommentWriter, 'add'>
  readonly parseDeadlineMs?: number
  readonly saveTimeoutMs?: number
}

const refused = (code: ErrorCode): Extract<CommentSaveResult, { ok: false }> => ({ ok: false, code })

/** The selection as `anchor.sel` words to look for: one line, cut to the cap, no context. */
export function selOfSelection(text: string | undefined): CommentPickSel | undefined {
  if (text === undefined) return undefined
  const exact = [...text.replace(/\s+/g, ' ').trim()].slice(0, SEL_EXACT_MAX_CHARS).join('')
  return exact === '' ? undefined : { exact, prefix: '', suffix: '' }
}

/** An opaque key for the element's typed text: the file and the element's place, digested. */
function draftKeyOf(realPath: string, anchor: CommentAnchor, offset: number): string {
  const place = anchor.path === '' ? `offset:${offset}` : `path:${anchor.path}`
  return createHash('sha256').update(JSON.stringify(['browser', realPath, place])).digest('hex').slice(0, 32)
}

/** The stored view: the capture's viewport at the page's ratio; the browser's scroll is not read. */
function viewOf(input: BrowserCommentTargetInput): CommentView {
  const whole = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0)
  const dpr = input.devicePixelRatio !== null && input.devicePixelRatio > 0 && input.devicePixelRatio <= 16 ? input.devicePixelRatio : 1
  return { w: whole(input.viewport.width), h: whole(input.viewport.height), dpr, x: 0, y: 0 }
}

/**
 * SEC-7, QG-7 S4: the document now must be the one the menu opened on, and
 * the shown address must not have moved in page since (fragments aside).
 */
function moved(target: { readonly url: string; readonly shownUrl: string }, now: BrowserCommentAddresses): boolean {
  if (now.documentUrl === null || withoutFragment(now.documentUrl) !== withoutFragment(target.url)) return true
  return withoutFragment(now.shownUrl) !== withoutFragment(target.shownUrl)
}

export class BrowserComments {
  private readonly writer: Pick<CommentWriter, 'add'>
  /** Targets with a write in flight or landed: one comment per capture. */
  private readonly spent = new WeakSet<BrowserCommentTarget>()

  constructor(private readonly deps: BrowserCommentsDeps) {
    const access = deps.access
    const writerDeps: CommentWriterDeps = {
      identity: () => access?.identity(),
      // The HTML Preview's guard: any window's editor holding unsaved edits for the file refuses (decision 13).
      hasUnsavedSource: realPath => (access === null ? true : access.unsaved.hasAny(realPath)),
      jobs: deps.jobs,
      ...(deps.platform === undefined ? {} : { platform: deps.platform })
    }
    this.writer = deps.writer ?? new CommentWriter(writerDeps)
  }

  /**
   * The comment target of a confirm, or null when the page is not a project
   * HTML file (no comment item). Never rejects.
   */
  async target(input: BrowserCommentTargetInput): Promise<BrowserCommentTarget | null> {
    const realPath = await projectHtmlFileOf(input.url, input.projectRoot, this.deps.displayAddress, this.platform)
    if (realPath === null || input.projectRoot === null) return null
    const unavailable: BrowserCommentTarget = { state: 'unavailable', url: input.url }
    if (input.steps === null || this.deps.access?.isEnabled() !== true) return unavailable
    try {
      return (await withTimeout(this.draft(input, input.projectRoot, realPath, input.steps), this.deps.parseDeadlineMs ?? TARGET_PARSE_DEADLINE_MS, 'Browser comment target')) ?? unavailable
    } catch {
      logger.info('Browser comments: the page could not be tied to its file in time')
      return unavailable
    }
  }

  private async draft(input: BrowserCommentTargetInput, realRoot: string, realPath: string, steps: readonly AnchorStep[]): Promise<BrowserCommentTarget | null> {
    const read = await readConfinedCommentBytes(realPath)
    if (!read.ok) return null
    const sel = selOfSelection(input.selectedText)
    const answer = await this.deps.jobs.runJob(read.bytes, { kind: 'pathDraft', steps, pick: sel === undefined ? {} : { sel } })
    if (answer.kind !== 'pathDraft' || answer.draft === null || !answer.draft.ok) return null
    const built = answer.draft
    const draft: BrowserCommentDraft = {
      realRoot,
      realPath,
      offset: built.offset,
      fileHash: built.fileHash,
      anchor: built.anchor,
      ...(built.words === undefined ? {} : { wordsText: built.words.text })
    }
    return {
      state: 'enabled',
      url: input.url,
      shownUrl: input.shownUrl,
      draft,
      view: viewOf(input),
      item: {
        state: 'enabled',
        draftKey: draftKeyOf(realPath, built.anchor, built.offset),
        displayPath: relative(realRoot, realPath).split(sep).join('/'),
        filePath: realPath,
        target: built.target,
        ...(built.words === undefined ? {} : { words: built.words })
      }
    }
  }

  /**
   * `browser-tab:addComment` on the held capture `hold`, whose tab is at
   * `addresses` now in the project at `projectRoot`. Never rejects.
   */
  async add(hold: BrowserCommentHold, addresses: BrowserCommentAddresses, projectRoot: string | null, save: BrowserCommentSave): Promise<CommentSaveResult> {
    const target = hold.comment
    if (target === null || target.state !== 'enabled' || this.spent.has(target)) return refused(ErrorCode.COMMENT_KEY_INVALID)
    // Spent before the first await: a second add on the same capture while this one resolves the page's file
    // must not write the comment twice (QG-8 #2). Every refusal before the write gives the capture back.
    this.spent.add(target)
    const refusal = (code: Parameters<typeof refused>[0]): CommentSaveResult => {
      this.spent.delete(target)
      return refused(code)
    }
    if (this.deps.access?.isEnabled() !== true) return refusal(refusalCode('comments-off'))
    if (hold.afterNavigation !== null || moved(target, addresses)) return refusal(refusalCode('target-moved'))
    const { draft } = target
    const now = await projectHtmlFileOf(withoutFragment(target.url), projectRoot, this.deps.displayAddress, this.platform)
    if (now === null || projectRoot === null || samePathKey(now, this.platform) !== samePathKey(draft.realPath, this.platform)) {
      return refusal(refusalCode('target-moved'))
    }
    const sel = verifiedSel(draft.wordsText, save.sel)
    const write = this.writer.add({
      file: { realRoot: projectRoot, filePath: now, expectedRealPath: draft.realPath },
      draft: { offset: draft.offset, fileHash: draft.fileHash, anchor: sel === undefined ? draft.anchor : { ...draft.anchor, sel } },
      view: target.view,
      text: save.text
    })
    // A refused or failed write may be tried again; a landed or still-running one may not.
    void write.then(
      result => (result.ok ? undefined : this.spent.delete(target)),
      () => this.spent.delete(target)
    )
    const result = await boundedWrite(write, this.deps.saveTimeoutMs ?? SAVE_TIMEOUT_MS, () => undefined)
    if (result === 'pending') return refused(ErrorCode.COMMENT_SAVE_PENDING)
    if (result === 'failed') return refused(ErrorCode.COMMENT_WRITE_FAILED)
    if (!result.ok) return refused(result.code)
    return result.wordsDropped === true ? { ok: true, threadKey: null, wordsDropped: true } : { ok: true, threadKey: null }
  }

  private get platform(): NodeJS.Platform {
    return this.deps.platform ?? process.platform
  }
}
