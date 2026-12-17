// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Menu-layer IPC payloads (#530 plan slice 12 steps 3 and 6; QG F13, M3, M4,
 * SEC-5). Channel names: `menu-layer-channels.ts`.
 *
 * A model is DATA ONLY – labels, flags and icon names – so nothing a layer
 * page could run crosses the process boundary, and the actions stay in the
 * main window (`items[index].action`). Every string and list is bounded, every
 * object strict: a malformed or oversized payload is refused whole.
 *
 * - **Menu model**: `revision`, `ariaLabel`, `initialFocus`, `dismissible`
 *   and the items (label, shortcut, disabled, reason, checked, checkKind,
 *   radioMark, danger, separator, testId and an `icon` that must be a
 *   registry name – `menuIconNames.ts`).
 * - **Toast model**: `revision` and the toasts in stack order.
 * - **Two-phase open** (QG M4): the hidden layer lays the model out and
 *   reports `size` for the model's `revision`; main places it and shows it.
 *   A report for an older revision is dropped.
 * - **Find model**: the POINTER copy of a find bar the main window keeps
 *   (its field, count and buttons as data). The keyboard stays in the main
 *   window's own field; the layer only draws it over the live page and
 *   reports a press (`findAction`).
 */
import { z } from 'zod'
import { MENU_ICON_NAMES } from '../menuLayer/menuIconNames'

/** Most items one menu may carry. */
export const MENU_LAYER_MAX_ITEMS = 64
/** Most toasts one stack may carry (the stack itself caps sticky toasts lower). */
export const MENU_LAYER_MAX_TOASTS = 20
/** Largest coordinate or size accepted, in CSS px. */
export const MENU_LAYER_MAX_COORD = 100_000

const revision = z.number().int().min(0).max(2 ** 31 - 1)
const coord = z.number().finite().min(-MENU_LAYER_MAX_COORD).max(MENU_LAYER_MAX_COORD)
const extent = z.number().finite().min(0).max(MENU_LAYER_MAX_COORD)
/** A test id: the characters the app's own ids use. */
const testId = z.string().max(128).regex(/^[\w.:-]*$/)

/** A menu surface's id, chosen by the main window for one open menu. */
export const SurfaceIdSchema = z.string().min(1).max(64).regex(/^[\w:-]+$/)

export const MenuIconNameSchema = z.enum(MENU_ICON_NAMES)

export const MenuItemModelSchema = z
  .object({
    label: z.string().max(200),
    icon: MenuIconNameSchema.optional(),
    /** Draw the icon a quarter-turn counter-clockwise (a landscape width preset). */
    iconTurned: z.boolean().optional(),
    /** The icon's size in CSS px, as the DOM menu draws it (14 for the tree's, 16 for the browser's). */
    iconSize: z.number().int().min(10).max(24).optional(),
    shortcut: z.string().max(32).optional(),
    disabled: z.boolean().optional(),
    reason: z.string().max(300).optional(),
    checked: z.boolean().optional(),
    checkKind: z.enum(['checkbox', 'radio']).optional(),
    radioMark: z.enum(['icon', 'check']).optional(),
    danger: z.boolean().optional(),
    separator: z.boolean().optional(),
    testId: testId.optional()
  })
  .strict()

export const MenuDismissibleSchema = z
  .object({ esc: z.boolean(), outside: z.boolean(), blur: z.boolean() })
  .strict()

export const MenuModelSchema = z
  .object({
    revision,
    ariaLabel: z.string().max(200).optional(),
    initialFocus: z.union([z.enum(['first', 'last', 'none']), z.number().int().min(0).max(MENU_LAYER_MAX_ITEMS - 1)]),
    dismissible: MenuDismissibleSchema,
    containerTestId: testId.optional(),
    items: z.array(MenuItemModelSchema).max(MENU_LAYER_MAX_ITEMS)
  })
  .strict()

export const LayerRectSchema = z.object({ left: coord, top: coord, width: extent, height: extent }).strict()

/** Where the menu hangs: a point (a right-click) or a menu button's rect and the edge that lines up. */
export const MenuAnchorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('point'), x: coord, y: coord }).strict(),
  z.object({ kind: z.literal('rect'), rect: LayerRectSchema, align: z.enum(['start', 'end']) }).strict()
])

export const ViewportSchema = z.object({ width: extent, height: extent }).strict()

export const MenuOpenRequestSchema = z
  .object({ surfaceId: SurfaceIdSchema, menu: MenuModelSchema, anchor: MenuAnchorSchema, viewport: ViewportSchema })
  .strict()

