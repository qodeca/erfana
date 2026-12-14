// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A checked pick, turned into `preview:commentDraftOpened`
 * (docs/designs/comments/html-preview-comments.md §7.3 steps 3–5, §7.4, §7.7, §19
 * R3-5, R3-6; tests M-033, M-054, E-011).
 *
 * For an element: the draft is built from disk (`commentDraftBuilder.ts`)
 * while the top frame paints the selected outline twice over; then the fresh
 * still is captured and the renderer told – the menu's point, the file it
 * would be saved into, and a single-use draft token with its element key, or
 * no token and the refusal reason (the menu's items, disabled, each with its
 * reason line – spec 024 menu matrix M-05, M-06, M-08, C-19). For a pin: the threads
 * and blocks standing on it, as keys, and a draft token for the window's "New
 * comment" on the same element – the blocks and the draft from ONE read and
 * one worker job (M4). The draft itself – real path, offset, hash, anchor –
 * never leaves main.
 *
 * Whether an editor tab holds unsaved changes for the file is NOT sent: the
 * comment window's own guard (`useCommentDirtyGuard`) shows that banner and
 * follows the tab live, and main refuses the write anyway
 * (`COMMENT_UNSAVED_SOURCE`, §19 "Draft event fields").
 *
 * The file a pick is about is the frame's file WHEN THE PICK ARRIVED. A frame
 * that commits another document while the draft is built would otherwise get
 * a menu labelled with the new file over a draft that writes into the old
 * one; such a pick opens nothing. Nothing is minted or sent once the view is
 * gone or the frame's record left it (`isCurrent`). The Comment button outside
 * comment mode (D-10) opens nothing for words main could not find on disk: they
 * are the page's claim, and that route has no comment mode to vouch for the pick.
 */
import { ErrorCode } from '../../../../shared/errors'
import { CommentPickRuntimeSchema, type CommentAck, type CommentDraftOpened, type CommentPick, type CommentPickView } from '../../../../shared/ipc/preview-comment-schema'
import type { PreviewBounds } from '../../../../shared/ipc/preview-types'
import type { HtmlFileJobRunner } from './htmlCommentJobs'
import type { CommentBinding, CommentKeyStore } from '../../comments/commentKeyStore'
import type { CommentFrameLike, FrameRecord } from './commentFrames'
import { NOT_COMMENTABLE, buildDraft, buildPin, draftKeyOf, type BuiltDraft, type BuiltPin, type CommentDraft } from './commentDraftBuilder'
import { menuPoint } from './commentMenuPoint'
import { threadsOfWords, type PinGroup } from './commentPins'
import { captureFreshStill, waitForPaint, type FreshStillDeps, type PickFramePlace } from './commentStillCapture'
import type { FrameOffset } from './commentScripts'
import { samePathKey } from '../../comments/commentUnsavedSources'
import { parseMarkKey } from '../../../../shared/comments/overlayCore/selectionRules'
import type { ElementTokenEntry, ElementTokenTable } from './ElementTokenTable'
import type { FrameFile } from './frameFileMap'

/** A draft event of kind `menu` or `open`. */
type ElementDraftOpened = Extract<CommentDraftOpened, { kind: 'menu' | 'open' }>

/** Where the menu point and the still come from. */
export interface DraftOpenerGeometry {
  readonly viewRect: () => PreviewBounds | null
  readonly contentBounds: () => { readonly x: number; readonly y: number }
  readonly hostZoom: () => number
  readonly pageZoom: () => number
  readonly cursor: () => { readonly x: number; readonly y: number }
}

/** What the opener is built from. */
export interface DraftOpenerDeps {
  readonly panelId: string
  readonly binding: CommentBinding
  readonly realRoot: string
  readonly keys: CommentKeyStore<CommentDraft>
  readonly tokens: ElementTokenTable
  readonly mainFrame: () => CommentFrameLike | undefined
  readonly still: FreshStillDeps
  readonly geometry: DraftOpenerGeometry
  readonly accent: readonly [number, number, number]
  /** The page on screen (`page.currentPage()`): a save restores only onto it. */
  readonly currentPage: () => string
  readonly emit: (payload: CommentDraftOpened) => void
  /** Where the parse runs: the comment parse worker in the app. */
  readonly jobs: HtmlFileJobRunner
  /** False once the view is disposed or `record` is no longer its frame's: nothing is minted or sent then. */
  readonly isCurrent: (record: FrameRecord) => boolean
  readonly platform?: NodeJS.Platform
}

