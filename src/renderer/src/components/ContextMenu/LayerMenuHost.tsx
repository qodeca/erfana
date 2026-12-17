// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A {@link ContextMenu} drawn in the window's menu layer, above a live page
 * (#530 plan slice 12 steps 4, 7 and 12; design D14). It renders NOTHING in
 * the DOM and registers no occluder, so the page under the menu stays on
 * screen and live.
 *
 * It sends the data-only model (`menuModel.ts`) with the menu's anchor and the
 * window's size; main lays it out in the hidden layer, places it with the
 * same function the DOM host uses and shows it. Then:
 *
 * - **chosen** – main has already given the main window the keys back (QG
 *   A9), so the item's action runs here exactly as in the DOM host: focus
 *   back to the opener first, the action, `onClose` – or, with `onChosen`,
 *   the action and `onChosen`, focus the caller's.
 * - **dismissed** by Escape or Tab – focus back to the opener, `onClose`; by a
 *   click elsewhere or the window losing focus – `onClose` (focus went where
 *   the click put it); `replaced` – `onClose`. Each passes the reason, so an
 *   opener can tell a press on itself from Escape (`useOpenerPress`).
 * - **failed** (the layer could not lay it out or show it), or no answer in
 *   {@link LAYER_ANSWER_TIMEOUT_MS} – `onFallback`: the DOM host takes over
 *   with the still picture, so the menu is never lost.
 *
 * Items rebuilt while open go as a new revision; the unmount closes it.
 *
 * A `chosen` this host drops (for an older revision, or an item that is no
 * longer choosable) is answered with the current items as a new revision:
 * main gave the window the keys before it forwarded the choice, and an update
 * after a choice is what hands them back to the layer – without it the menu
 * would stay open with no key reaching it, Escape included (QG-8 #1).
 */
import { useEffect, useId, useMemo, useRef } from 'react'
import { useLatestRef } from '../../hooks/useLatestRef'
import type { MenuAnchor } from '../../../../shared/ipc/menu-layer-schema'
import type { ContextMenuProps } from './contextMenuTypes'
import { useMenuOpener } from './DomMenuHost'
import { useMenuHostSources } from './MenuHostContext'
import { toMenuModel } from './menuModel'
import { anchorOfElement } from './placeUnderAnchor'
import { markLayerMenu } from '../../services/menuLayer/layerMenuOpen'

/** Longest wait for main's first answer (`shown` or `dismissed`) before the DOM host takes over. */
export const LAYER_ANSWER_TIMEOUT_MS = 1000

/** Props: the menu's, plus the way back to the DOM host. */
export interface LayerMenuHostProps extends ContextMenuProps {
  /** The layer could not draw the menu: draw it in the DOM instead. */
  readonly onFallback: () => void
}

/** The menu's anchor, as the layer reads it. */
export function menuAnchor(props: Pick<ContextMenuProps, 'x' | 'y' | 'anchorElement' | 'anchorAlign'>): MenuAnchor {
  if (props.anchorElement) return anchorOfElement(props.anchorElement, props.anchorAlign ?? 'end')
  return { kind: 'point', x: props.x ?? 0, y: props.y ?? 0 }
}

/**
 * Drives one menu in the layer.
 *
 * @param props - {@link LayerMenuHostProps}
 * @returns Nothing: the layer draws the menu
 */
export function LayerMenuHost(props: LayerMenuHostProps): null {
  const { items, ariaLabel, initialFocus = 'first', dismissible = true, containerTestId } = props
  const sources = useMenuHostSources()
  const surfaceId = `menu-${useId().replace(/[^\w-]/g, '')}`
  const opener = useMenuOpener(props.anchorElement)
  const latest = useLatestRef(props)
  const revision = useRef(0)
  const answered = useRef(false)
  const model = useMemo(
    () => toMenuModel(items, { revision: 0, ariaLabel, initialFocus, dismissible, containerTestId }),
    [items, ariaLabel, initialFocus, dismissible, containerTestId]
  )
  const openedRef = useRef(false)
  /** The items last sent, so a parent re-render with equal items sends nothing (each update re-arms the pointer guard). */
  const lastSent = useRef<string | null>(null)
  /** The model last sent, re-sent as a new revision when a `chosen` is dropped. */
  const sentModel = useRef<NonNullable<typeof model> | null>(null)

  // Open once; close on unmount. Events are heard from before the open, so no answer is missed.
  useEffect(() => {
    const restoreFocus = (): void => {
      if (opener?.isConnected) opener.focus()
    }
    const handKeysBack = (): void => {
      if (sentModel.current === null) return
      revision.current += 1
      sources.gateway.update({ surfaceId, menu: { ...sentModel.current, revision: revision.current } })
    }
    const unsubscribe = sources.gateway.onEvent((event) => {
      if (!('surfaceId' in event) || event.surfaceId !== surfaceId) return
      answered.current = true
      const now = latest.current
      if (event.kind === 'chosen') {
        const item = event.revision === revision.current ? now.items[event.index] : undefined
        if (item === undefined || item.separator === true || item.disabled === true) {
          handKeysBack()
          return
        }
        if (now.onChosen) {
          item.action()
          now.onChosen(item)
          return
        }
        restoreFocus()
        item.action()
        now.onClose()
        return
      }
      if (event.kind !== 'dismissed') return
      markLayerMenu(surfaceId, false)
      if (event.reason === 'failed') {
        now.onFallback()
        return
      }
      if (event.reason === 'escape' || event.reason === 'tab') restoreFocus()
      now.onClose(event.reason)
    })
    const timer = setTimeout(() => {
      if (answered.current) return
      markLayerMenu(surfaceId, false)
      latest.current.onFallback()
    }, LAYER_ANSWER_TIMEOUT_MS)
    return () => {
      clearTimeout(timer)
      unsubscribe()
      if (openedRef.current) sources.gateway.close({ surfaceId })
      markLayerMenu(surfaceId, false)
      // A remount (React's development double run) opens it again.
      openedRef.current = false
      lastSent.current = null
      sentModel.current = null
    }
  }, [sources, surfaceId, opener, latest])

  // The first model opens the menu; every later one is a new revision of it.
  useEffect(() => {
    if (model === null) {
      latest.current.onFallback()
      return
    }
    const key = JSON.stringify(model)
    if (key === lastSent.current) return
    lastSent.current = key
    sentModel.current = model
    if (!openedRef.current) {
      openedRef.current = true
      // Before main focuses the layer: the main window's blur that follows is the layer taking the keys.
      markLayerMenu(surfaceId, true)
      sources.gateway.open({
        surfaceId,
        menu: { ...model, revision: revision.current },
        anchor: menuAnchor(latest.current),
        viewport: { width: window.innerWidth, height: window.innerHeight }
      })
      return
    }
    revision.current += 1
    sources.gateway.update({ surfaceId, menu: { ...model, revision: revision.current } })
  }, [model, sources, surfaceId, latest])

  return null
}