export const MenuUpdateRequestSchema = z.object({ surfaceId: SurfaceIdSchema, menu: MenuModelSchema }).strict()

export const MenuCloseRequestSchema = z.object({ surfaceId: SurfaceIdSchema }).strict()

export const ToastModelItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    kind: z.enum(['success', 'error', 'warning', 'info']),
    title: z.string().max(200),
    message: z.string().max(1000),
    actionLabel: z.string().max(60).optional(),
    closable: z.boolean(),
    count: z.number().int().min(1).max(9999).optional()
  })
  .strict()

export const ToastModelSchema = z
  .object({ revision, toasts: z.array(ToastModelItemSchema).max(MENU_LAYER_MAX_TOASTS) })
  .strict()

/** The toast stack's bottom-left corner in the window, in CSS px (it grows up from there). */
export const ToastPlacementSchema = z.object({ left: coord, bottom: coord }).strict()

export const ToastsRequestSchema = z.union([
  z.object({ model: ToastModelSchema, placement: ToastPlacementSchema, viewport: ViewportSchema }).strict(),
  z.object({ model: z.null() }).strict()
])

/** Longest find text the layer copy draws (the browser's own cap, `BROWSER_FIND_MAX_CHARS`). */
export const FIND_LAYER_MAX_TEXT = 1000

/** A control of the find bar: what a press in the layer copy asks for, and where the window's keyboard focus is. */
export const FindControlSchema = z.enum(['field', 'case', 'word', 'previous', 'next', 'close'])

/** An option button between the field and the count (the previews' Aa and ab); the browser's bar has none. */
export const FindToggleSchema = z
  .object({ control: z.enum(['case', 'word']), label: z.string().min(1).max(4), active: z.boolean(), disabled: z.boolean() })
  .strict()

/** The find bar as the layer draws it: the main window's own bar, mirrored. */
export const FindModelSchema = z
  .object({
    revision,
    text: z.string().max(FIND_LAYER_MAX_TEXT),
    /** The field's selection, as offsets into `text`; equal ends are the caret. */
    selection: z.tuple([z.number().int().min(0).max(FIND_LAYER_MAX_TEXT), z.number().int().min(0).max(FIND_LAYER_MAX_TEXT)]),
    placeholder: z.string().max(60),
    toggles: z.array(FindToggleSchema).max(2),
    count: z.string().max(40),
    /** Previous and Next act (not while the field is empty). */
    canStep: z.boolean(),
    /** The control of the window's own bar that holds keyboard focus, or `null`: the copy draws its caret or ring. */
    focus: FindControlSchema.nullable()
  })
  .strict()

/** The find bar's top-right corner in the window, in CSS px (it grows left and down from there). */
export const FindPlacementSchema = z.object({ right: coord, top: coord }).strict()

export const FindRequestSchema = z.union([
  z.object({ model: FindModelSchema, placement: FindPlacementSchema, viewport: ViewportSchema }).strict(),
  z.object({ model: z.null() }).strict()
])

export const MenuLayerStatusSchema = z.object({ menu: z.boolean(), toast: z.boolean(), label: z.boolean() }).strict()

/** Why a layer menu closed without a choice. */
export const DismissReasonSchema = z.enum(['escape', 'tab', 'outside', 'blur', 'replaced', 'failed'])

/** Main → the main window. */
export const MenuLayerEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('status'), status: MenuLayerStatusSchema }).strict(),
  z.object({ kind: z.literal('shown'), surfaceId: SurfaceIdSchema, revision, rect: LayerRectSchema }).strict(),
  z.object({ kind: z.literal('chosen'), surfaceId: SurfaceIdSchema, revision, index: z.number().int().min(0).max(MENU_LAYER_MAX_ITEMS - 1) }).strict(),
  z.object({ kind: z.literal('dismissed'), surfaceId: SurfaceIdSchema, revision, reason: DismissReasonSchema }).strict(),
  z.object({ kind: z.literal('toastAction'), id: z.string().min(1).max(64) }).strict(),
  z.object({ kind: z.literal('toastClosed'), id: z.string().min(1).max(64) }).strict(),
  /** The find bar is drawn over the page (`shown`), or cannot be (`failed`: the window draws its own). */
  z.object({ kind: z.literal('find'), state: z.enum(['shown', 'failed']) }).strict(),
  z.object({ kind: z.literal('findAction'), control: FindControlSchema }).strict()
])

