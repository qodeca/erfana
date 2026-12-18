// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it } from 'vitest'
import { HEADING_TEXT_MAX_CHARS, headingTrailOf } from './previewHeadingTrail'

/** Mount rendered Markdown content and return the element with `data-t="target"`. */
function mount(html: string): HTMLElement {
  document.body.innerHTML = `<div class="markdown-preview"><div class="markdown-preview-content">${html}</div></div>`
  const target = document.querySelector<HTMLElement>('[data-t="target"]')
  if (target === null) throw new Error('no target')
  return target
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('headingTrailOf', () => {
  it('is null when no heading comes before the block', () => {
    expect(headingTrailOf(mount('<p data-t="target">x</p><h1 id="later">Later</h1>'))).toBeNull()
  })

  it('gives one heading and its anchor', () => {
    expect(headingTrailOf(mount('<h1 id="guide">Guide</h1><p data-t="target">x</p>'))).toEqual({ trail: '# Guide', anchor: 'guide' })
  })

  it('keeps the section path, dropping a sibling section that closed', () => {
    const target = mount(
      '<h1 id="guide">Guide</h1><h2 id="setup">Setup</h2><h3 id="linux">Linux</h3><h2 id="install">Install</h2><h3 id="macos">macOS</h3><p data-t="target">x</p>'
    )
    expect(headingTrailOf(target)).toEqual({ trail: '# Guide › ## Install › ### macOS', anchor: 'macos' })
  })

  it('leaves out the block itself when it is a heading, and headings after it', () => {
    const target = mount('<h1 id="a">A</h1><h2 id="b" data-t="target">B</h2><h2 id="c">C</h2>')
    expect(headingTrailOf(target)).toEqual({ trail: '# A', anchor: 'a' })
  })

  it('leaves out headings inside the block', () => {
    const target = mount('<h1 id="a">A</h1><blockquote data-t="target"><h2 id="inner">Inner</h2></blockquote>')
    expect(headingTrailOf(target)).toEqual({ trail: '# A', anchor: 'a' })
  })

  it('finds a heading above a nested block', () => {
    const target = mount('<h2 id="list">List</h2><ul><li><p data-t="target">x</p></li></ul>')
    expect(headingTrailOf(target)).toEqual({ trail: '## List', anchor: 'list' })
  })

  it('has no anchor when the nearest heading has no id, folds whitespace and skips empty headings', () => {
    const target = mount('<h1 id="a">A</h1><h2>  Two\n  words </h2><h3 id="e"> </h3><p data-t="target">x</p>')
    expect(headingTrailOf(target)).toEqual({ trail: '# A › ## Two words' })
  })

  it('cuts a long heading on a whole character', () => {
    const long = 'x'.repeat(HEADING_TEXT_MAX_CHARS - 1) + '\u{1F600}tail'
    const trail = headingTrailOf(mount(`<h1>${long}</h1><p data-t="target">x</p>`))
    expect(trail?.trail).toBe(`# ${'x'.repeat(HEADING_TEXT_MAX_CHARS - 1)}\u{1F600}…`)
  })
})
