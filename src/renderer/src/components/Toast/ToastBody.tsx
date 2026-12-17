// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What one toast shows – icon, title (with its repeat count), message, at most
 * one action and the close button (Feedback card) – for both places a toast is
 * drawn (#530 plan slice 12 step 9): the main window's toast container
 * (`ToastNotification.tsx`) and the menu layer's toast view
 * (`menuLayer/ToastSurface.tsx`), so the two can never look different.
 */
import type { MouseEvent } from 'react'
import { AlertCircle, CheckCircle, Info, X, XCircle } from 'lucide-react'
import { TEST_IDS } from '../../constants/testids'

const ICON_MAP = {
  success: CheckCircle,
  error: XCircle,
  warning: AlertCircle,
  info: Info
}

/** The fields a toast shows. */
export interface ToastBodyFields {
  readonly type: 'success' | 'error' | 'warning' | 'info'
  readonly title: string
  readonly message: string
  readonly count?: number
  readonly actionLabel?: string
}

export interface ToastBodyProps {
  readonly toast: ToastBodyFields
  readonly onAction: () => void
  readonly onClose: () => void
  /** The layer copy: buttons out of the Tab order and never focused by a press (QG SEC-6, M3). */
  readonly pointerOnly?: boolean
}

/** A press that must not move focus (the layer's buttons). */
function keepFocus(event: MouseEvent): void {
  event.preventDefault()
}

/**
 * Renders the inside of one toast.
 *
 * @param props - {@link ToastBodyProps}
 */
export function ToastBody({ toast, onAction, onClose, pointerOnly = false }: ToastBodyProps): JSX.Element {
  const Icon = ICON_MAP[toast.type]
  const buttonProps = pointerOnly ? { tabIndex: -1, onMouseDown: keepFocus } : {}
  return (
    <>
      <div className="toast-icon">
        <Icon size={20} strokeWidth={2} />
      </div>
      <div className="toast-content">
        <div className="toast-title">
          {toast.title}
          {/* Repeats merge into one toast (toastStack.ts). The count is not re-announced: the live region already read this message once. */}
          {(toast.count ?? 1) > 1 && (
            <span className="toast-count" data-testid={TEST_IDS.TOAST_COUNT}>
              ×{toast.count}
            </span>
          )}
        </div>
        <div className="toast-message" data-testid={TEST_IDS.TOAST_MESSAGE}>
          {toast.message}
        </div>
        {toast.actionLabel !== undefined && (
          <button className="toast-action" onClick={onAction} data-testid={TEST_IDS.TOAST_BTN_ACTION} {...buttonProps}>
            {toast.actionLabel}
          </button>
        )}
      </div>
      <button className="toast-close" onClick={onClose} aria-label="Close" data-testid={TEST_IDS.TOAST_BTN_DISMISS} {...buttonProps}>
        <X size={16} strokeWidth={2} />
      </button>
    </>
  )
}
