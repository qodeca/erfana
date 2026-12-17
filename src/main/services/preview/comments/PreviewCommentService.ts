// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * HTML Preview comments for one live preview view – the façade
 * (docs/designs/comments/html-preview-comments.md §4.1, §4.2 "PreviewCommentService", §7, §8).
 *
 * Built by `previewLiveComments.ts` beside the view's other collaborators, and disposed with them. It owns
 * the view's Select mode (comment mode before #507), its "show comment icons" toggle (per tab, not persisted)
 * and the print hide, and wires:
 * - the page's three signals and the frame events (`commentServiceEvents.ts`), checked in
 *   `commentPickHandler.ts`, kept in `commentFrames.ts`;
 * - the states sent back to every frame (`commentFrameBroadcaster.ts`);
 * - drafts, keys and the one write path (`commentDraftOpener.ts`, `commentSaveFlow.ts`,
 *   `CommentWriter.ts`), and the reload and restore after a write (`commentReloadCoordinator.ts`);
 * - what the renderer is told (`commentPanelStatus.ts`), only ever the window that owns the view.
 *
 * The mode on over a page served without tokens – one loaded before the feature was turned on (every page
 * is instrumented while it is on, OD-01) – reloads the view once, keeping the reader's place, so its
 * elements can be picked.
 *
 * Nothing the page sends writes. Main's messages to the page carry no path, no comment text and no author;
 * the HTML main serves is the file itself, so the page's own scripts can read the comment blocks stored in it.
 */
import { webFrameMain } from 'electron'
import type { CommentBulkRequest, CommentBulkResult } from '../../../../shared/ipc/comment-common-schema'
import type { CommentAck, CommentAnchors, CommentListResult, CommentModeChanged, CommentSaveRequest, CommentSaveResult, CommentSetModeResult } from '../../../../shared/ipc/preview-comment-schema'
import { logger } from '../../LoggingService'
import type { PreviewCommentServing } from './commentInstrumentation'
import type { HtmlFileJobRunner } from './htmlCommentJobs'
import { sharedHtmlCommentParseClient } from './htmlCommentParseClient'
import type { LateBulkSettle } from '../../comments/commentBulkFlow'
import { CommentWriter, type CommentWriterDeps } from '../../comments/CommentWriter'
import { commentE2ePanelState, registerCommentE2eSource } from './commentE2eHook'
import { ContextKeyGate } from './commentContextGate'
import { CommentFrames, type CommentFrameLike, type FrameRecord } from './commentFrames'
import { createCommentFrameBroadcaster, type CommentFrameBroadcaster, type CommentStateExtras } from './commentFrameBroadcaster'
import type { CommentBinding } from '../../comments/commentKeyStore'
import { CommentDraftKeys } from './commentDraftKeys'
import { createCommentPickHandler, type CommentPickHandler, type PageSignalEvent } from './commentPickHandler'
import { createPickerSpeaker, type PickerStepEvent } from './commentPickerSpeaker'
import type { PickerStep } from './commentPickerStep'
import { createCommentDraftOpener, type CommentDraftOpener, type DraftOpenerGeometry } from './commentDraftOpener'
import { buildCommentList } from '../../comments/commentListBuilder'
import { selectRgb } from './commentOverlayTheme'
import { createCommentPanelStatus, type CommentPanelStatus } from './commentPanelStatus'
import { createCommentReloadCoordinator, type CommentReloadCoordinator } from './commentReloadCoordinator'
import type { LateSettle } from '../../comments/commentSaveFlow'
import { createPreviewSaveFlows } from './previewSaveFlows'
import { createThreadActions, type ThreadActions } from './commentThreadActions'
import { attachCommentServiceEvents, type CommentEventContents, type FrameFromIds } from './commentServiceEvents'
import { waitForPaint, type FreshStillDeps } from './commentStillCapture'
import { CommentLabel } from './commentLabel'
import { COMMENTS_OFF, type CommentE2ePanelState, type CommentServiceApi, type PreviewCommentShared } from './commentServiceTypes'
import { createFrameFileMap } from './frameFileMap'