/** The browser's Select-mode label drawn over the page (`pickLabelWindow.ts`). */
/**
 * The Select label's words: printable text only – no control or format character, no line or paragraph
 * separator – as `preview-comment-label-schema.ts` holds the preview's label (#530 QG-7 S5). Its id and class
 * names are page-written (`selectModeCopy.ts` already drops such characters from them).
 */
const selectLabelText = z
  .string()
  .min(1)
  .max(300)
  .refine(text => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text), 'no control or format characters')

export const LabelModelSchema = z.object({ revision, text: selectLabelText }).strict()

/** Main → a layer page: what to draw, or `null` for nothing. */
export const LayerModelMessageSchema = z.discriminatedUnion('surface', [
  z.object({ surface: z.literal('menu'), model: MenuModelSchema.nullable() }).strict(),
  z.object({ surface: z.literal('toast'), model: ToastModelSchema.nullable() }).strict(),
  z.object({ surface: z.literal('label'), model: LabelModelSchema.nullable() }).strict(),
  z.object({ surface: z.literal('find'), model: FindModelSchema.nullable() }).strict()
])

/** A layer page → main. */
export const LayerReportSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('size'), revision, width: extent, height: extent }).strict(),
  z.object({ kind: z.literal('chosen'), revision, index: z.number().int().min(0).max(MENU_LAYER_MAX_ITEMS - 1) }).strict(),
  z.object({ kind: z.literal('dismissed'), revision, reason: z.enum(['escape', 'tab']) }).strict(),
  z.object({ kind: z.literal('toastAction'), id: z.string().min(1).max(64) }).strict(),
  z.object({ kind: z.literal('toastClosed'), id: z.string().min(1).max(64) }).strict(),
  z.object({ kind: z.literal('findAction'), control: FindControlSchema }).strict()
])

/** `browser-tab:selectLabel` (send): the label text over the tab's page, or `null` for none. */
export const SelectLabelRequestSchema = z
  .object({ tabId: z.string().min(1).max(128), text: selectLabelText.nullable() })
  .strict()

export type MenuItemModel = z.infer<typeof MenuItemModelSchema>
export type MenuModel = z.infer<typeof MenuModelSchema>
export type MenuAnchor = z.infer<typeof MenuAnchorSchema>
export type LayerRect = z.infer<typeof LayerRectSchema>
export type Viewport = z.infer<typeof ViewportSchema>
export type MenuOpenRequest = z.infer<typeof MenuOpenRequestSchema>
export type MenuUpdateRequest = z.infer<typeof MenuUpdateRequestSchema>
export type MenuCloseRequest = z.infer<typeof MenuCloseRequestSchema>
export type ToastModelItem = z.infer<typeof ToastModelItemSchema>
export type ToastModel = z.infer<typeof ToastModelSchema>
export type ToastPlacement = z.infer<typeof ToastPlacementSchema>
export type ToastsRequest = z.infer<typeof ToastsRequestSchema>
export type FindControl = z.infer<typeof FindControlSchema>
export type FindModel = z.infer<typeof FindModelSchema>
export type FindToggle = z.infer<typeof FindToggleSchema>
export type FindRequest = z.infer<typeof FindRequestSchema>
export type MenuLayerStatus = z.infer<typeof MenuLayerStatusSchema>
export type DismissReason = z.infer<typeof DismissReasonSchema>
export type MenuLayerEvent = z.infer<typeof MenuLayerEventSchema>
export type LabelModel = z.infer<typeof LabelModelSchema>
export type LayerModelMessage = z.infer<typeof LayerModelMessageSchema>
export type LayerReport = z.infer<typeof LayerReportSchema>
export type SelectLabelRequest = z.infer<typeof SelectLabelRequestSchema>
/** Which layer surface a page draws. */
export type LayerSurface = LayerModelMessage['surface']

/** The main window's bridge (`window.api.menuLayer`, `src/preload/menuLayerBridge.ts`). */
export interface MenuLayerBridge {
  open(request: MenuOpenRequest): void
  update(request: MenuUpdateRequest): void
  close(request: MenuCloseRequest): void
  toasts(request: ToastsRequest): void
  /** Draw the find bar's pointer copy over the page, or hide it (`model: null`). */
  find(request: FindRequest): void
  status(): Promise<MenuLayerStatus>
  /** Returns the unsubscribe. */
  onEvent(listener: (event: MenuLayerEvent) => void): () => void
}
