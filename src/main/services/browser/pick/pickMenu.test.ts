// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { chain, entry } from '../capture/__test-helpers__/captureFixtures'
import * as pickMenu from './pickMenu'
import { closeEvent, liveStep, navigationKind } from './pickMenu'
import { DEFAULT_DOUBLE_CLICK_MS } from '../../../../shared/browser/routingState'

const top = (id: number) => ({ sessionKey: '', backendNodeId: id, frameId: 'top' })

describe('the held capture is never refined (plan D34, M30)', () => {
  it('offers no held-capture refinement: once the menu is open the arrows move between its items', () => {
    expect(Object.keys(pickMenu).sort()).toEqual(['closeEvent', 'liveStep', 'navigationKind'])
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

describe('liveStep (025-FR-027, before a confirm)', () => {
  const walk = chain([entry('html', { node: top(1) }), entry('div', { node: top(3) }), entry('span', { node: top(5) })])

  it('Up from the hovered element goes to its parent, Down comes back to it (index null again)', () => {
    expect(liveStep(walk, null, 'parent')).toEqual({ node: top(3), index: 1 })
    expect(liveStep(walk, 1, 'child')).toEqual({ node: top(5), index: null })
    expect(liveStep(walk, 1, 'parent')).toEqual({ node: top(1), index: 0 })
  })

  it('names the ends: Up at the root, Down at the hovered element', () => {
    expect(liveStep(walk, 0, 'parent')).toEqual({ note: 'topOfPage' })
    expect(liveStep(walk, null, 'child')).toEqual({ note: 'backAtStart' })
  })

  it('an unreadable chain, or a step onto an element that went, says the element is gone', () => {
    expect(liveStep(null, null, 'parent')).toEqual({ note: 'elementGone' })
    const holed = chain([entry('html', { node: null }), entry('span', { node: top(5) })])
    expect(liveStep(holed, null, 'parent')).toEqual({ note: 'elementGone' })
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
