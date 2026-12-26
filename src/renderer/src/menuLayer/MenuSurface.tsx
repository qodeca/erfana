// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer's `menu` surface (#530 plan slice 12 steps 3 and 7): the
 * shared `MenuList` drawn from main's data-only model, with the same keyboard
 * contract as the DOM host. Every model is laid out at once and its size
 * reported for its revision (two-phase open, QG M4) – measured immediately,
 * since frame callbacks do not run in a hidden view on Linux (plan addendum).
 *
 * Escape and Tab report a dismissal; an item reports its index. The actions
 * run in the main window, never here.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MenuModel } from '../../../shared/ipc/menu-layer-schema'
import { MenuList } from '../components/ContextMenu/MenuList'
import { modelEntries } from './modelEntries'
import { onLayerModel, reportToMain } from './layerApi'

/** The open menu: its model and which open it belongs to (a new open starts its focus afresh). */
interface Shown {
  readonly model: MenuModel
  readonly open: number
}

/** Draw `model` and report its size; exported for the parity test. */
export function MenuSurfaceView({ model, report }: { model: MenuModel; report: typeof reportToMain }): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null)
  const attach = useCallback((element: HTMLDivElement | null) => void (ref.current = element), [])
  const entries = useMemo(() => modelEntries(model), [model])
  useLayoutEffect(() => {
    const menu = ref.current
    if (menu === null) return
    const { width, height } = menu.getBoundingClientRect()
    report({ kind: 'size', revision: model.revision, width, height })
  }, [model, report])
  return (
    <MenuList
      items={entries}
      ariaLabel={model.ariaLabel}
      initialFocus={model.initialFocus}
      onActivate={(index) => report({ kind: 'chosen', revision: model.revision, index })}
      onTab={() => report({ kind: 'dismissed', revision: model.revision, reason: 'tab' })}
      onEscape={() => report({ kind: 'dismissed', revision: model.revision, reason: 'escape' })}
      dismissible={model.dismissible.esc}
      menuRef={attach}
      containerTestId={model.containerTestId}
      className="erf-menu-layer__menu"
    />
  )
}

/** The surface: hears the models, draws the current one. */
export function MenuSurface(): JSX.Element | null {
  const [shown, setShown] = useState<Shown | null>(null)
  useLayoutEffect(() => {
    let opens = 0
    return onLayerModel((message) => {
      const model = message.model as MenuModel | null
      setShown((before) => (model === null ? null : { model, open: before === null ? ++opens : before.open }))
    })
  }, [])
  if (shown === null) return null
  return <MenuSurfaceView key={shown.open} model={shown.model} report={reportToMain} />
}
