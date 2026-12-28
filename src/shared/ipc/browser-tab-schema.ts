// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser IPC payload schemas (spec 025, solution design § 8 and
 * § 3.4; naming contract "IPC payload schemas"). zod v4.
 * Every object is `.strict()`, every string and list is capped and every
 * number bounded (zod 4's `z.number()` already refuses `NaN` and `±Infinity`).
 * Requests name main-minted ids (tab, capture, strip request, menu,
 * certificate decision) – never a project path or a window; main resolves
 * the project from the sender's window. A request's `source` can never be
 * `page`: page-started navigations and tabs are created in main (§ 3.4).
 * The caps and ids are in `browser-tab-base-schema.ts`, the tab state in
 * `browser-tab-state-schema.ts`; both are re-exported here.
 * @see src/shared/ipc/browser-tab-channels.ts for the channel names
 */
import { z } from 'zod'
import { TerminalIdSchema } from './terminal-schema'
import { PanelIdSchema } from './preview-schema'
import { SignInRowSchema } from './browser-tab-site-schema'
import {
  BROWSER_PATH_MAX_CHARS,
  BROWSER_STILL_MAX_BYTES,
  BROWSER_SUGGEST_MAX_ROWS,
  BROWSER_TEXT_MAX_CHARS,
  BROWSER_MAX_PX,
  BROWSER_URL_MAX_CHARS,
  BROWSER_FIND_MAX_CHARS,
  BrowserRectSchema,
  BrowserTabIdSchema,
  bytes,
  CaptureIdSchema,
  count,
  OpaqueIdSchema,
  px,
  text,
  urlString
} from './browser-tab-base-schema'
import { OriginPartsSchema } from './browser-tab-state-schema'
import { BrowserCommentItemSchema } from './browser-tab-comment-schema'
import { WIDTH_PRESET_IDS } from '../browser/widthPresets'

export {
  BROWSER_FIND_MAX_CHARS,
  BROWSER_ICON_MAX_BYTES,
  BROWSER_PATH_MAX_CHARS,
  BROWSER_STILL_MAX_BYTES,
  BROWSER_SUGGEST_MAX_ROWS,
  BROWSER_TEXT_MAX_CHARS,
  BROWSER_TITLE_MAX_CHARS,
  BROWSER_URL_MAX_CHARS,
  BrowserRectSchema,
  BrowserTabIdSchema,
  CaptureIdSchema,
  OpaqueIdSchema,
  type BrowserRect
} from './browser-tab-base-schema'
export * from './browser-tab-state-schema'

/**
 * Every navigation source (design § 3.4). `page` is set only in main, for a
 * navigation or tab the page started; it is never accepted from the renderer.
 */
export const NavigationSourceSchema = z.enum([
  'address',
  'history',
  'reload',
  'back',
  'forward',
  'terminalLink',
  'previewOpen',
  'contextMenuLink',
  'page'
])
export type NavigationSource = z.infer<typeof NavigationSourceSchema>

/** The sources `navigate` accepts: typed or chosen addresses and links the user clicked. */
export const NavigateSourceSchema = z.enum(['address', 'history', 'terminalLink', 'contextMenuLink'])

const tabOnly = z.object({ tabId: BrowserTabIdSchema }).strict()

/** `ticket`: the attach ticket of the panel's `<webview>` guest (engine plan A3, `prepareWebview`); absent for a native view. */
export const CreateRequestSchema = z.object({ panelId: PanelIdSchema, ticket: z.uuid().optional() }).strict()
/** Step 1 of a `<webview>` tab (engine plan A3): the attach ticket for the panel's page host element. */
export const PrepareWebviewRequestSchema = z.object({ panelId: PanelIdSchema }).strict()
/** Focus moved from a page to Erfana's own control: the window's `<webview>` pages get no keys until a release (engine plan A4, L10). */
export const ClaimFocusRequestSchema = z.object({}).strict()
export const PrepareWebviewResponseSchema = z.union([z.object({ ticket: z.uuid() }).strict(), z.object({ error: text }).strict()])
export const CreateResponseSchema = z.union([
  z.object({ tabId: BrowserTabIdSchema }).strict(),
  z.object({ error: text }).strict()
])
/** `byUser: false` – the editor tab is already gone (Erfana's close): no leave-page prompt (S-31). */
export const CloseRequestSchema = z.object({ tabId: BrowserTabIdSchema, byUser: z.boolean().optional() }).strict()
export const NavigateRequestSchema = z
  .object({ tabId: BrowserTabIdSchema, input: urlString, source: NavigateSourceSchema })
  .strict()
/** `navigate` answer: loaded, or refused by 025-FR-005 with the address-bar rule number. */
export const NavigateResponseSchema = z.union([
  z.object({ ok: z.literal(true) }).strict(),
  z.object({ refused: z.enum(['scheme', 'network-path', 'app-entry', 'local-file']) }).strict(),
  z.object({ error: text }).strict()
])
export const OpenLocalFileRequestSchema = z
  .object({ tabId: BrowserTabIdSchema, filePath: z.string().min(1).max(BROWSER_PATH_MAX_CHARS) })
  .strict()
export const HistoryRequestSchema = z.object({ tabId: BrowserTabIdSchema, step: z.enum(['back', 'forward', 'reload', 'stop']) }).strict()
/** `bounds` (send): the page area; main drops `seq` ≤ the last applied, as the preview does. */
export const BoundsRequestSchema = z
  .object({
    tabId: BrowserTabIdSchema,
    bounds: BrowserRectSchema,
    seq: z.number().int().nonnegative(),
    ack: z.boolean(),
    visible: z.boolean(),
    /** The clipping parent's rectangle (the panel), for presets wider than it (ADR 0011 decision 6). */
    clip: BrowserRectSchema
  })
  .strict()
export const FocusPageRequestSchema = tabOnly
/** Where keyboard focus came from when it entered the tab (first-click rule, ADR 0011 decision 16). */
export const FocusOriginRequestSchema = z
  .object({ tabId: BrowserTabIdSchema, from: z.enum(['outside', 'toolbar']) })
  .strict()
export const ToolbarFocusRequestSchema = z.object({ tabId: BrowserTabIdSchema, focused: z.boolean() }).strict()
/** `elementFocus` (`<webview>` engine): whether the tab's page element has the window's focus. */
export const ElementFocusRequestSchema = ToolbarFocusRequestSchema
export const FindRequestSchema = z
  .object({
    tabId: BrowserTabIdSchema,
    text: z.string().min(1).max(BROWSER_FIND_MAX_CHARS),
    forward: z.boolean(),
    findNext: z.boolean()
  })
  .strict()
export const StopFindRequestSchema = tabOnly
export const ZoomRequestSchema = z.object({ tabId: BrowserTabIdSchema, step: z.enum(['in', 'out', 'reset']) }).strict()
export const WidthPresetRequestSchema = z.object({ tabId: BrowserTabIdSchema, preset: z.enum(WIDTH_PRESET_IDS) }).strict()
export const DevToolsRequestSchema = z
  .object({ tabId: BrowserTabIdSchema, inspectAt: z.object({ x: px, y: px }).strict().optional() })
  .strict()
/** The current address, or the link of the open context menu; main re-checks it on the external-open path. */
export const OpenExternalRequestSchema = z.object({ tabId: BrowserTabIdSchema, url: urlString.optional() }).strict()
export const PickModeRequestSchema = z.object({ tabId: BrowserTabIdSchema, on: z.boolean() }).strict()
export const ClosePickRequestSchema = z
  .object({
    tabId: BrowserTabIdSchema,
    captureId: CaptureIdSchema,
    reason: z.enum(['esc', 'cancel', 'clickOutside', 'toolbar', 'focusLeft', 'tabHidden', 'sent'])
  })
  .strict()

/**
 * `writeCapture` (design § 6.2): main runs the shell guard on `terminalId`
 * first (`terminal/promptGuard.ts`): only a bare shell or no terminal refuses.
 * Strict: the old `sendAnyway` field is refused – nothing is asked any more (#530 N2).
 */
export const WriteCaptureRequestSchema = z
  .object({
    tabId: BrowserTabIdSchema,
    captureId: CaptureIdSchema,
    terminalId: TerminalIdSchema
  })
  .strict()
const projectPath = z.string().min(1).max(BROWSER_PATH_MAX_CHARS)
/** What the guard found when it refused (025-FR-061): a bare shell or no terminal. */
export const CaptureGuardSchema = z
  .object({ kind: z.enum(['shell', 'noTerminal']), process: text.nullable() })
  .strict()
/** Longest selector chain the prompt's "where to look" names (one selector per frame or shadow root). */
export const CAPTURE_WHERE_MAX_SELECTORS = 16
/**
 * Where the picked element is, for the prompt itself (UAT: the agent is told the page and the element without
 * opening the context file first). Page-derived: the renderer prints it only inside an ERFANA-UNTRUSTED fence.
 * Main cuts every string to these caps before answering.
 */
export const CaptureWhereSchema = z
  .object({
    url: z.string().max(BROWSER_URL_MAX_CHARS),
    title: text,
    tag: text,
    selectors: z.array(text).max(CAPTURE_WHERE_MAX_SELECTORS),
    selectedText: text.nullable(),
    /** The element's box in the screenshot, in CSS px; `null` when it has none. */
    box: z.object({ x: px, y: px, width: px, height: px }).strict().nullable(),
    viewport: z.object({ width: px, height: px }).strict(),
    /** The outline is drawn on the screenshot (the element is on-screen and has a size). */
    outlined: z.boolean(),
    /** A project file the page reported and main confirmed exists, with its line. */
    source: text.nullable()
  })
  .strict()
export const WriteCaptureResponseSchema = z.union([
  z
    .object({
      paths: z.object({ context: projectPath, screenshot: projectPath, crop: projectPath }).strict(),
      where: CaptureWhereSchema.optional()
    })
    .strict(),
  z.object({ guard: CaptureGuardSchema }).strict(),
  z.object({ error: text }).strict()
])
export const DiscardCaptureFilesRequestSchema = z
  .object({ tabId: BrowserTabIdSchema, captureId: CaptureIdSchema })
  .strict()
/** The display read of a terminal's foreground; a send never asks for it – main reads the foreground itself (`terminal:sendPrompt`). */
export const TargetStatusRequestSchema = z.object({ terminalId: TerminalIdSchema }).strict()
export const TargetStatusResponseSchema = z
  .object({ kind: z.enum(['agent', 'shell', 'wrapper', 'unknown']), process: text.nullable(), fresh: z.boolean() })
  .strict()

/** Answers to strip rows (025-FR-011, 019, 020, 022, 056, 058, 018). */
export const StripAnswerSchema = z.enum([
  'allow',
  'allowOnce',
  'alwaysAllow',
  'block',
  'dismiss',
  'signIn',
  'cancel',
  'ok',
  'leave',
  'stay',
  'wait',
  'reload'
])
/** Fields a strip row may return: a sign-in box, a page `prompt()`, the dialog checkbox. */
export const StripFieldsSchema = z
  .object({
    username: z.string().max(1024).optional(),
    password: z.string().max(1024).optional(),
    remember: z.boolean().optional(),
    promptText: z.string().max(BROWSER_TEXT_MAX_CHARS).optional(),
    suppressDialogs: z.boolean().optional()
  })
  .strict()
export const AnswerStripRequestSchema = z
  .object({
    tabId: BrowserTabIdSchema,
    requestId: OpaqueIdSchema,
    answer: StripAnswerSchema,
    fields: StripFieldsSchema.optional()
  })
  .strict()
/**
 * Main's answer to `answerStrip`: `accepted`, or why not – inside the input
 * guard, not an answer the row offers, or no such row (also a refused request).
 */
export const AnswerStripResponseSchema = z.enum(['accepted', 'guarded', 'invalid', 'unknown'])
/** The page right-click menu's items (025-FR-057). */
export const ContextActionSchema = z.enum([
  'back',
  'forward',
  'reload',
  'copy',
  'paste',
  'selectAll',
  'openLinkInNewTab',
  'openLinkInSystemBrowser',
  'copyLinkAddress',
  'copyImage',
  'openImageInNewTab',
  'pickThisElement',
  'inspect'
])
export const ContextActionRequestSchema = z
  .object({ tabId: BrowserTabIdSchema, menuId: OpaqueIdSchema, action: ContextActionSchema })
  .strict()
/** **Proceed anyway** or **Back to safety**; main enforces the 500 ms input guard too. */
export const CertificateRequestSchema = z
  .object({ tabId: BrowserTabIdSchema, decisionId: OpaqueIdSchema, proceed: z.boolean() })
  .strict()
/** The five checkboxes of **Clear browsing data** (025-FR-023); at least one is ticked. */
export const ClearDataRequestSchema = z
  .object({
    categories: z
      .object({
        cookies: z.boolean(),
        cache: z.boolean(),
        permissions: z.boolean(),
        credentials: z.boolean(),
        captures: z.boolean()
      })
      .strict()
      .refine(c => Object.values(c).some(Boolean), 'Tick at least one kind of data')
  })
  .strict()
export const ForgetRequestSchema = z.object({}).strict()
export const SuggestRequestSchema = z.object({ prefix: z.string().max(BROWSER_URL_MAX_CHARS) }).strict()
export const SuggestResponseSchema = z
  .object({ rows: z.array(z.object({ url: urlString }).strict()).max(BROWSER_SUGGEST_MAX_ROWS) })
  .strict()

/** **Show in folder** on a finished download's notice; the id is the notice's, valid in the window it went to. */
export const ShowDownloadRequestSchema = z.object({ downloadId: OpaqueIdSchema }).strict()

export const PopupStripRequestSchema = z.object({}).strict()
export const PopupAnswerRequestSchema = z
  .object({ requestId: OpaqueIdSchema, answer: StripAnswerSchema, fields: StripFieldsSchema.optional() })
  .strict()
export const PopupCloseRequestSchema = z.object({}).strict()

export type CreateRequest = z.infer<typeof CreateRequestSchema>
export type CreateResponse = z.infer<typeof CreateResponseSchema>
export type PrepareWebviewResponse = z.infer<typeof PrepareWebviewResponseSchema>
export type NavigateRequest = z.infer<typeof NavigateRequestSchema>
export type NavigateResponse = z.infer<typeof NavigateResponseSchema>
export type BoundsRequest = z.infer<typeof BoundsRequestSchema>
export type WriteCaptureRequest = z.infer<typeof WriteCaptureRequestSchema>
export type WriteCaptureResponse = z.infer<typeof WriteCaptureResponseSchema>
export type CaptureWhere = z.infer<typeof CaptureWhereSchema>
export type TargetStatusResponse = z.infer<typeof TargetStatusResponseSchema>
export type AnswerStripRequest = z.infer<typeof AnswerStripRequestSchema>
export type AnswerStripResponse = z.infer<typeof AnswerStripResponseSchema>
export type StripAnswer = z.infer<typeof StripAnswerSchema>
export type ClearDataRequest = z.infer<typeof ClearDataRequestSchema>
export type FocusOrigin = z.infer<typeof FocusOriginRequestSchema>['from']

// ── Events (main → the owning window) ────────────────────────────────────────

export const FocusEventSchema = z.object({ tabId: BrowserTabIdSchema, pageFocused: z.boolean() }).strict()

/** Keys main handled from page focus and hands to the renderer as named actions (ADR 0011 decision 14). */
export const ForwardedKeyActionSchema = z.enum([
  'focusAddress',
  'reload',
  'closeTab',
  'newTab',
  'back',
  'forward',
  'devTools',
  'find',
  'nextEditorTab',
  'previousEditorTab',
  'focusNextZone',
  'focusPreviousZone',
  'focusPanel'
])
export const ForwardedKeyEventSchema = z
  .object({ tabId: BrowserTabIdSchema, action: ForwardedKeyActionSchema })
  .strict()

/** The picked element as the menu header shows it (025-FR-026, 025-FR-027). */
const PickSummarySchema = z
  .object({
    name: z.string().max(200),
    size: z.string().max(40),
    ancestors: z.array(z.string().max(200)).max(1000),
    box: BrowserRectSchema,
    atTop: z.boolean(),
    atStart: z.boolean(),
    gone: z.boolean(),
    changedAfterPick: z.boolean(),
    /** The element's visible text, page-written (`capture/pickDetails.ts`); absent until read. */
    text: z.string().max(200).optional(),
    /** `path:line` of the source confirmed inside the project (025-FR-037, S-13); absent when not confirmed. */
    source: z.string().max(600).optional(),
    /** The page text the pick is for, when a click landed on a selection (#530 "Click and selection"); page-written. */
    selection: z.string().max(4000).optional(),
    /** Add comment (#530 slice 13, `browser-tab-comment-schema.ts`): absent – no project file, no item. */
    comment: BrowserCommentItemSchema.optional()
  })
  .strict()
const pickBase = { tabId: BrowserTabIdSchema }
export const PickEventSchema = z.discriminatedUnion('kind', [
  z.object({ ...pickBase, kind: z.literal('mode'), on: z.boolean() }).strict(),
  z
    .object({
      ...pickBase,
      kind: z.literal('highlight'),
      label: z.string().max(200).nullable(),
      /** A key put the outline there (Up, Down, the keyboard start): the tab speaks it; pointer hover stays silent (plan D30). */
      byKey: z.literal(true).optional()
    })
    .strict(),
  z
    .object({
      ...pickBase,
      kind: z.literal('note'),
      note: z.enum(['loadAPage', 'moveTheMouse', 'pageMoved', 'topOfPage', 'backAtStart', 'noChild', 'firstSibling', 'lastSibling', 'elementGone'])
    })
    .strict(),
  z.object({ ...pickBase, kind: z.literal('capturing') }).strict(),
  z
    .object({
      ...pickBase,
      kind: z.literal('captured'),
      captureId: CaptureIdSchema,
      still: bytes(BROWSER_STILL_MAX_BYTES),
      stillWidth: z.number().int().min(1).max(BROWSER_MAX_PX),
      stillHeight: z.number().int().min(1).max(BROWSER_MAX_PX),
      summary: PickSummarySchema,
      /** A pointer confirm's point in the page view (DIP): the Select menu opens there; absent for a key confirm (plan D12). */
      pickPoint: z.object({ x: px, y: px }).strict().optional()
    })
    .strict(),
  z.object({ ...pickBase, kind: z.literal('captureFailed'), reason: text }).strict(),
  z.object({ ...pickBase, kind: z.literal('refined'), captureId: CaptureIdSchema, summary: PickSummarySchema }).strict(),
  z.object({ ...pickBase, kind: z.literal('frozen'), captureId: CaptureIdSchema }).strict(),
  z
    .object({
      ...pickBase,
      kind: z.literal('ended'),
      reason: z.enum(['user', 'sent', 'navigated', 'pageChanged', 'hidden', 'crashed', 'hung', 'closed']),
      /** With `pageChanged`: the same address again (`reload`, the capture still sends) or another one (`elsewhere`, Send is refused) – plan D32. */
      navigation: z.enum(['reload', 'elsewhere']).optional()
    })
    .strict()
])

/** The site permissions a prompt can name (025-FR-019). */
export const SitePermissionSchema = z.enum(['camera', 'microphone', 'screen', 'location', 'notifications', 'clipboardRead'])

/** A strip row (025-FR-054); its text is composed by main from fixed strings and formatted origins. */
export const StripRowSchema = z
  .object({
    requestId: OpaqueIdSchema,
    kind: z.enum([
      'permission',
      'popupBlocked',
      'download',
      'signIn',
      'signInWait',
      'pageDialog',
      'leavePage',
      'hung',
      'keyring',
      'fullscreen',
      'pointerLock'
    ]),
    text,
    answers: z.array(StripAnswerSchema).max(StripAnswerSchema.options.length),
    takesFocus: z.boolean(),
    /** The origin line, from the engine: the asker, and the top page when a frame asks (025-FR-019). */
    requester: z.object({ origin: OriginPartsSchema, inside: OriginPartsSchema.nullable() }).strict().optional(),
    /** What a `permission` row asks for. */
    permissions: z.array(SitePermissionSchema).min(1).max(SitePermissionSchema.options.length).optional(),
    /** Requests of the same kind queued behind this row ("+1 waiting"). */
    waiting: count.optional(),
    /** Whether Allow and Block are kept in the profile, for this run only (no keyring, S-26), or never (screen sharing). */
    remembered: z.enum(['saved', 'session', 'never']).optional(),
    offerStop: z.boolean().optional(), // a `pageDialog` row offers "Don't let this page show more dialogs" (OD-8)
    signIn: SignInRowSchema.optional(), // a `signIn` row's pre-fill, notices and Remember state (025-FR-022)
    /** Main-clock ms when the row appeared or last changed; main ignores answers within the 500 ms input guard. */
    shownAt: z.number().nonnegative().optional()
  })
  .strict()
export const StripEventSchema = z.discriminatedUnion('op', [
  z.object({ tabId: BrowserTabIdSchema, op: z.literal('add'), row: StripRowSchema }).strict(),
  z.object({ tabId: BrowserTabIdSchema, op: z.literal('change'), row: StripRowSchema }).strict(),
  z.object({ tabId: BrowserTabIdSchema, op: z.literal('withdraw'), requestId: OpaqueIdSchema }).strict(),
  z.object({ tabId: BrowserTabIdSchema, op: z.literal('held'), count: count }).strict()
])
export const TabAddedEventSchema = z
  .object({ tabId: BrowserTabIdSchema, openerTabId: BrowserTabIdSchema, background: z.boolean() })
  .strict()
export const ContextMenuEventSchema = z
  .object({
    tabId: BrowserTabIdSchema,
    menuId: OpaqueIdSchema,
    items: z.array(ContextActionSchema).max(ContextActionSchema.options.length),
    linkOrigin: OriginPartsSchema.nullable(),
    at: z.object({ x: px, y: px }).strict()
  })
  .strict()
export const NoticeEventSchema = z
  .object({
    tabId: BrowserTabIdSchema.nullable(),
    kind: z.enum(['downloadDone', 'downloadFailed', 'pageChanged', 'localAddressSeen', 'error']),
    text,
    /** A download notice's parts (025-FR-020): `downloadId` for **Show in folder** on `downloadDone`; `reason` on `downloadFailed`. */
    download: z
      .object({
        fileName: text,
        downloadId: OpaqueIdSchema.nullable(),
        reason: z.enum(['interrupted', 'folderNotWritable', 'diskFull', 'refusedFolder']).nullable()
      })
      .strict()
      .optional()
  })
  .strict()
/** `boundsApplied`: the applied push's `seq` and whether the page is now shown. */
export const BoundsAppliedEventSchema = z.object({ tabId: BrowserTabIdSchema, seq: z.number().int().nonnegative(), visible: z.boolean() }).strict()
/** `fit` (`<webview>` engine, plan A5): the page element's rectangle in its clip (CSS px), or `null` to fill the clip. */
export const PageFitEventSchema = z.object({ tabId: BrowserTabIdSchema, page: BrowserRectSchema.nullable() }).strict()
/** `focusElement` (`<webview>` engine): move the window's focus to the tab's page element. */
export const FocusElementEventSchema = tabOnly
export const FindResultEventSchema = z.object({ tabId: BrowserTabIdSchema, active: count, total: count }).strict()
  .refine(r => r.active <= r.total, 'active match beyond total')

export type PickEvent = z.infer<typeof PickEventSchema>
export type StripEvent = z.infer<typeof StripEventSchema>
export type StripRow = z.infer<typeof StripRowSchema>
export type NoticeEvent = z.infer<typeof NoticeEventSchema>
export type BoundsAppliedEvent = z.infer<typeof BoundsAppliedEventSchema>
export type PageFitEvent = z.infer<typeof PageFitEventSchema>
export type FocusEvent = z.infer<typeof FocusEventSchema>
export type ForwardedKeyAction = z.infer<typeof ForwardedKeyActionSchema>
export type ForwardedKeyEvent = z.infer<typeof ForwardedKeyEventSchema>
export type SitePermission = z.infer<typeof SitePermissionSchema>
