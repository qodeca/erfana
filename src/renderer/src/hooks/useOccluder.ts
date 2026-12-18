// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * useOccluder hook (Issue #74, work item 62).
 *
 * Registers an overlay against {@link useOverlayOccluderStore} while it is on
 * screen and releases it when it hides or unmounts. The store's boolean
 * (`isOccluded`) drives whether the preview `WebContentsView` hides behind a
 * still frame (design §1.8).
 *
 * This is the producer used by the standalone overlays the design lists —
 * `SettingsOverlay`, `ToastContext`, the shared `ContextMenu`, and the
 * image-viewer full-screen overlay (items 64, 66, 67), and by `BaseDialog`
 * (item 63, §1.8 NEW-10). `BaseDialog` additionally registers on the dialog
 * stack from its `isOpen` effect, because it needs the raw stack length for
 * z-index ordering, not a boolean.
 */

import { useEffect, useRef } from 'react'
import {
  useOverlayOccluderStore,
  type OccluderId,
  type OccluderKind,
  type OccluderRect
} from '../stores/useOverlayOccluderStore'

/**
 * Registers an occluder of `kind` while `active` is `true`.
 *
 * Adds an entry to the store when `active` becomes `true` and releases it when
 * `active` becomes `false`, when `kind` changes, or on unmount. The effects
 * read the store via `getState()` so they never re-subscribe the component to
 * store updates — a producer must not re-render on its own push.
 *
 * With `rect`, the occluder covers only that area (#530 slice 3): the
 * native-view guard hides just the views it overlaps. A changed rect moves the
 * entry in place (no release, so no hide/show flap). Without `rect` it covers
 * the whole window, as every occluder did before.
 *
 * @param kind - The overlay class this component represents.
 * @param active - Whether the overlay is currently shown.
 * @param rect - Where it covers, viewport-relative CSS px; omit for the whole window.
 *
 * @example Guard a full-screen overlay
 * ```tsx
 * function ImageOverlay({ open }: { open: boolean }) {
 *   useOccluder('overlay', open)
 *   return open ? <div className="overlay" /> : null
 * }
 * ```
 */
export function useOccluder(kind: OccluderKind, active: boolean, rect?: OccluderRect): void {
  const idRef = useRef<OccluderId | null>(null)

  useEffect(() => {
    // Nothing to register while inactive; the cleanup of the previous active
    // run (if any) already released it.
    if (!active) return

    const { register, release } = useOverlayOccluderStore.getState()
    const id = register(kind)
    idRef.current = id

    // Released on: active flips false, kind changes, or the component unmounts.
    return () => {
      release(id)
      if (idRef.current === id) idRef.current = null
    }
  }, [kind, active])

  // Declared after the registration so, on activation, the entry exists when
  // this runs; both run in one commit, so the store's microtask flush
  // publishes the entry once, already carrying its rect.
  const hasRect = rect !== undefined
  const left = rect?.left ?? 0
  const top = rect?.top ?? 0
  const width = rect?.width ?? 0
  const height = rect?.height ?? 0
  useEffect(() => {
    if (idRef.current === null) return
    useOverlayOccluderStore.getState().setRect(idRef.current, hasRect ? { left, top, width, height } : null)
  }, [kind, active, hasRect, left, top, width, height])
}
