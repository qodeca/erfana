// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Where the toast stack is drawn, and the toast layer kept in step (#530
 * plan slice 12 step 9; QG M2, M3).
 *
 * The stack stays bottom left, always. Measured before paint whenever the
 * stack, a native view or the window changes (`position: fixed`, so a window
 * resize moves it without a resize of its own box):
 *
 * - **`layer`** – the stack crosses a live page and the toast layer is ready:
 *   the stack's data-only model goes to the toast layer with the stack's
 *   bottom-left corner, and the layer draws it there, above the page. The
 *   DOM stack stays in place as the keyboard and screen-reader copy, drawn
 *   invisible (`toast-container--layered`): the layer view covers its rect,
 *   so pointers reach the layer copy.
 * - **`occluded`** – no layer: a `toast` occluder WITH the stack's rect, so
 *   only the view under it shows its still picture (slice 3).
 * - **`dom`** – as always.
 *
 * While keyboard focus is inside the DOM stack, the layer is not used: the
 * focused copy must be the visible one (a focus ring on an invisible toast
 * helps no one), so the stack is occluded for that time instead.
 *
 * The layer's action and close come back here and run in this window.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { ToastModel } from '../../../../shared/ipc/menu-layer-schema'
import { useLatestRef } from '../../hooks/useLatestRef'
import { useOccluder } from '../../hooks/useOccluder'
import { menuLayerGateway } from '../../services/menuLayer/menuLayerGateway'
import { ensureMenuLayerStatus, useMenuLayerStatus } from '../../services/menuLayer/menuLayerStatus'
import { nativeViewGeometry } from '../../services/nativeViews/nativeViewGeometry'
import type { OccluderRect } from '../../stores/useOverlayOccluderStore'
import type { Toast } from './ToastContext'
import { toastRoute, type ToastRoute } from './toastPlacement'

/** The toast stack as the layer's data-only model. */
export function toToastModel(toasts: readonly Toast[], revision: number): ToastModel {
  return {
    revision,
    toasts: toasts.map(toast => ({
      id: toast.id.slice(0, 64),
      kind: toast.type,
      title: toast.title.slice(0, 200),
      message: toast.message.slice(0, 1000),
      ...(toast.action === undefined ? {} : { actionLabel: toast.action.label.slice(0, 60) }),
      closable: true,
      ...((toast.count ?? 1) > 1 ? { count: Math.min(toast.count ?? 1, 9999) } : {})
    }))
  }
}

/** What the layer asks of the stack. */
export interface ToastLayerActions {
  /** The layer copy's action was clicked: run it and dismiss. */
  readonly action: (id: string) => void
  /** The layer copy's close was clicked. */
  readonly close: (id: string) => void
}

/**
 * Route the stack and keep the layer in step.
 *
 * @param containerRef - The DOM stack (`.toast-container`)
 * @param toasts - The stack, oldest first
 * @param actions - What the layer's clicks do
 * @param focusInside - Keyboard focus is inside the DOM stack
 * @returns Where the stack is drawn now
 */
export function useToastLayer(
  containerRef: RefObject<HTMLElement | null>,
  toasts: readonly Toast[],
  actions: ToastLayerActions,
  focusInside: boolean
): ToastRoute {
  const layerReady = useMenuLayerStatus(s => s.toast) && !focusInside
  const [placed, setPlaced] = useState<{ route: ToastRoute; rect: OccluderRect | null }>({
    route: 'dom',
    rect: null
  })
  const revision = useRef(0)
  const layered = useRef(false)
  const actionsRef = useLatestRef(actions)

  useEffect(() => ensureMenuLayerStatus(), [])

  const recompute = useCallback(() => {
    const el = containerRef.current
    if (el === null || toasts.length === 0) {
      setPlaced({ route: 'dom', rect: null })
      return
    }
    const { left, top, width, height } = el.getBoundingClientRect()
    const rect = { left, top, width, height }
    const route = toastRoute(
      rect,
      nativeViewGeometry.visibleNativeRects().map(view => view.rect),
      layerReady
    )
    setPlaced(before =>
      before.route === route &&
      before.rect !== null &&
      JSON.stringify(before.rect) === JSON.stringify(rect)
        ? before
        : { route, rect }
    )
  }, [containerRef, toasts, layerReady])

  // Before paint whenever the stack changes, so a toast never shows for a frame under a page.
  useLayoutEffect(recompute, [recompute])
  useEffect(() => {
    const unsubscribe = nativeViewGeometry.subscribe(recompute)
    window.addEventListener('resize', recompute)
    return () => {
      unsubscribe()
      window.removeEventListener('resize', recompute)
    }
  }, [recompute])

  // The layer draws the stack while routed there, and nothing once it is not.
  useEffect(() => {
    if (placed.route === 'layer' && placed.rect !== null) {
      layered.current = true
      revision.current += 1
      menuLayerGateway.toasts({
        model: toToastModel(toasts, revision.current),
        placement: { left: placed.rect.left, bottom: placed.rect.top + placed.rect.height },
        viewport: { width: window.innerWidth, height: window.innerHeight }
      })
    } else if (layered.current) {
      layered.current = false
      menuLayerGateway.toasts({ model: null })
    }
  }, [placed, toasts])

  // Hide the layer copy when the stack unmounts.
  useEffect(
    () => () => {
      if (layered.current) menuLayerGateway.toasts({ model: null })
    },
    []
  )

  useEffect(
    () =>
      menuLayerGateway.onEvent(event => {
        if (event.kind === 'toastAction') actionsRef.current.action(event.id)
        else if (event.kind === 'toastClosed') actionsRef.current.close(event.id)
      }),
    [actionsRef]
  )

  // No layer: occlude exactly the stack's rect, never move it.
  useOccluder(
    'toast',
    placed.route === 'occluded',
    placed.route === 'occluded' && placed.rect !== null ? placed.rect : undefined
  )
  return placed.route
}
