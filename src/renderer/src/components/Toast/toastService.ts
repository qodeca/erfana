// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { ToastAction } from './ToastContext'

export type GlobalToastPayload = {
  title: string
  message: string
  type: 'info' | 'success' | 'error' | 'warning'
  duration?: number
  /**
   * Optional action button (Issue #74, UX-001). A toast carrying an `action`
   * is forced to `duration: 0` by {@link ToastProvider}, so it stays until the
   * user acts or dismisses. The callback is invoked in-process (the CustomEvent
   * detail is never serialised), so passing a function here is safe.
   */
  action?: ToastAction
  /** What the toast is about, so {@link dismissGlobalToasts} can take it away once that is solved. */
  topic?: string
}

const TOAST_EVENT = 'app:toast'
const TOAST_DISMISS_EVENT = 'app:toast-dismiss'

export function showGlobalToast(payload: GlobalToastPayload) {
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: payload }))
}

/**
 * Take away every toast raised with this `topic`, because what it reported is
 * solved: "Save failed" goes when that file is saved. No-op when none shows.
 */
export function dismissGlobalToasts(topic: string): void {
  window.dispatchEvent(new CustomEvent<string>(TOAST_DISMISS_EVENT, { detail: topic }))
}

/** Hear {@link dismissGlobalToasts}; returns the unsubscribe. */
export function subscribeToastDismissals(handler: (topic: string) => void): () => void {
  const listener = (e: Event): void => handler((e as CustomEvent<string>).detail)
  window.addEventListener(TOAST_DISMISS_EVENT, listener)
  return () => window.removeEventListener(TOAST_DISMISS_EVENT, listener)
}

export function subscribeGlobalToasts(handler: (p: GlobalToastPayload) => void) {
  const listener = (e: Event) => {
    const ce = e as CustomEvent<GlobalToastPayload>
    handler(ce.detail)
  }
  window.addEventListener(TOAST_EVENT, listener as EventListener)
  return () => window.removeEventListener(TOAST_EVENT, listener as EventListener)
}

