// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Markdown preview's Select mode look (issue #507): the outline, the mode
 * frame and the cursor, read from the stylesheet as text (jsdom applies no
 * CSS). The same outline as the browser band and the HTML overlay: a 2px
 * `--color-brand-violet-active` line just outside the target, with the
 * `--color-brand-violet-muted` fill on the outline box only (M31).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const RAW = readFileSync(resolve(__dirname, 'CommentOverlayLayer.css'), 'utf8')
const CSS = RAW.replace(/\/\*[\s\S]*?\*\//g, '')
const FORCED_AT = CSS.indexOf('@media (forced-colors: active)')
const SCREEN = CSS.slice(0, FORCED_AT)
const FORCED = CSS.slice(FORCED_AT)

/** The body of the last rule for exactly `selector` in `css`, or ''. */
function rule(css: string, selector: string): string {
  const at = css.lastIndexOf(`${selector} {`)
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at))
}

describe('CommentOverlayLayer.css – Select mode (#507)', () => {
  it('the outline is a 2px violet-active line at offset 0 with the muted violet fill', () => {
    const outline = rule(SCREEN, '.erf-comment-host__outline')
    expect(outline).toContain('outline: var(--border-width-thick) solid var(--color-brand-violet-active);')
    expect(outline).toContain('outline-offset: 0;')
    expect(outline).toContain('background-color: var(--color-brand-violet-muted);')
    expect(outline).not.toContain('--color-border-focus')
  })

  it('M31 the fill is on the outline box only – never on the mode frame or the content', () => {
    const fills = [...SCREEN.matchAll(/([^{}]+)\{[^}]*--color-brand-violet-muted[^}]*\}/g)].map(m => m[1].trim())
    expect(fills).toEqual(['.erf-comment-host__outline'])
    const frame = rule(SCREEN, '.erf-comment-host--mode')
    expect(frame).toContain('var(--color-brand-violet-active)')
    expect(frame).not.toMatch(/background/)
  })

  it('the mode tab takes the violet-active colour', () => {
    expect(rule(SCREEN, '.erf-comment-host__tab')).toContain('background-color: var(--color-brand-violet-active);')
  })

  it('no crosshair: the cursor over the preview content is the default arrow in Select mode', () => {
    expect(CSS).not.toContain('crosshair')
    expect(rule(SCREEN, '.erf-comment-host-pane--mode > .markdown-preview *')).toContain('cursor: default;')
  })

  it('forced colours: the line takes Highlight and the fill goes', () => {
    const outline = rule(FORCED, '.erf-comment-host__outline')
    expect(outline).toContain('outline-color: Highlight;')
    expect(outline).toContain('background-color: transparent;')
    expect(rule(FORCED, '.erf-comment-host--mode')).toContain('outline-color: Highlight;')
  })

  it('each departure from the Focus card is marked at its site', () => {
    const markers = RAW.match(/deviates: docs\/design-system\/system\/foundations\/focus\.html/g) ?? []
    expect(markers.length).toBeGreaterThanOrEqual(2)
  })
})
