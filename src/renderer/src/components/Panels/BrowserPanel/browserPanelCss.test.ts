// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser panel's CSS rules that jsdom cannot lay out or paint, read as
 * text (the `CommentDrawer.test.tsx` approach): the icon-only second row and
 * its equal gaps (#530 A19), the Select mode frame and forced-colours repaints
 * (spec 025 round-2 UI review; #508). The status bar is gone (#530).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (file: string): string => readFileSync(resolve(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const PICK_ROW_CSS = read('PickRow.css')
const STRIP_ROWS_CSS = read('StripRows.css')
const CHROME_CSS = read('BrowserChrome.css')
const PANEL_CSS = read('BrowserPanel.css')

/** The bodies of every at-rule whose prelude is `prelude` (balanced braces). */
function atRuleBodies(css: string, prelude: string): string[] {
  const bodies: string[] = []
  let from = 0
  for (;;) {
    const at = css.indexOf(prelude, from)
    if (at === -1) return bodies
    const open = css.indexOf('{', at)
    let depth = 1
    let i = open + 1
    while (depth > 0 && i < css.length) {
      if (css[i] === '{') depth++
      else if (css[i] === '}') depth--
      i++
    }
    bodies.push(css.slice(open + 1, i - 1))
    from = i
  }
}

/** A selector list split at its top-level commas (not those inside `:is(…)`), each part whitespace-normalised. */
function selectorList(list: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '(') depth++
    else if (list[i] === ')') depth--
    else if (list[i] === ',' && depth === 0) {
      parts.push(list.slice(start, i))
      start = i + 1
    }
  }
  parts.push(list.slice(start))
  return parts.map(part => part.replace(/\s+/g, ' ').trim())
}

/** The declarations of every top-level rule in `css` whose selector list contains `selector`, joined. */
function declarationsFor(css: string, selector: string): string {
  const found: string[] = []
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = selectorList(match[1])
    if (selectors.includes(selector)) found.push(match[2])
  }
  return found.join(';')
}

const decl = (body: string, property: string): string | null =>
  body.match(new RegExp(`(?:^|[;{\\s])${property}\\s*:\\s*([^;]+)`))?.[1].trim() ?? null