/** The slice of the view's `webContents` comments use. */
export type CommentServiceContents = FreshStillDeps['contents'] &
  CommentEventContents & {
    readonly mainFrame?: unknown
    getZoomLevel(): number
  }

/** What one view's comments are built from. */
export interface PreviewCommentServiceDeps {
  readonly panelId: string
  readonly windowId: number
  /** Unique per live view: a new view is a new binding for drafts and keys. */
  readonly session: number
  readonly contents: CommentServiceContents
  readonly serving: PreviewCommentServing
  readonly token: string
  readonly realRoot: string
  readonly projectPath: string
  readonly shared: PreviewCommentShared
  readonly still: Omit<FreshStillDeps, 'panelId' | 'contents'>
  readonly geometry: Omit<DraftOpenerGeometry, 'cursor' | 'pageZoom'>
  /** The page on screen (`page.currentPage()`). */
  readonly currentPage: () => string
  /** Reload the view (`pipeline.reload(false)`). */
  readonly reload: () => void
  readonly now: () => number
  readonly platform?: NodeJS.Platform
  /** Resolve a frame from its process and routing ids; `webFrameMain.fromId` by default. */
  readonly frameFromIds?: FrameFromIds
  /** The writer; a real `CommentWriter` by default. */
  readonly createWriter?: (deps: CommentWriterDeps) => Pick<CommentWriter, 'add' | 'changeThread' | 'deleteDamagedBlock'> & Partial<Pick<CommentWriter, 'rebuildDamagedBlock' | 'changeThreads'>>
}

const electronFrameFromIds: FrameFromIds = (processId, routingId) =>
  (webFrameMain.fromId(processId, routingId) ?? undefined) as unknown as CommentFrameLike | undefined

/** HTML Preview comments for one view. */
export class PreviewCommentService implements CommentServiceApi {
  readonly panelId: string
  readonly windowId: number
  private mode = false
  private showIcons = true
  private hidden = false
  /** One reload over a raw page per mode-on, so a page that never gets tokens cannot loop. */
  private rawReloadLeft = false
  private lastChanged = ''
  private lastNotVisible = ''
  private disposed = false
  private readonly binding: CommentBinding
  private readonly jobs: HtmlFileJobRunner
  private readonly frames: CommentFrames
  private readonly keys = new CommentDraftKeys()
  private readonly menuKey = new ContextKeyGate()
  private readonly pagePress = new ContextKeyGate()
  private readonly status: CommentPanelStatus
  private readonly broadcaster: CommentFrameBroadcaster
  private readonly coordinator: CommentReloadCoordinator
  private readonly signals: CommentPickHandler
  private readonly speak: (step: PickerStepEvent) => Promise<void>
  private readonly opener: CommentDraftOpener
  private readonly threads: ThreadActions
  private readonly saveFlow: (request: CommentSaveRequest) => Promise<CommentSaveResult>
  private readonly bulkFlow: (request: CommentBulkRequest) => Promise<CommentBulkResult>
  private readonly detach: Array<() => void> = []
  private readonly label: CommentLabel