/** Opens drafts and pin threads for one view. */
export interface CommentDraftOpener {
  element(frame: CommentFrameLike, record: FrameRecord, entry: ElementTokenEntry | undefined, pick: CommentPick, wordsRequired?: boolean): Promise<void>
  icon(frame: CommentFrameLike, record: FrameRecord, pinKey: string, pick: CommentPick, word?: number): Promise<void>
  /** A new comment on the element a listed thread stands on (C-22): the window is up, so nothing is painted or captured. */
  onThread(frame: CommentFrameLike, record: FrameRecord, entry: ElementTokenEntry, runtime: PinGroup['runtime'], view: CommentPickView): Promise<CommentAck>
}

/** Where `frame` sits below the top frame (S8: `frames` order is `window[i]` order). */
export function placeOf(frame: CommentFrameLike, main: CommentFrameLike | undefined): PickFramePlace {
  if (frame.parent === null || main === undefined) return { childIndex: -1, nested: false }
  let ancestor = frame
  while (ancestor.parent !== null && ancestor.parent.parent !== null) ancestor = ancestor.parent
  const childIndex = main.frames.findIndex(child => child.frameTreeNodeId === ancestor.frameTreeNodeId)
  return { childIndex, nested: frame.parent.parent !== null }
}

/**
 * The pick a pin's "New comment" is built from: the icon pick's view, and the
 * element the pin stands on as the file names it – never a runtime element
 * the page describes. `undefined` when that element is not one a pick could
 * name (a stored runtime tag or path the pick schema refuses).
 */
export function pinPickOf(pin: Pick<PinGroup, 'runtime'>, pick: CommentPick): CommentPick | undefined {
  const base: CommentPick = { kind: pick.kind, via: pick.via, view: pick.view }
  if (pin.runtime === undefined) return base
  const runtime = CommentPickRuntimeSchema.safeParse({ path: pin.runtime.path, tag: pin.runtime.tag })
  return runtime.success ? { ...base, runtime: runtime.data } : undefined
}

/**
 * The pin whose open threads stand on the element a comment-mode click picked
 * (C-22): such a click opens those threads rather than a blank new comment.
 * Only a plain click on the element itself – not a menu, not words, not a
 * script-built element below it.
 */
export function openThreadsOn(record: Pick<FrameRecord, 'pins'>, pick: CommentPick): string | undefined {
  if (pick.kind !== 'open' || pick.sel !== undefined || pick.runtime !== undefined || pick.token === undefined) return undefined
  for (const [key, pin] of record.pins) {
    if (pin.token === pick.token && pin.runtime === undefined && pin.threadIds.length > 0) return key
  }
  return undefined
}

/**
 * The threads on the commented words a Select-mode click landed on (#509
 * M33): a `menu` pick that names a mark of one of this frame's pins – the pin
 * and the place of its words there (I-13). The menu then offers "Open thread"
 * first. Anything else – no key, a key that is not a mark, a pin main did not
 * send this frame, words it does not hold – names none: the menu still opens,
 * without the item.
 */
export function markThreadsOf(record: Pick<FrameRecord, 'pins'>, pick: CommentPick): string[] {
  if (pick.kind !== 'menu' || pick.key === undefined) return []
  const mark = parseMarkKey(pick.key)
  const pin = mark === null ? undefined : record.pins.get(mark.pin)
  if (mark === null || pin === undefined || pin.words?.[mark.word] === undefined) return []
  return threadsOfWords(pin, mark.word)
}