describe('second row: icons only (#508, #530)', () => {
  it('draws the Select mode toggle as a square at the tool height, with no text to fold', () => {
    const body = declarationsFor(PICK_ROW_CSS, '.erf-brw-pickbtn')
    expect(decl(body, 'width')).toBe('var(--input-height-sm)')
    expect(decl(body, 'height')).toBe('var(--input-height-sm)')
    expect(decl(body, 'padding')).toBe('0')
  })

  it('#530 A19: a dropdown button widens its own box for its caret instead of a fixed square that eats the gap', () => {
    const drop = declarationsFor(PICK_ROW_CSS, '.erf-brw-drop')
    expect(decl(drop, 'width')).toBeNull()
    expect(decl(drop, 'min-inline-size')).toBe('var(--input-height-sm)')
    expect(decl(drop, 'height')).toBe('var(--input-height-sm)')
    expect(decl(drop, 'padding')).toBe('0 var(--space-2)')
    expect(decl(declarationsFor(PICK_ROW_CSS, ".erf-brw-drop[aria-expanded='true']"), 'background')).toBe('var(--color-bg-active)')
    expect(PICK_ROW_CSS).not.toContain('.erf-brw-width {')
  })

  it('#530 A19: one --space-2 gap between every pair – the row, the zoom trio inside, and a separator centred in its gap', () => {
    expect(decl(declarationsFor(PICK_ROW_CSS, '.erf-brw-pick__bar'), '--erf-toolbar-overflow-gap')).toBe('var(--space-2)')
    expect(decl(declarationsFor(PICK_ROW_CSS, '.erf-brw-zoom'), 'gap')).toBe('var(--space-2)')
    const percent = declarationsFor(PICK_ROW_CSS, '.erf-brw-zoom__pct')
    expect(decl(percent, 'margin')).toBeNull()
    expect(decl(percent, 'font-variant-numeric')).toBe('tabular-nums')
    expect(decl(declarationsFor(PICK_ROW_CSS, ".erf-brw-zoom__pct[aria-disabled='true']"), 'color')).toBe('var(--color-text-tertiary)')
  })

  it('#530 UAT 4: keeps no in-row tooltip strip, no More, no status bar and no fold steps', () => {
    for (const gone of ['.erf-brw-tip', '.erf-brw-spacer']) expect(PICK_ROW_CSS, gone).not.toContain(gone)
    expect(CHROME_CSS).not.toContain('.erf-brw-tool--more')
    expect(PANEL_CSS).not.toContain('data-fold')
    for (const css of [PICK_ROW_CSS, CHROME_CSS, PANEL_CSS]) expect(css).not.toContain('erf-status-bar')
  })

  it('the address reads at body size, typed and at rest alike, so the text does not jump on focus', () => {
    for (const selector of ['.erf-brw-address__input', '.erf-brw-address__display']) {
      expect(decl(declarationsFor(PANEL_CSS, selector), 'font-size'), selector).toBe('var(--text-base)')
    }
  })

  it('#448 #530: a narrow tab keeps the registrable domain whole – the badge word goes and the address margins shrink', () => {
    const query = PANEL_CSS.match(/@container erf-brw-nav \(max-width: (\d+)px\) \{([\s\S]*?)\n\}/)
    expect(query, 'the narrow-tab container query').not.toBeNull()
    // Below the design's narrow frame (400px), where the word is still drawn.
    expect(Number(query?.[1])).toBeLessThan(400)
    expect(decl(declarationsFor(query?.[2] ?? '', '.erf-brw-address__badge-word'), 'display')).toBe('none')
    expect(decl(declarationsFor(query?.[2] ?? '', '.erf-brw-address'), 'margin-inline')).toBe('var(--space-2)')
    expect(decl(declarationsFor(PANEL_CSS, '.erf-brw-nav'), 'container')).toBe('erf-brw-nav / inline-size')
    // Same specificity, so the later rule wins: the query must come after the rules it changes.
    expect(PANEL_CSS.indexOf('@container erf-brw-nav')).toBeGreaterThan(PANEL_CSS.indexOf('\n.erf-brw-address {'))
    expect(PANEL_CSS.indexOf('@container erf-brw-nav')).toBeGreaterThan(PANEL_CSS.indexOf('\n.erf-brw-address__badge {'))
  })

  it('has nothing left that folds by width: no container query, status slot, banner, tag or label', () => {
    // Nothing in the row folds by width any more: no container query, no status slot, banner, tag or label.
    expect(PICK_ROW_CSS).not.toContain('@container')
    for (const gone of ['.erf-brw-status', '.erf-brw-banner-line', '.erf-brw-tag', '.erf-brw-pickbtn__label', '.erf-brw-width__label', '.erf-brw-width__scale', '.erf-brw-width__note']) {
      expect(PICK_ROW_CSS, gone).not.toContain(gone)
    }
  })

  it('#509: keeps no style for the removed prompt-actions panel, target chooser, send notice or instruction dialog', () => {
    for (const gone of ['.erf-brw-actions', '.erf-brw-target', '.erf-brw-notice', '.erf-brw-dialog__']) {
      expect(PICK_ROW_CSS, gone).not.toContain(gone)
    }
    // The banner slot stays: the prompt dialog's guard, pre-warning and page notes use it.
    expect(decl(declarationsFor(PICK_ROW_CSS, '.erf-brw-banner--error'), 'border-inline-start-color')).toBe('var(--color-error)')
  })
})

describe('width preset: the landscape icon (#499 addition)', () => {
  it('turns the portrait icon a quarter-turn counter-clockwise, as the device is held at window.orientation 90', () => {
    expect(decl(declarationsFor(PICK_ROW_CSS, '.erf-brw-width__icon--landscape'), 'transform')).toBe('rotate(-90deg)')
  })
})