  constructor(private readonly deps: PreviewCommentServiceDeps) {
    this.panelId = deps.panelId
    this.windowId = deps.windowId
    this.binding = { windowId: deps.windowId, panelId: deps.panelId, session: deps.session }
    this.jobs = deps.shared.jobs ?? sharedHtmlCommentParseClient()
    const { tokens } = deps.serving
    const mainFrame = (): CommentFrameLike | undefined => deps.contents.mainFrame as CommentFrameLike | undefined
    const files = createFrameFileMap({ token: deps.token, realRoot: deps.realRoot, projectPath: deps.projectPath, platform: deps.platform })
    this.frames = new CommentFrames({ tokens, files, mainFrame })
    this.status = createCommentPanelStatus({ panelId: deps.panelId, frames: this.frames, keys: this.keys, binding: this.binding, serving: deps.serving, mainFrame, enabled: () => this.enabled(), platform: deps.platform })
    this.broadcaster = createCommentFrameBroadcaster({
      panelId: deps.panelId,
      frames: this.frames,
      mode: () => ({ mode: this.mode, showIcons: this.showIcons, hidden: this.hidden, labelShortenings: this.label.shortenings }),
      zoom: () => Math.pow(1.2, deps.contents.getZoomLevel())
    })
    this.coordinator = createCommentReloadCoordinator({
      contents: deps.contents,
      currentPage: deps.currentPage,
      reload: deps.reload,
      now: deps.now,
      platform: deps.platform
    })
    this.opener = this.buildOpener(tokens, mainFrame)
    this.label = new CommentLabel({ broadcast: () => this.broadcaster.broadcast(), mode: () => this.mode, still: { ...deps.still, panelId: deps.panelId, contents: deps.contents } })
    this.threads = createThreadActions({ binding: this.binding, keys: this.keys, frames: this.frames, showPin: (frame, reveal) => this.broadcaster.send(frame, { reveal }), platform: deps.platform })
    ;[this.saveFlow, this.bulkFlow] = createPreviewSaveFlows({ ...deps, binding: this.binding, jobs: this.jobs, keys: this.keys, coordinator: this.coordinator, onLateSettled: settled => this.onLateSettled(settled), onBulkSettled: settled => this.onBulkFileSettled(settled) })
    this.speak = createPickerSpeaker({ realRoot: deps.realRoot, jobs: this.jobs, platform: deps.platform, say: step => this.onStep(step) })
    this.signals = createCommentPickHandler({
      panelId: deps.panelId,
      frames: this.frames,
      tokens,
      now: deps.now,
      mode: () => this.mode,
      enabled: () => this.enabled(),
      platform: deps.platform,
      geometry: { ...deps.geometry, cursor: deps.shared.cursor },
      menuKey: this.menuKey,
      pagePress: this.pagePress,
      sinks: {
        hello: frame => this.guard(this.onHello(frame)),
        exit: () => this.changeMode(false, 'escape'),
        parent: frame => this.onParent(frame),
        step: step => void this.speak(step),
        icon: (frame, record, key, pick, word) => this.guard(this.opener.icon(frame, record, key, pick, word)),
        element: (frame, record, entry, pick, wordsRequired) => this.guard(this.opener.element(frame, record, entry, pick, wordsRequired)),
        anchors: (_frame, record, anchors) => this.onAnchors(record, anchors)
      }
    })
    this.detach.push(
      attachCommentServiceEvents(
        deps.contents,
        {
          hello: (event, payload) => this.signals.hello(event as PageSignalEvent, payload),
          pick: (event, payload) => this.signals.pick(event as PageSignalEvent, payload),
          anchors: (event, payload) => this.signals.anchors(event as PageSignalEvent, payload),
          navigated: (frame, url, isMainFrame) => {
            this.frames.navigated(frame.frameTreeNodeId, url, isMainFrame)
            if (isMainFrame) this.forgetInput()
            this.broadcaster.broadcastSoon()
          },
          frameCreated: () => this.broadcaster.broadcastSoon()
        },
        deps.frameFromIds ?? electronFrameFromIds
      )
    )
    this.detach.push(deps.shared.registry.add(this))
    this.detach.push(registerCommentE2eSource({ panel: () => this.e2eState() }))
  }

  /** Turn Select mode on or off with the tab's pins toggle (`preview:commentSetMode`). */
  async setMode(on: boolean, showIcons: boolean): Promise<CommentSetModeResult> {
    this.showIcons = showIcons
    this.applyMode(on && this.enabled())
    this.publishChanged()
    return { ok: true, on: this.mode, showIcons: this.showIcons }
  }

  /** Whether Select mode is on: Esc then stays with the page, whose preload leaves the mode. */
  isModeOn(): boolean {
    return this.mode
  }

  /** Whether the comment-mode shortcut is the view's to take (the feature is on). */
  acceptsToggle(): boolean {
    return this.enabled()
  }

