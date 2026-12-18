// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import * as pickMenu from './pickMenu'
import { closeEvent, navigationKind } from './pickMenu'
import { DEFAULT_DOUBLE_CLICK_MS } from '../../../../shared/browser/routingState'

describe('the held capture is never refined (plan D34, M30)', () => {
  it('offers no held-capture refinement: once the menu is open the arrows move between its items', () => {
    expect(Object.keys(pickMenu).sort()).toEqual(['closeEvent', 'navigationKind'])
  })
})

describe('closeEvent', () => {
  it('maps each closePick reason to its routing event', () => {
    expect(closeEvent('sent', 'menu', 1234)).toEqual({ type: 'sent', now: 1234, doubleClickMs: DEFAULT_DOUBLE_CLICK_MS })
    expect(closeEvent('tabHidden', 'menu', 1234)).toEqual({ type: 'endSilently' })
    expect(closeEvent('focusLeft', 'dialog', 1234)).toEqual({ type: 'focusOut' })
    expect(closeEvent('esc', 'dialog', 1234)).toEqual({ type: 'dialogClose' })
    expect(closeEvent('cancel', 'dialog', 1234)).toEqual({ type: 'dialogClose' })
    expect(closeEvent('esc', 'menu', 1234)).toEqual({ type: 'menuClose', reason: 'esc' })
    expect(closeEvent('clickOutside', 'menu', 1234)).toEqual({ type: 'menuClose', reason: 'esc' })
    expect(closeEvent('toolbar', 'menu', 1234)).toEqual({ type: 'menuClose', reason: 'toolbarClick' })
  })
})

describe('navigationKind (plan D32)', () => {
  it('the same address, fragment aside, is a reload', () => {
    expect(navigationKind('https://app.test/page?q=1', 'https://app.test/page?q=1')).toBe('reload')
    expect(navigationKind('https://app.test/page#top', 'https://app.test/page#bottom')).toBe('reload')
    expect(navigationKind('https://app.test/page', 'https://app.test/page#x')).toBe('reload')
  })

  it('another path, query, host or scheme is elsewhere', () => {
    expect(navigationKind('https://app.test/page', 'https://app.test/other')).toBe('elsewhere')
    expect(navigationKind('https://app.test/page?q=1', 'https://app.test/page?q=2')).toBe('elsewhere')
    expect(navigationKind('https://app.test/page', 'https://other.test/page')).toBe('elsewhere')
    expect(navigationKind('http://app.test/page', 'https://app.test/page')).toBe('elsewhere')
  })

  it('compares unparsable addresses by their text before the first #', () => {
    expect(navigationKind('not a url#a', 'not a url#b')).toBe('reload')
    expect(navigationKind('not a url', 'also not')).toBe('elsewhere')
  })
})
