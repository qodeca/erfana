// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react'
import { useToast, Toast } from './ToastContext'
import { TEST_IDS } from '../../constants/testids'
import { useToastDwellTimer } from './toastDwell'
import { ToastBody } from './ToastBody'
import { useToastLayer } from './useToastLayer'
import { useLatestRef } from '../../hooks/useLatestRef'
import './Toast.css'

export function ToastNotification() {
  const { toasts, removeToast } = useToast()

  // Every toast shows in one place, the bottom-left corner (#530; owner, 2026-12-13). A live page runs in a native
  // view the OS paints ABOVE all DOM, so where the stack crosses one it is drawn in the menu layer, above the page;
  // without the layer it occludes exactly its rect, so the page under it shows its still picture. It is never moved
  // and never left under a live page – see `useToastLayer.ts` and `toastPlacement.ts`.
  const containerRef = useRef<HTMLDivElement>(null)
  const toastsRef = useLatestRef(toasts)
  const [focusInside, setFocusInside] = useState(false)
  const route = useToastLayer(
    containerRef,
    toasts,
    {
      action: id => {
        const toast = toastsRef.current.find(candidate => candidate.id === id)
        if (toast === undefined) return
        toast.action?.onClick()
        removeToast(id)
      },
      close: id => removeToast(id)
    },
    focusInside
  )
  // A focused toast that leaves takes focus with it – handed back during the commit, or dropped on <body> – and the
  // stack's onBlur does not hear it. Without this check the stack counted as focused after the dismissal and stayed
  // occluded, swapping a live page under it for its still picture until the last toast went (#530).
  useLayoutEffect(() => {
    if (focusInside && !(containerRef.current?.contains(document.activeElement) ?? false)) setFocusInside(false)
  }, [toasts, focusInside])

  return (
    <div
      ref={containerRef}
      // Drawn in the menu layer: this stack stays in place as the keyboard copy, invisible.
      className={
        route === 'layer' ? 'toast-container toast-container--layered' : 'toast-container'
      }
      data-testid={TEST_IDS.TOAST_CONTAINER}
      data-route={route}
      onFocus={() => setFocusInside(true)}
      onBlur={event => {
        if (!(
          event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
        ))
          setFocusInside(false)
      }}
    >
      {toasts.map(toast => (
        <ToastItem key={toast.id} toast={toast} onClose={() => removeToast(toast.id)} />
      ))}
    </div>
  )
}

function ToastItem({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null)
  // `duration` was already resolved by the provider (errors persist, warnings
  // are floored). The countdown pauses while the pointer or focus is on the
  // toast, so a reader is never cut off mid-sentence (WCAG 2.2.1).
  const {
    paused,
    onFocus: pauseOnFocus,
    ...dwellHandlers
  } = useToastDwellTimer(toast.duration ?? 0, onClose, rootRef)

  // Where focus was before it entered the toast, so a dismissal hands it back
  // instead of dropping it on <body>. Recorded on ENTRY only; moving between
  // the toast's own buttons keeps the original. (Ported from #340.)
  const returnFocusTo = useRef<HTMLElement | null>(null)
  const handleFocus = (event: FocusEvent<HTMLDivElement>): void => {
    const from = event.relatedTarget
    if (!(from instanceof Node && event.currentTarget.contains(from))) {
      returnFocusTo.current = from instanceof HTMLElement ? from : null
    }
    pauseOnFocus()
  }

  // Focus goes back when the toast LEAVES, however it leaves: the Close button,
  // the action, Escape, a `removeToast` call elsewhere, or the sticky cap in
  // `toastStack.ts`. Doing it in the unmount cleanup covers every one of those.
  // A layout-effect cleanup runs while the toast is still in the DOM, so it can
  // still see whether focus is inside it. Focus moves only if it was inside the
  // toast (a mouse click on Close focuses Close first) and the element it came
  // from still exists.
  useLayoutEffect(() => {
    const root = rootRef.current
    return () => {
      const back = returnFocusTo.current
      if (root?.contains(document.activeElement) && back?.isConnected) back.focus()
    }
  }, [])

  const dismissRef = useRef<() => void>(() => {})
  const dismiss = (): void => {
    onClose()
  }
  useLayoutEffect(() => {
    dismissRef.current = dismiss
  })

  // Escape on a focused toast closes the toast and nothing else. The dialogs
  // and menus take Escape in ONE capture-phase listener on `document`
  // (overlayStack.ts), which runs before any handler on this element could, so
  // a React onKeyDown with stopPropagation would be too late: the dialog
  // underneath would close too (finding [28]). A capture listener on `window`
  // runs first, and stopping the event there keeps it from the document.
  // Toasts are not modal, so they are deliberately not on the overlay stack.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.repeat) return
      const root = rootRef.current
      if (!root || !(event.target instanceof Node) || !root.contains(event.target)) return
      event.stopPropagation()
      event.preventDefault()
      dismissRef.current()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [])

  // An ACTIONABLE toast (e.g. approve a blocked host) is a labelled `group`, so
  // its action button is named by the toast it belongs to.
  return (
    <div
      ref={rootRef}
      className={`toast toast-${toast.type}`}
      data-testid={`${TEST_IDS.TOAST}-${toast.type}`}
      data-toast-id={toast.id}
      data-paused={paused ? 'true' : undefined}
      {...dwellHandlers}
      onFocus={handleFocus}
      role={toast.action ? 'group' : undefined}
      aria-label={toast.action ? toast.title : undefined}
    >
      <ToastBody
        toast={{
          type: toast.type,
          title: toast.title,
          message: toast.message,
          count: toast.count,
          actionLabel: toast.action?.label
        }}
        onAction={() => {
          // Run the action, then dismiss — an actionable toast is manual-dismiss (duration 0), so it does not clear on its own.
          toast.action?.onClick()
          dismiss()
        }}
        onClose={dismiss}
      />
    </div>
  )
}