  /** A real Shift+F10 or Menu key, or Enter in Select mode, reached the page: one keyboard pick may follow (L-1). */
  menuKeyPressed(): void {
    this.menuKey.press(this.deps.now())
  }

  /** A real press or release reached the page: one pointer pick may follow (L-1). Nothing is kept with comments off. */
  pagePressed(phase: 'down' | 'up'): void {
    if (!this.enabled()) return
    if (phase === 'down') this.pagePress.press(this.deps.now())
    else this.pagePress.release(this.deps.now())
  }

  /** The comment-mode shortcut reached the page (Ctrl+Alt+M / Cmd+Option+M). */
  toggleMode(): void {
    this.changeMode(!this.mode, 'shortcut')
  }

  /** Every comment of the page on screen and its same-project frames (`preview:commentList`). */
  async list(): Promise<CommentListResult> {
    const unavailable = this.status.unavailable()
    this.keys.beginGeneration()
    const { files, unread } = await buildCommentList({
      binding: this.binding,
      keys: this.keys,
      realRoot: this.deps.realRoot,
      files: await this.status.listedFiles(),
      notVisible: (realPath, threadId) => this.status.isNotVisible(realPath, threadId),
      jobs: this.jobs,
      platform: this.deps.platform
    })
    return { ok: true, files, ...(unread > 0 ? { unread } : {}), ...(unavailable === undefined ? {} : { unavailable }) }
  }

  /** "Show in preview" (`preview:commentCommand`): scroll the thread's pin into view in its frame. */
  reveal(threadKey: string): CommentAck {
    return this.enabled() ? this.threads.reveal(threadKey) : COMMENTS_OFF
  }

  /** Keep an open new-comment window's draft alive (`preview:commentCommand` `keep-draft`, C-14.2). */
  keepDraft(draftToken: string): CommentAck {
    if (!this.enabled()) return COMMENTS_OFF
    const touched = this.keys.touchDraft(draftToken, this.binding)
    return touched.ok ? { ok: true } : { ok: false, code: touched.code }
  }

  /**
   * The second Cmd/Ctrl+E in Select mode (`select-menu`; #507 D16, QG-4b M24): a one-shot `selectMenu` to
   * every live frame of THIS view only. The request comes from Erfana's own sender-gated window and stands
   * for the reader's key press, so it buys that one keyboard pick (L-1), as Shift+F10 does. Mode off: nothing.
   */
  selectMenu(): CommentAck {
    if (!this.enabled()) return COMMENTS_OFF
    if (!this.mode) return { ok: true }
    this.menuKey.press(this.deps.now())
    this.broadcaster.sendAll({ selectMenu: true })
    return { ok: true }
  }

  /** The Select mode label's forms for a place the window knows (`label`, #530 QG F14, M7; `commentLabel.ts`). */
  setLabel(forms: readonly string[] | null): Promise<CommentAck> {
    return this.enabled() ? this.label.set(forms) : Promise.resolve(COMMENTS_OFF)
  }

  /** One write (`preview:commentSave`). */
  save(request: CommentSaveRequest): Promise<CommentSaveResult> {
    return this.enabled() ? this.keys.withWords(request, this.saveFlow) : Promise.resolve(COMMENTS_OFF)
  }

  /** One bulk action, one write per file (`preview:commentBulk`). */
  bulk(request: CommentBulkRequest): Promise<CommentBulkResult> {
    return this.enabled() ? this.bulkFlow(request) : Promise.resolve(COMMENTS_OFF)
  }

  /**
   * Print with the overlay hidden in every frame, and show it again after (M-064). Every live frame is sent `hidden`
   * first, then two animation frames are waited out in the top frame: the commentable frames are same-origin, so they
   * share the top frame's renderer and compositor, and their states are sent before the wait script is. The overlay's
   * own `@media print` rule (`overlayStyles.ts`) hides it in every frame at print time whatever arrived when – the
   * wait keeps the screen and the PDF in step, it does not decide what prints.
   */
  async aroundPrint<T>(print: () => Promise<T>): Promise<T> {
    this.hidden = true
    this.broadcaster.broadcast()
    await waitForPaint(this.deps.contents, { childIndex: -1, nested: false })
    try {
      return await print()
    } finally {
      this.hidden = false
      this.broadcaster.broadcast()
    }
  }

