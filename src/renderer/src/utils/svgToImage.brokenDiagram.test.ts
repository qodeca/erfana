// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { convertMermaidDiagramsToImages } from './svgToImage'

describe('a broken diagram in a Word export', () => {
  it('counts as failed and leaves a sentence, never the icon of the error box', async () => {
    const page = document.createElement('div')
    page.innerHTML =
      '<p>Before.</p><div class="mermaid-wrapper"><div class="mermaid-error"><button><svg width="16" height="16"></svg></button><pre>Parse error</pre></div></div><p>After.</p>'
    // jsdom has no layout: give the icon the size it has on screen, or it would count as failed for having none
    page.querySelector('svg')!.getBoundingClientRect = () => new DOMRect(0, 0, 16, 16)

    const result = await convertMermaidDiagramsToImages(page)

    expect(result).toEqual({
      html: '<p>Before.</p><p>[This diagram has an error and could not be shown.]</p><p>After.</p>',
      totalDiagrams: 1,
      failedDiagrams: 1
    })
  })
})