describe('Select mode page frame (#530: one look in all three tabs)', () => {
  it('is a solid violet-active line in every state – no dashed or dotted form, never the lime of old', () => {
    const on = declarationsFor(PICK_ROW_CSS, '.erf-brw-frame--pick')
    expect(decl(on, 'border-color')).toBe('var(--color-brand-violet-active)')
    expect(decl(on, 'border-style')).toBe('solid')
    expect(decl(on, 'cursor')).toBeNull()
    expect(PICK_ROW_CSS).not.toContain('.erf-brw-frame--pick-away')
    expect(PICK_ROW_CSS).not.toMatch(/border-style:\s*(dashed|dotted)/)
    expect(on).not.toContain('--color-accent-secondary')
  })

  it('keeps its line in Highlight under forced colours', () => {
    const forced = atRuleBodies(PICK_ROW_CSS, '@media (forced-colors: active)').join('\n')
    expect(decl(declarationsFor(forced, '.erf-brw-frame--pick'), 'border-color')).toBe('Highlight')
  })
})

describe('pick row: Select mode in forced colours and when disabled', () => {
  const forced = atRuleBodies(PICK_ROW_CSS, '@media (forced-colors: active)').join('\n')

  it('repaints the pressed toggle\'s edge and focus ring in system colours, as it opts out of forced colours', () => {
    const pressed = declarationsFor(forced, ".erf-brw-pickbtn[aria-pressed='true']")
    expect(decl(pressed, 'forced-color-adjust')).toBe('none')
    expect(decl(pressed, 'background')).toBe('Highlight')
    expect(decl(pressed, 'border-color')).toBe('Highlight')
    expect(decl(declarationsFor(forced, ".erf-brw-pickbtn[aria-pressed='true']:focus-visible"), 'outline-color')).toBe('CanvasText')
  })

  it('does not react to hover while disabled (Buttons card)', () => {
    expect(decl(declarationsFor(PICK_ROW_CSS, ".erf-brw-pickbtn[aria-disabled='true']"), 'cursor')).toBe('not-allowed')
    expect(decl(declarationsFor(PICK_ROW_CSS, ".erf-brw-pickbtn[aria-disabled='true']:hover"), 'background')).toBe('transparent')
  })
})

describe('strip rows: the input guard\'s blocked look (OD-6, Buttons card)', () => {
  it('is a transparent fill with the label dimmed on its element, winning over hover', () => {
    for (const selector of [
      ".erf-site-prompt__button[aria-disabled='true']",
      ".erf-site-prompt__button[aria-disabled='true']:hover",
      ".erf-site-prompt__close[aria-disabled='true']",
      ".erf-site-prompt__close[aria-disabled='true']:hover"
    ]) {
      const body = declarationsFor(STRIP_ROWS_CSS, selector)
      expect(decl(body, 'background'), selector).toBe('transparent')
      expect(decl(body, 'cursor'), selector).toBe('not-allowed')
    }
    for (const selector of [".erf-site-prompt__button[aria-disabled='true'] > *", ".erf-site-prompt__close[aria-disabled='true'] > *"]) {
      expect(decl(declarationsFor(STRIP_ROWS_CSS, selector), 'opacity'), selector).toBe('var(--opacity-disabled)')
    }
  })

  it('shows GrayText text and edge in forced colours', () => {
    const forced = atRuleBodies(STRIP_ROWS_CSS, '@media (forced-colors: active)').join('\n')
    for (const selector of [".erf-site-prompt__button[aria-disabled='true']", ".erf-site-prompt__close[aria-disabled='true']"]) {
      const body = declarationsFor(forced, selector)
      expect(decl(body, 'color'), selector).toBe('GrayText')
      expect(decl(body, 'border-color'), selector).toBe('GrayText')
    }
  })
})