  /** The page's own zoom changed (`PreviewLiveView.setZoomLevel`): every frame gets its new factor, for the outline's line (#507). */
  zoomChanged(): void {
    this.broadcaster.broadcastSoon()
  }

  /** The view is starting a reload (the wiring's `reloadPage`). */
  reloadStarting(): void {
    this.coordinator.reloadStarting()
  }

  /** A load of the view ended. */
  pageLoadEnded(end: { readonly reason: string; readonly load: { readonly filePath: string } }): void {
    this.coordinator.pageLoadEnded(end)
  }

  /** The page fired `did-finish-load`. */
  didFinishLoad(): void {
    this.coordinator.didFinishLoad()
  }

  /** A watcher change to `path`, recorded unless it is this view's own write echoing. */
  filterChange(path: string, record: () => void): void {
    this.coordinator.filterChange(path, record)
  }

  e2eState(): CommentE2ePanelState {
    const { panelId, windowId, mode, showIcons, hidden } = this
    return commentE2ePanelState({ panelId, windowId, mode, showIcons, hidden }, this.coordinator.stats(), this.frames, this.keys.size)
  }

  /** The view is going: every listener, draft, key and record with it. */
  dispose(): void {
    this.disposed = true
    for (const undo of this.detach.splice(0).reverse()) {
      try {
        undo()
      } catch {
        // Nothing useful to do while already tearing down.
      }
    }
    this.broadcaster.dispose()
    this.coordinator.dispose()
    this.keys.clear()
    this.frames.clear()
  }

  private buildOpener(tokens: PreviewCommentServing['tokens'], mainFrame: () => CommentFrameLike | undefined): CommentDraftOpener {
    const { deps } = this
    return createCommentDraftOpener({
      panelId: deps.panelId,
      binding: this.binding,
      realRoot: deps.realRoot,
      keys: this.keys,
      tokens,
      mainFrame,
      still: { ...deps.still, panelId: deps.panelId, contents: deps.contents },
      geometry: {
        ...deps.geometry,
        pageZoom: () => Math.pow(1.2, deps.contents.getZoomLevel()),
        cursor: deps.shared.cursor ?? (() => ({ x: 0, y: 0 }))
      },
      // The ring check looks for the Select mode line the preload draws (#507).
      accent: selectRgb(),
      currentPage: deps.currentPage,
      emit: payload => deps.shared.emit.draftOpened(deps.windowId, payload),
      jobs: this.jobs,
      isCurrent: record => !this.disposed && this.frames.get(record.ftn) === record,
      platform: deps.platform
    })
  }

  /** A page signal's async work: a rejection is logged by its name, never left unhandled. */
  private guard(work: Promise<void>): void {
    work.catch((error: unknown) => {
      logger.error('Preview comments: a page signal failed', undefined, {
        error: error instanceof Error ? error.name : typeof error
      })
    })
  }

  private enabled(): boolean {
    try {
      return this.deps.shared.isEnabled()
    } catch {
      return false
    }
  }

  /** A press made on the old page or in the old mode buys nothing in the new one. */
  private forgetInput(): void {
    this.menuKey.clear()
    this.pagePress.clear()
  }

  private applyMode(on: boolean): void {
    const turnedOn = on && !this.mode
    if (on !== this.mode) this.forgetInput()
    if (on !== this.mode) this.label.reset()
    this.mode = on
    this.deps.serving.setCommentMode(on)
    this.broadcaster.broadcast()
    if (!turnedOn) return
    this.rawReloadLeft = true
    if (this.frames.liveFrames().some(frame => this.servedRaw(this.frames.get(frame.frameTreeNodeId)))) this.reloadRaw()
  }

