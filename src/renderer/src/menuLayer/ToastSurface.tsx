// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer's `toast` surface (#530 plan slice 12 step 9; QG M2, M3,
 * SEC-6): the toast stack drawn above a live page, at the main window's
 * bottom-left corner. It is the POINTER copy only: `aria-hidden`, its buttons
 * out of the Tab order and never focused by a press – the main window keeps
 * the live regions and a keyboard-reachable copy of every toast, so nothing
 * is announced twice. A click on an action or a close reports it; the main
 * window runs it.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import type { ToastModel } from '../../../shared/ipc/menu-layer-schema'
import { ToastBody } from '../components/Toast/ToastBody'
import { onLayerModel, reportToMain } from './layerApi'

/** Draw `model` and report its size; exported for tests. */
export function ToastSurfaceView({ model, report }: { model: ToastModel; report: typeof reportToMain }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const stack = ref.current
    if (stack === null) return
    const { width, height } = stack.getBoundingClientRect()
    report({ kind: 'size', revision: model.revision, width, height })
  }, [model, report])
  return (
    <div ref={ref} className="toast-container erf-menu-layer__toasts" aria-hidden="true">
      {model.toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`} data-toast-id={toast.id}>
          <ToastBody
            toast={{ type: toast.kind, title: toast.title, message: toast.message, count: toast.count, actionLabel: toast.actionLabel }}
            onAction={() => report({ kind: 'toastAction', id: toast.id })}
            onClose={() => report({ kind: 'toastClosed', id: toast.id })}
            pointerOnly
          />
        </div>
      ))}
    </div>
  )
}

/** The surface: hears the models, draws the current stack. */
export function ToastSurface(): JSX.Element | null {
  const [model, setModel] = useState<ToastModel | null>(null)
  useLayoutEffect(() => {
    return onLayerModel((message) => setModel(message.model as ToastModel | null))
  }, [])
  return model === null ? null : <ToastSurfaceView model={model} report={reportToMain} />
}
