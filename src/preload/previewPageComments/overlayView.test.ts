// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the overlay draws holds no text Find in page could count
 * (docs/designs/comments/html-preview-comments.md §10.2, §10.8; test E-022).
 */
import { describe, expect, it } from 'vitest'
import { selectLabelShortenings, selectModeLabel } from '../../shared/selectMode/selectModeCopy'
import { MODE_TAB_TEXT, modeTabForms, modeTabText, OverlayView } from './overlayView'
import { drawnText } from './__test-helpers__/harness'

/** Every text node under `root`. */
function textNodes(root: Node): string[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const out: string[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) out.push(node.nodeValue ?? '')
  return out
}

const BASE = { pins: [], pinLabel: () => '', selected: null, shields: [], flash: null }
const TAB = ['Select mode · Section · “Team” · Esc to leave', 'Select · Section · “Team” · Esc to leave']

describe('OverlayView text', () => {
  it('E-022 draws every word as generated content, with no text node and no live region', () => {
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    const view = new OverlayView(document, root)
    view.render({
      outline: { box: { left: 10, top: 40, width: 491, height: 24 }, selected: true, label: { tag: 'Section', rest: ' · “Team”', code: 'p#team-copy', size: '491×24' } },
      pins: [{ key: 'k', count: 3, status: 'open', element: document.body, content: '3', box: { left: 500, top: 20, width: 24, height: 24 } }],
      pinLabel: () => 'p#team-copy',
      selected: null,
      shields: [],
      indicator: { visible: true, bottom: false, forms: TAB },
      flash: null
    })
    expect(textNodes(root)).toEqual([])
    expect(root.querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull()
    expect(drawnText(root.querySelector('.erf-hpc-tab'))).toBe(TAB[0])
    expect(drawnText(root.querySelector('.erf-hpc-pin'))).toBe('3')
  })

  it('#530 UAT 7 one label: nothing is drawn on the outlined element, and no Comment chip exists', () => {
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    const view = new OverlayView(document, root)
    const outline = { box: { left: 10, top: 40, width: 100, height: 24 }, selected: false, label: { tag: 'Section', rest: ' · “Hi”', code: 'p', size: '100×24' } }
    view.render({ ...BASE, outline, indicator: { visible: true, bottom: false, forms: TAB } })
    expect(root.querySelector('[class*="erf-hpc-label"]')).toBeNull()
    expect(root.querySelector('.erf-hpc-button, button')).toBeNull()
    expect(drawnText(root.querySelector('.erf-hpc-outline'))).toBe('')
  })

  it('#507 D20 the mode tab is Select mode\'s page label, the same words as the other two tabs', () => {
    expect(MODE_TAB_TEXT).toBe(selectModeLabel('page'))
    expect(MODE_TAB_TEXT).toBe('Select mode · Esc to leave')
  })

  it('QG F14 the page’s own forms are selectLabelShortenings’ list for the page place, longest first', () => {
    for (const target of ['Section · “Buy now”', 'Section · script', null]) {
      expect(modeTabForms(target)).toEqual(selectLabelShortenings({ place: 'page', target }))
    }
    expect(modeTabText('Section · “Buy now”')).toBe(selectModeLabel('page', 'Section · “Buy now”'))
    expect(modeTabText('Section · “Buy now”')).toBe('Select mode · Section · “Buy now” · Esc to leave')
    expect(modeTabText(null)).toBe(MODE_TAB_TEXT)
    expect(modeTabText('   ')).toBe(selectModeLabel('page', '   '))
  })

  it('QG F14 draws the first form whose words fit the tab, else the last; no forms – no tab', () => {
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    const view = new OverlayView(document, root)
    const tab = root.querySelector('.erf-hpc-tab') as HTMLElement
    let room = 1_000
    Object.defineProperty(tab, 'clientWidth', { configurable: true, get: () => room })
    Object.defineProperty(tab, 'scrollWidth', { configurable: true, get: () => (tab.getAttribute('data-text') ?? '').length * 7 })
    const draw = (forms: readonly string[], visible = true): void => view.render({ ...BASE, outline: null, indicator: { visible, bottom: false, forms } })
    draw(TAB)
    expect(drawnText(tab)).toBe(TAB[0])
    room = TAB[1].length * 7
    draw(TAB)
    expect(drawnText(tab)).toBe(TAB[1])
    room = 10
    draw(TAB)
    expect(drawnText(tab)).toBe(TAB[1])
    draw([])
    expect(tab).toHaveClass('erf-hpc-hidden')
    draw(TAB, false)
    expect(tab).toHaveClass('erf-hpc-hidden')
  })
})