/** Build one view's opener. */
export function createCommentDraftOpener(deps: DraftOpenerDeps): CommentDraftOpener {
  const { geometry } = deps

  function pointOf(pick: CommentPick, offset: FrameOffset | null): { x: number; y: number } | null {
    return menuPoint({
      pick,
      frameOffset: offset,
      viewRect: geometry.viewRect(),
      contentBounds: geometry.contentBounds(),
      hostZoom: geometry.hostZoom(),
      pageZoom: geometry.pageZoom(),
      cursor: geometry.cursor
    })
  }

  function display(file: FrameFile, frame: CommentFrameLike) {
    return {
      displayPath: file.displayPath,
      filePath: file.projectPath,
      frame: frame.parent !== null,
      fileKey: deps.keys.keyFor(deps.binding, { kind: 'file', realPath: file.realPath })
    }
  }

  /** Paint, then capture the still the popup sits over; resolves the frame's offset. */
  async function paintAndCapture(place: PickFramePlace, pick: CommentPick): Promise<FrameOffset | null> {
    const offset = await waitForPaint(deps.still.contents, place)
    const ring =
      pick.box === undefined || offset === null
        ? undefined
        : { box: pick.box, offset, pageZoom: geometry.pageZoom(), accent: deps.accent }
    await captureFreshStill(deps.still, { place, ...(ring === undefined ? {} : { ring }) })
    return offset
  }

  async function element(
    frame: CommentFrameLike,
    record: FrameRecord,
    entry: ElementTokenEntry | undefined,
    pick: CommentPick,
    wordsRequired = false
  ): Promise<void> {
    const commented = openThreadsOn(record, pick)
    if (commented !== undefined) return icon(frame, record, commented, pick)
    const file = record.file!
    const place = placeOf(frame, deps.mainFrame())
    const painted = paintAndCapture(place, pick)
    const built =
      entry === undefined
        ? NOT_COMMENTABLE
        : await buildDraft({
            realRoot: deps.realRoot,
            file,
            entry,
            pick,
            frame: frame.parent !== null,
            pageRealPath: deps.currentPage(),
            jobs: deps.jobs,
            platform: deps.platform
          })
    const offset = await painted
    const point = pointOf(pick, offset)
    if (!stillCurrent(record, file) || point === null) return
    if (wordsRequired && built.ok && built.wordsMissing === true) return
    deps.emit({
      panelId: deps.panelId,
      // A right-click outside comment mode (OD-01) opens the same menu.
      kind: pick.kind === 'open' ? 'open' : 'menu',
      point,
      ...display(file, frame),
      ...minted(built),
      // C-19: a menu with no draft names why, so its items stay, disabled, with their reason line.
      ...(built.ok ? {} : { reason: built.reason }),
      ...wordsOf(built, pick),
      ...promptFactsOf(pick),
      ...openThreadsOf(record, file, pick)
    })
  }

  /** M33: a Select-mode click on commented words names their threads, by key, for "Open thread". */
  function openThreadsOf(record: FrameRecord, file: FrameFile, pick: CommentPick): Pick<ElementDraftOpened, 'openThreadKeys'> {
    const threadIds = markThreadsOf(record, pick)
    if (threadIds.length === 0) return {}
    return { openThreadKeys: threadIds.map(threadId => deps.keys.keyFor(deps.binding, { kind: 'thread', realPath: file.realPath, threadId })) }
  }

  /**
   * A menu pick's prompt facts, passed through unchanged for the HTML preview's
   * prompts (#509, M4). Page text: never logged, never worded into the menu's
   * header or an announcement.
   */
  function promptFactsOf(pick: CommentPick): Pick<ElementDraftOpened, 'promptFacts'> {
    return pick.kind === 'menu' && pick.promptFacts !== undefined ? { promptFacts: pick.promptFacts } : {}
  }

  /** A built draft's token, element key and target for the event; nothing for none. */
  function minted(built: BuiltDraft): Pick<CommentDraftOpened, 'draftToken' | 'draftKey' | 'target'> {
    if (!built.ok) return {}
    return { draftToken: deps.keys.mintDraft(deps.binding, built.draft), draftKey: draftKeyOf(built.draft), target: built.target }
  }

  /** A built draft's words for a menu or the window (024-FR-004); whether the pick was made on a selection. */
  function wordsOf(built: BuiltDraft, pick: CommentPick): Pick<ElementDraftOpened, 'selection' | 'words' | 'wordsMissing'> {
    const selection = pick.sel === undefined ? {} : { selection: true as const }
    if (!built.ok) return selection
    return {
      ...selection,
      ...(built.words === undefined ? {} : { words: built.words }),
      ...(built.wordsMissing === undefined ? {} : { wordsMissing: built.wordsMissing })
    }
  }

  /**
   * The view is still there and the frame still shows `file`. A frame that
   * committed another document meanwhile gets no menu for the old one.
   */
  function stillCurrent(record: FrameRecord, file: FrameFile): boolean {
    const now = record.file?.realPath
    return deps.isCurrent(record) && now !== undefined && samePathKey(now, deps.platform) === samePathKey(file.realPath, deps.platform)
  }

  /**
   * The pin's damaged and newer blocks, a stack's other pins' blocks (C-17),
   * and a draft on its element for the window's "New comment" – built from
   * disk as a menu's is, on the JS-built element when the pin stands on one –
   * all from ONE read and ONE worker job (M4), however many pins the stack holds.
   * With the pin's own token gone, a stacked pin's element leads the job (blocks only, no draft).
   */
  function pinOf(frame: CommentFrameLike, file: FrameFile, entry: ElementTokenEntry | undefined, pin: PinGroup, pick: CommentPick, stacked: readonly ElementTokenEntry[]): Promise<BuiltPin> {
    const lead = entry ?? stacked[0]
    if (lead === undefined) return Promise.resolve({ draft: NOT_COMMENTABLE, blocks: [] })
    const onPin = entry === undefined ? undefined : pinPickOf(pin, pick)
    return buildPin({
      realRoot: deps.realRoot,
      file,
      entry: lead,
      ...(onPin === undefined ? {} : { pick: onPin }),
      blocks: entry === undefined || pin.attention > 0,
      stacked: entry === undefined ? stacked.slice(1) : stacked,
      frame: frame.parent !== null,
      pageRealPath: deps.currentPage(),
      jobs: deps.jobs,
      platform: deps.platform
    })
  }

  /** The token entries of a stack's other pins that count blocks (C-17); a pin on a load main no longer knows has none. */
  function stackedEntries(record: FrameRecord, pins: readonly PinGroup[]): ElementTokenEntry[] {
    if (record.loadId === undefined) return []
    const loadId = record.loadId
    return pins.flatMap(pin => (pin.attention === 0 ? [] : (deps.tokens.lookup(loadId, pin.token) ?? [])))
  }

  /**
   * A pin's threads and blocks, and a draft on its element for "New comment".
   * A stack pin's click (C-17) names the other pins merged into it: their
   * threads and blocks follow the first pin's, in document order. A mark's
   * click (I-13) names the place of its words in the pin: only the thread on
   * them opens, as an underline's does in the Markdown Preview.
   */
  async function icon(frame: CommentFrameLike, record: FrameRecord, pinKey: string, pick: CommentPick, word?: number): Promise<void> {
    const pin = record.pins.get(pinKey)
    const file = record.file
    if (pin === undefined || file === undefined) return
    const { realPath } = file
    const stacked = (pick.stack ?? []).flatMap(key => record.pins.get(key) ?? [])
    const entry = record.loadId === undefined ? undefined : deps.tokens.lookup(record.loadId, pin.token)
    const painted = paintAndCapture(placeOf(frame, deps.mainFrame()), pick)
    const built = await pinOf(frame, file, entry, pin, pick, stackedEntries(record, stacked))
    const marked = word === undefined ? [] : threadsOfWords(pin, word)
    const threadIds = marked.length > 0 ? marked : [pin, ...stacked].flatMap(p => p.threadIds)
    const blocks = marked.length > 0 ? [] : built.blocks
    const offset = await painted
    const point = pointOf(pick, offset)
    if (!stillCurrent(record, file) || point === null) return
    deps.emit({
      panelId: deps.panelId,
      kind: 'icon',
      point,
      ...display(file, frame),
      threadKeys: threadIds.map(threadId => deps.keys.keyFor(deps.binding, { kind: 'thread', realPath, threadId })),
      blockKeys: blocks.map(({ rawHash, start }) => deps.keys.keyFor(deps.binding, { kind: 'block', realPath, rawHash, start })),
      ...minted(built.draft)
    })
  }

  async function onThread(frame: CommentFrameLike, record: FrameRecord, entry: ElementTokenEntry, runtime: PinGroup['runtime'], view: CommentPickView): Promise<CommentAck> {
    const file = record.file
    // Where the drawer's and a step's window stands: a third of the way down the page's middle.
    const point = { x: Math.round(view.w / 2), y: Math.round(view.h / 3) }
    const onPin = pinPickOf({ runtime }, { kind: 'menu', via: 'keyboard', view })
    if (file === undefined || onPin === undefined) return { ok: false, code: ErrorCode.COMMENT_TARGET_MOVED }
    const pick = { ...onPin, point }
    const built = await buildDraft({ realRoot: deps.realRoot, file, entry, pick, frame: frame.parent !== null, pageRealPath: deps.currentPage(), jobs: deps.jobs, platform: deps.platform })
    if (!built.ok) return { ok: false, code: built.code ?? ErrorCode.COMMENT_TARGET_MOVED }
    if (!stillCurrent(record, file)) return { ok: false, code: ErrorCode.COMMENT_TARGET_MOVED }
    // Not the page's pick: a view hidden behind the window has an empty rectangle, and this one still opens.
    deps.emit({ panelId: deps.panelId, kind: 'open', point: pointOf(pick, null) ?? point, ...display(file, frame), ...minted(built), ...wordsOf(built, pick) })
    return { ok: true }
  }

  return { element, icon, onThread }
}