  private changeMode(on: boolean, reason: CommentModeChanged['reason']): void {
    if (on && !this.enabled()) return
    this.applyMode(on)
    this.deps.shared.emit.modeChanged(this.windowId, { panelId: this.panelId, on: this.mode, reason })
  }

  /** A commentable file served without tokens, for no reason instrumentation gave. */
  private servedRaw(record: FrameRecord | undefined): boolean {
    const file = record?.file
    return file?.commentable === true && !this.frames.isCommentable(record) && this.status.reasonFor(file.realPath) === undefined
  }

  private reloadRaw(): void {
    if (!this.rawReloadLeft) return
    this.rawReloadLeft = false
    void this.coordinator.reloadKeepingPlace()
  }

  private async onHello(frame: CommentFrameLike): Promise<void> {
    const record = await this.frames.hello(frame)
    this.broadcaster.send(frame, this.placeFor(frame, record.file?.realPath))
    // The parent's list of child frames now says whether this one is commentable.
    if (frame.parent !== null) this.broadcaster.send(frame.parent)
    // A load that started before the mode came on was served without tokens.
    if (this.mode && this.servedRaw(record)) this.reloadRaw()
    this.publishChanged()
  }

  /** What a hello gets back of the reader's place after a save: a frame its scroll, the top frame its open sections. */
  private placeFor(frame: CommentFrameLike, realPath: string | undefined): CommentStateExtras | undefined {
    if (realPath === undefined) return undefined
    if (frame.parent !== null) {
      const restore = this.coordinator.frameRestoreFor(realPath)
      return restore === undefined ? undefined : { restore }
    }
    const openSections = this.coordinator.sectionsFor(realPath)
    return openSections === undefined ? undefined : { openSections }
  }

  private onParent(frame: CommentFrameLike): void {
    if (frame.parent === null) return
    this.broadcaster.send(frame.parent, { focusFrame: this.frames.record(frame.frameTreeNodeId).key })
  }

  /** The keyboard picker moved: the window's live region says where, in main's words (S-L-A; C-10 words read async). */
  private onStep(step: PickerStep): void {
    if (this.disposed || !this.mode) return
    this.deps.shared.emit.modeChanged(this.windowId, { panelId: this.panelId, on: this.mode, reason: 'picker', ...step })
  }

  private onAnchors(record: FrameRecord, anchors: CommentAnchors): void {
    record.hidden = new Set(anchors.hidden.filter(key => record.pins.has(key)))
    if (anchors.overlay === 'unavailable' && record.loss === undefined) record.loss = anchors.reason ?? 'overlay-removed'
    const notVisible = this.status.notVisibleThreadKeys()
    const text = JSON.stringify(notVisible)
    if (text !== this.lastNotVisible) {
      this.lastNotVisible = text
      this.deps.shared.emit.anchorStatus(this.windowId, { panelId: this.panelId, notVisible })
    }
    this.publishChanged()
  }

  /**
   * A save that outlasted its answer settled. A landed one re-sends the counts even unchanged, so the window re-lists.
   * The window is told how it ended even once the view is gone – a suspended tab is still on screen, and its comment
   * window holds the editor's autosave until it hears.
   */
  private onLateSettled(settled: LateSettle): void {
    if (settled.ok) this.publishChanged(true)
    this.deps.shared.emit.saveSettled(this.windowId, { panelId: this.panelId, ...settled })
  }

  /** The same for a file a bulk action answered "still saving" for (security review L-2). */
  private onBulkFileSettled(settled: LateBulkSettle): void {
    if (settled.ok) this.publishChanged(true)
    this.deps.shared.emit.bulkSettled(this.windowId, { panelId: this.panelId, ...settled })
  }

  /** Tell the renderer the tab's counts or availability, when they changed – or, `force`d, in any case (a late save landed). */
  private publishChanged(force = false): void {
    if (this.disposed) return
    const payload = this.status.changed()
    const text = JSON.stringify(payload)
    if (text === this.lastChanged && !force) return
    this.lastChanged = text
    this.deps.shared.emit.commentsChanged(this.windowId, payload)
  }
}
