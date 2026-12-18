// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The main window's menu-layer channels (#530 plan slice 12 step 6, QG
 * SEC-5): `menu-layer:open`, `update`, `close`, `toasts`, `find` (send) and `status`
 * (invoke). Registered through `registry.ts` (identity, top-level frame,
 * renderer URL, the window kind's allow-list), and then, in each handler:
 *
 * 1. the exact-URL {@link isTrustedSender} again;
 * 2. the sender's window kind must be `main` – an overlay or a popup host
 *    never drives the layer;
 * 3. the payload must parse with its strict schema;
 * 4. the layer is the SENDER's window's own – resolved from the sender, never
 *    from the payload.
 *
 * A refusal is logged without the payload and does nothing; no handler
 * throws. The layer views' own channels are frame-scoped (`layerView.ts`)
 * and never come here.
 */
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { MENU_LAYER_CHANNELS } from '../../shared/ipc/menu-layer-channels'
import {
  MenuCloseRequestSchema,
  MenuOpenRequestSchema,
  MenuUpdateRequestSchema,
  FindRequestSchema,
  ToastsRequestSchema,
  type MenuLayerStatus
} from '../../shared/ipc/menu-layer-schema'
import { logger } from '../services/LoggingService'
import type { FindLayer } from '../services/menuLayer/FindLayer'
import type { MenuLayerHost } from '../services/menuLayer/MenuLayerHost'
import { appWebContentsKind, type AppWebContentsLike } from './appWebContents'
import { registerHandle, registerOn } from './registry'
import { isTrustedSender as defaultIsTrustedSender } from './senderValidation'

type LayerEvent = IpcMainEvent | IpcMainInvokeEvent

/** The parts of a zod schema the handlers use. */
interface Parser<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false }
}

export interface MenuLayerHandlerDeps {
  /** The menu layer of the sender's window, or `null` (no layer on this platform, or no window). */
  readonly hostOf: (event: LayerEvent) => MenuLayerHost | null
  /** The find layer of the sender's window, or `null`; resolved from the sender like {@link hostOf}. */
  readonly findOf?: (event: LayerEvent) => Pick<FindLayer, 'set'> | null
  readonly isTrustedSender?: (event: LayerEvent) => boolean
}

/** What `status` answers when the sender is refused or has no layer. */
const NO_LAYER: MenuLayerStatus = { menu: false, toast: false, label: false }

const C = MENU_LAYER_CHANNELS

/** Every channel registered here. */
export const MENU_LAYER_HANDLER_CHANNELS = [C.OPEN, C.UPDATE, C.CLOSE, C.TOASTS, C.FIND, C.STATUS] as const

/** Register the main window's menu-layer channels. Run once, after ready. */
export function registerMenuLayerHandlers(deps: MenuLayerHandlerDeps): void {
  const isTrusted = deps.isTrustedSender ?? defaultIsTrustedSender

  /** The sender's layer when the sender is a trusted main window, else `null` (logged). */
  function senderHost(channel: string, event: LayerEvent): MenuLayerHost | null {
    if (!isTrusted(event) || appWebContentsKind(event.sender as AppWebContentsLike | undefined) !== 'main') {
      logger.warn('Rejected a menu-layer request from an untrusted sender', { channel })
      return null
    }
    return deps.hostOf(event)
  }

  function accept<T>(channel: string, event: LayerEvent, schema: Parser<T>, arg: unknown): { host: MenuLayerHost; data: T } | null {
    const host = senderHost(channel, event)
    if (host === null) return null
    const parsed = schema.safeParse(arg)
    if (!parsed.success) {
      logger.warn('Rejected a menu-layer request with an invalid payload', { channel })
      return null
    }
    return { host, data: parsed.data }
  }

  /** Run `act`, logging instead of throwing. */
  function guarded(channel: string, act: () => void): void {
    try {
      act()
    } catch (error) {
      logger.warn('Menu-layer request failed', { channel, error: error instanceof Error ? error.message : String(error) })
    }
  }

  registerOn(C.OPEN, (event, arg: unknown) => {
    const accepted = accept(C.OPEN, event, MenuOpenRequestSchema, arg)
    if (accepted !== null) guarded(C.OPEN, () => accepted.host.open(accepted.data))
  })
  registerOn(C.UPDATE, (event, arg: unknown) => {
    const accepted = accept(C.UPDATE, event, MenuUpdateRequestSchema, arg)
    if (accepted !== null) guarded(C.UPDATE, () => accepted.host.update(accepted.data))
  })
  registerOn(C.CLOSE, (event, arg: unknown) => {
    const accepted = accept(C.CLOSE, event, MenuCloseRequestSchema, arg)
    if (accepted !== null) guarded(C.CLOSE, () => accepted.host.close(accepted.data.surfaceId))
  })
  registerOn(C.TOASTS, (event, arg: unknown) => {
    const accepted = accept(C.TOASTS, event, ToastsRequestSchema, arg)
    if (accepted !== null) guarded(C.TOASTS, () => accepted.host.setToasts(accepted.data))
  })
  registerOn(C.FIND, (event, arg: unknown) => {
    const accepted = accept(C.FIND, event, FindRequestSchema, arg)
    if (accepted !== null) guarded(C.FIND, () => deps.findOf?.(event)?.set(accepted.data))
  })
  registerHandle(C.STATUS, (event): MenuLayerStatus => {
    const host = senderHost(C.STATUS, event)
    try {
      return host?.status() ?? NO_LAYER
    } catch {
      return NO_LAYER
    }
  })
}
