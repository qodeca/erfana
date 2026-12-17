// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The menu layer's `find` surface (owner UAT, 2026-12-16): a browser tab's
 * find bar drawn above its live page – the previews' search bar
 * (`Search/SearchBar.css`), floating at the page's top-right corner.
 *
 * It is the POINTER copy only, as the toast surface is: `aria-hidden`,
 * nothing in the Tab order, nothing focused by a press. The field here is a
 * drawing of the main window's own field – its text, selection and caret
 * come in the model – and the main window keeps the keyboard, the live
 * region and every action. A press reports which control was pressed; the
 * main window runs it.
 */
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import type { FindControl, FindModel } from '../../../shared/ipc/menu-layer-schema'
import { onLayerModel, reportToMain } from './layerApi'

const ICON = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const

/** The ring class for the control the main window's keyboard focus is on. */
function ring(model: FindModel, control: FindControl): string {
  return model.focus === control ? ' erf-menu-layer__find-focus' : ''
}

/** A press must not move DOM focus into this page. */
function keepFocus(event: MouseEvent): void {
  event.preventDefault()
}

/** The field's text with its selection or caret, or the placeholder while it is empty. */
function FieldText({ model }: { model: FindModel }): JSX.Element {
  const caretRef = useRef<HTMLSpanElement>(null)
  const start = Math.min(model.selection[0], model.selection[1], model.text.length)
  const end = Math.min(Math.max(model.selection[0], model.selection[1]), model.text.length)
  const focused = model.focus === 'field'
  // A long text scrolls in the window's field; here the caret is kept in view the same way.
  useLayoutEffect(() => {
    caretRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [model.text, start, end, focused])
  const caret = focused && start === end ? <span ref={caretRef} className="erf-menu-layer__find-caret" /> : null
  if (model.text === '') {
    return (
      <>
        {caret}
        <span className="erf-menu-layer__find-placeholder">{model.placeholder}</span>
      </>
    )
  }
  return (
    <>
      {model.text.slice(0, start)}
      {caret}
      {start < end && (
        <span ref={caretRef} className={focused ? 'erf-menu-layer__find-selected' : undefined}>
          {model.text.slice(start, end)}
        </span>
      )}
      {model.text.slice(end)}
    </>
  )
}

/** Draw `model` and report its size; exported for tests. */
export function FindSurfaceView({ model, report }: { model: FindModel; report: typeof reportToMain }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = ref.current
    if (bar === null) return
    const { width, height } = bar.getBoundingClientRect()
    report({ kind: 'size', revision: model.revision, width, height })
  }, [model, report])
  const press = (control: FindControl) => (): void => report({ kind: 'findAction', control })
  const step = (control: 'previous' | 'next') => (): void => {
    if (model.canStep) report({ kind: 'findAction', control })
  }
  const blocked = model.canStep ? undefined : true
  return (
    <div ref={ref} className="search-bar erf-menu-layer__find" aria-hidden="true">
      <div
        className={`search-input erf-menu-layer__find-field${ring(model, 'field')}`}
        data-find-control="field"
        onMouseDown={(event) => {
          keepFocus(event)
          press('field')()
        }}
      >
        <FieldText model={model} />
      </div>
      {model.toggles.length > 0 && (
        <div className="search-toggles">
          {model.toggles.map((toggle) => (
            <button
              key={toggle.control}
              type="button"
              tabIndex={-1}
              className={`search-toggle-btn${toggle.active ? ' active' : ''}${ring(model, toggle.control)}`}
              data-find-control={toggle.control}
              disabled={toggle.disabled}
              onMouseDown={keepFocus}
              onClick={press(toggle.control)}
            >
              {toggle.label}
            </button>
          ))}
        </div>
      )}
      <span className={`search-match-count${model.toggles.length > 0 ? '' : ' erf-menu-layer__find-count'}`}>{model.count}</span>
      <div className="search-navigation">
        <button
          type="button"
          tabIndex={-1}
          className={`search-nav-btn${ring(model, 'previous')}`}
          data-find-control="previous"
          aria-disabled={blocked}
          onMouseDown={keepFocus}
          onClick={step('previous')}
        >
          <ChevronUp {...ICON} />
        </button>
        <button
          type="button"
          tabIndex={-1}
          className={`search-nav-btn${ring(model, 'next')}`}
          data-find-control="next"
          aria-disabled={blocked}
          onMouseDown={keepFocus}
          onClick={step('next')}
        >
          <ChevronDown {...ICON} />
        </button>
      </div>
      <button
        type="button"
        tabIndex={-1}
        className={`search-close-btn${ring(model, 'close')}`}
        data-find-control="close"
        onMouseDown={keepFocus}
        onClick={press('close')}
      >
        <X {...ICON} />
      </button>
    </div>
  )
}

/** The surface: hears the models, draws the current bar. */
export function FindSurface(): JSX.Element | null {
  const [model, setModel] = useState<FindModel | null>(null)
  useLayoutEffect(() => {
    return onLayerModel((message) => setModel(message.model as FindModel | null))
  }, [])
  return model === null ? null : <FindSurfaceView model={model} report={reportToMain} />
}
