// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the overlay draws holds no text Find in page could count
 * (docs/designs/comments/html-preview-comments.md §10.2, §10.8; test E-022).
 */
import { describe, expect, it } from 'vitest'
import { selectModeLabel } from '../../shared/selectMode/selectModeCopy'
import { MODE_TAB_TEXT, modeTabText, OverlayView } from './overlayView'
import { drawnText } from './__test-helpers__/harness'

/** Every text node under `root`. */
function textNodes(root: Node): string[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const out: string[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) out.push(node.nodeValue ?? '')
  return out
}

describe('OverlayView text', () => {
  it('E-022 draws every word as generated content, with no text node and no live region', () => {
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    const view = new OverlayView(document, root, 17)
    view.render(
      {
        outline: { box: { left: 10, top: 40, width: 491, height: 24 }, selected: true, label: { tag: 'Section', rest: ' · “Team”', code: 'p#team-copy', size: '491×24' } },
        pins: [{ key: 'k', count: 3, status: 'open', element: document.body, content: '3', box: { left: 500, top: 20, width: 24, height: 24 } }],
        pinLabel: () => 'p#team-copy',
        selected: null,
        shields: [],
        indicator: { visible: true, bottom: false },
        flash: null
      },
      { width: 1024, height: 768 }
    )
    expect(textNodes(root)).toEqual([])
    expect(root.querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull()
    expect(drawnText(root.querySelector('.erf-hpc-label'))).toBe('Section · “Team”p#team-copy491×24')
    expect(drawnText(root.querySelector('.erf-hpc-tab'))).toBe('Select mode · Section · “Team” · Esc to leave')
    expect(drawnText(root.querySelector('.erf-hpc-pin'))).toBe('3')
  })

  it('#507 D20 the mode tab is Select mode\'s page label, the same words as the other two tabs', () => {
    expect(MODE_TAB_TEXT).toBe(selectModeLabel('page'))
    expect(MODE_TAB_TEXT).toBe('Select mode · Esc to leave')
  })

  it('QG-9 F9 names the outlined target in the mode tab, as selectModeLabel words it; nothing outlined drops it', () => {
    expect(modeTabText('Section · “Buy now”')).toBe(selectModeLabel('page', 'Section · “Buy now”'))
    expect(modeTabText('Section · “Buy now”')).toBe('Select mode · Section · “Buy now” · Esc to leave')
    expect(modeTabText(null)).toBe(MODE_TAB_TEXT)
    expect(modeTabText('   ')).toBe(selectModeLabel('page', '   '))
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    const view = new OverlayView(document, root, 17)
    const base = { pins: [], pinLabel: () => '', selected: null, shields: [], indicator: { visible: true, bottom: false }, flash: null }
    const outline = { box: { left: 10, top: 40, width: 100, height: 24 }, selected: false, label: { tag: 'Section', rest: ' · “Hi”', code: 'p', size: '100×24' } }
    view.render({ ...base, outline }, { width: 1024, height: 768 })
    expect(drawnText(root.querySelector('.erf-hpc-tab'))).toBe('Select mode · Section · “Hi” · Esc to leave')
    view.render({ ...base, outline: null }, { width: 1024, height: 768 })
    expect(drawnText(root.querySelector('.erf-hpc-tab'))).toBe(MODE_TAB_TEXT)
  })
})
