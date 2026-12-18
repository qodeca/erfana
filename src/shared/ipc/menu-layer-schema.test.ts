// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer's wire shapes (#530 plan slice 12; QG F13, M3, M4, SEC-5):
 * strict, bounded, data only – a model carries icon names, never markup,
 * and anything unknown is refused whole.
 */
import { describe, expect, it } from 'vitest'
import {
  FindRequestSchema,
  LabelModelSchema,
  LayerModelMessageSchema,
  LayerReportSchema,
  MENU_LAYER_MAX_ITEMS,
  MenuLayerEventSchema,
  MenuModelSchema,
  MenuOpenRequestSchema,
  SelectLabelRequestSchema,
  ToastsRequestSchema,
  type MenuModel
} from './menu-layer-schema'

const MODEL: MenuModel = {
  revision: 0,
  ariaLabel: 'Page width',
  initialFocus: 'first',
  dismissible: { esc: true, outside: true, blur: true },
  items: [
    { label: 'Full width', icon: 'monitor', checked: true, checkKind: 'radio', radioMark: 'check' },
    { label: '', separator: true },
    { label: 'Phone landscape', icon: 'smartphone', iconTurned: true, iconSize: 16 }
  ]
}

describe('menu-layer schema', () => {
  it('accepts a full open request', () => {
    const request = { surfaceId: 'menu-r1', menu: MODEL, anchor: { kind: 'rect', rect: { left: 1, top: 2, width: 3, height: 4 }, align: 'end' }, viewport: { width: 1200, height: 800 } }
    expect(MenuOpenRequestSchema.safeParse(request).success).toBe(true)
  })

  it('refuses an unknown field, markup in place of an icon name, and an unknown icon name (QG F13)', () => {
    expect(MenuModelSchema.safeParse({ ...MODEL, html: '<b>x</b>' }).success).toBe(false)
    expect(MenuModelSchema.safeParse({ ...MODEL, items: [{ label: 'x', icon: '<svg/>' }] }).success).toBe(false)
    expect(MenuModelSchema.safeParse({ ...MODEL, items: [{ label: 'x', icon: 'not-an-icon' }] }).success).toBe(false)
    expect(MenuModelSchema.safeParse({ ...MODEL, items: [{ label: 'x', action: 'run' }] }).success).toBe(false)
  })

  it('bounds the item count at the limit (0, 1, max, max + 1)', () => {
    const item = { label: 'x' }
    for (const count of [0, 1, MENU_LAYER_MAX_ITEMS]) {
      expect(MenuModelSchema.safeParse({ ...MODEL, items: Array.from({ length: count }, () => item) }).success).toBe(true)
    }
    expect(MenuModelSchema.safeParse({ ...MODEL, items: Array.from({ length: MENU_LAYER_MAX_ITEMS + 1 }, () => item) }).success).toBe(false)
  })

  it('takes a toast stack with its corner, or `null` to hide it', () => {
    const model = { revision: 1, toasts: [{ id: 't1', kind: 'warning', title: 'Approve?', message: 'cdn', actionLabel: 'Approve', closable: true }] }
    expect(ToastsRequestSchema.safeParse({ model, placement: { left: 16, bottom: 760 }, viewport: { width: 1200, height: 800 } }).success).toBe(true)
    expect(ToastsRequestSchema.safeParse({ model: null }).success).toBe(true)
    expect(ToastsRequestSchema.safeParse({ model }).success).toBe(false)
  })

  it('a layer page reports only size, chosen, escape / tab, and toast clicks (SEC-5)', () => {
    expect(LayerReportSchema.safeParse({ kind: 'size', revision: 2, width: 180, height: 120 }).success).toBe(true)
    expect(LayerReportSchema.safeParse({ kind: 'chosen', revision: 2, index: 0 }).success).toBe(true)
    expect(LayerReportSchema.safeParse({ kind: 'dismissed', revision: 2, reason: 'escape' }).success).toBe(true)
    // Only main decides 'outside', 'blur', 'replaced' and 'failed'.
    expect(LayerReportSchema.safeParse({ kind: 'dismissed', revision: 2, reason: 'outside' }).success).toBe(false)
    expect(LayerReportSchema.safeParse({ kind: 'chosen', revision: 2, index: MENU_LAYER_MAX_ITEMS }).success).toBe(false)
    expect(LayerReportSchema.safeParse({ kind: 'navigate', url: 'https://example.com' }).success).toBe(false)
  })

  it('a model message names its surface and its model shape', () => {
    expect(LayerModelMessageSchema.safeParse({ surface: 'label', model: { revision: 0, text: 'Select mode' } }).success).toBe(true)
    expect(LayerModelMessageSchema.safeParse({ surface: 'label', model: MODEL }).success).toBe(false)
    expect(LayerModelMessageSchema.safeParse({ surface: 'menu', model: null }).success).toBe(true)
  })

  it('main’s events to the window are closed shapes', () => {
    expect(MenuLayerEventSchema.safeParse({ kind: 'dismissed', surfaceId: 'menu-r1', revision: 0, reason: 'failed' }).success).toBe(true)
    expect(MenuLayerEventSchema.safeParse({ kind: 'status', status: { menu: true, toast: true, label: false } }).success).toBe(true)
    expect(MenuLayerEventSchema.safeParse({ kind: 'dismissed', surfaceId: 'menu-r1', revision: 0, reason: 'other' }).success).toBe(false)
  })

  it('the find bar is data only: a bounded model, a corner, and a press that names a control', () => {
    const model = { revision: 1, text: 'cat', selection: [0, 3], placeholder: 'Search...', toggles: [], count: '1 of 4', canStep: true, focus: 'field' }
    const toggles = [{ control: 'case', label: 'Aa', active: true, disabled: false }, { control: 'word', label: 'ab', active: false, disabled: true }]
    const request = { model, placement: { right: 900, top: 120 }, viewport: { width: 1200, height: 800 } }
    expect(FindRequestSchema.safeParse(request).success).toBe(true)
    expect(FindRequestSchema.safeParse({ model: null }).success).toBe(true)
    expect(FindRequestSchema.safeParse({ ...request, model: { ...model, focus: null } }).success).toBe(true)
    expect(FindRequestSchema.safeParse({ ...request, model: { ...model, toggles, focus: 'word' } }).success).toBe(true)
    expect(FindRequestSchema.safeParse({ ...request, model: { ...model, toggles: [...toggles, toggles[0]] } }).success).toBe(false)
    expect(FindRequestSchema.safeParse({ ...request, model: { ...model, toggles: [{ ...toggles[0], control: 'close' }] } }).success).toBe(false)
    expect(LayerReportSchema.safeParse({ kind: 'findAction', control: 'case' }).success).toBe(true)
    expect(FindRequestSchema.safeParse({ ...request, model: { ...model, text: 'x'.repeat(1001) } }).success).toBe(false)
    expect(FindRequestSchema.safeParse({ ...request, model: { ...model, selection: [0, 1001] } }).success).toBe(false)
    expect(FindRequestSchema.safeParse({ ...request, model: { ...model, onClick: 'alert(1)' } }).success).toBe(false)
    expect(LayerModelMessageSchema.safeParse({ surface: 'find', model }).success).toBe(true)
    expect(LayerReportSchema.safeParse({ kind: 'findAction', control: 'next' }).success).toBe(true)
    // A layer page never sends the text: the field that is typed in is the main window's.
    expect(LayerReportSchema.safeParse({ kind: 'findAction', control: 'next', text: 'cat' }).success).toBe(false)
    expect(LayerReportSchema.safeParse({ kind: 'findAction', control: 'submit' }).success).toBe(false)
    expect(MenuLayerEventSchema.safeParse({ kind: 'find', state: 'shown' }).success).toBe(true)
    expect(MenuLayerEventSchema.safeParse({ kind: 'find', state: 'open' }).success).toBe(false)
  })

  it('the Select label carries words or `null`, never an empty string', () => {
    expect(SelectLabelRequestSchema.safeParse({ tabId: 'browser-tab-1', text: 'Select mode' }).success).toBe(true)
    expect(SelectLabelRequestSchema.safeParse({ tabId: 'browser-tab-1', text: null }).success).toBe(true)
    expect(SelectLabelRequestSchema.safeParse({ tabId: 'browser-tab-1', text: '' }).success).toBe(false)
  })

  it('the Select label is printable text only: no control, format or line/paragraph separator characters (#530 QG-7 S5)', () => {
    expect(SelectLabelRequestSchema.safeParse({ tabId: 'browser-tab-1', text: 'Select mode · article#main.card 344 × 193 · Esc to leave' }).success).toBe(true)
    for (const bad of ['a\u0000b', 'a\u001bb', 'a\nb', 'a\u0085b', 'a\u202eb', 'a\u200bb', 'a\u2028b', 'a\u2029b']) {
      expect(SelectLabelRequestSchema.safeParse({ tabId: 'browser-tab-1', text: bad }).success).toBe(false)
      expect(LabelModelSchema.safeParse({ revision: 1, text: bad }).success).toBe(false)
    }
  })
})
