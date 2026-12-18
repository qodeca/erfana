// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer's `label` surface (#530 plan slice 12 step 10): the
 * browser's violet Select-mode label, drawn in a mouse-transparent child
 * window over the page (`pickLabelWindow.ts`). Display only – no control, no
 * live region (the tab's polite region is `PickAnnouncer` in the main window),
 * so it is hidden from assistive tech. Its size is reported so the window is
 * exactly as big as the label.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import type { LabelModel } from '../../../shared/ipc/menu-layer-schema'
import { onLayerModel, reportToMain } from './layerApi'

/** Draw `model` and report its size; exported for tests. */
export function LabelSurfaceView({ model, report }: { model: LabelModel; report: typeof reportToMain }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const label = ref.current
    if (label === null) return
    const { width, height } = label.getBoundingClientRect()
    report({ kind: 'size', revision: model.revision, width, height })
  }, [model, report])
  return (
    <div ref={ref} className="erf-brw-select-label erf-menu-layer__label" aria-hidden="true">
      {model.text}
    </div>
  )
}

/** The surface: hears the words, draws the current label. */
export function LabelSurface(): JSX.Element | null {
  const [model, setModel] = useState<LabelModel | null>(null)
  useLayoutEffect(() => {
    return onLayerModel((message) => setModel(message.model as LabelModel | null))
  }, [])
  return model === null ? null : <LabelSurfaceView model={model} report={reportToMain} />
}
