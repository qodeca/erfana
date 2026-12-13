// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser panel's CSS rules that jsdom cannot lay out or paint, read as
 * text (the `CommentDrawer.test.tsx` approach): the icon-only pick row, the
 * status bar's strip and its no-cut rule, the Select mode frame and
 * forced-colours repaints (spec 025 round-2 UI review; #508).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (file: string): string => readFileSync(resolve(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const PICK_ROW_CSS = read('PickRow.css')
const STRIP_ROWS_CSS = read('StripRows.css')
const STATUS_BAR_CSS = read('BrowserStatusBar.css')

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

describe('pick row: icons only (#508)', () => {
  it('draws the Select mode toggle and the width preset as squares at the tool height, with no text to fold', () => {
    for (const selector of ['.erf-brw-pickbtn', '.erf-brw-width']) {
      const body = declarationsFor(PICK_ROW_CSS, selector)
      expect(decl(body, 'width'), selector).toBe('var(--input-height-sm)')
      expect(decl(body, 'height'), selector).toBe('var(--input-height-sm)')
      expect(decl(body, 'padding'), selector).toBe('0')
    }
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

describe('Select mode page frame (plan D21, Element picker card .erf-select-frame)', () => {
  it('is a dashed violet-active edge, dotted while focus is outside the tab – never the solid focus ring', () => {
    const on = declarationsFor(PICK_ROW_CSS, '.erf-brw-frame--pick')
    expect(decl(on, 'border-color')).toBe('var(--color-brand-violet-active)')
    expect(decl(on, 'border-style')).toBe('dashed')
    expect(decl(on, 'cursor')).toBeNull()
    const away = declarationsFor(PICK_ROW_CSS, '.erf-brw-frame--pick-away')
    expect(decl(away, 'border-color')).toBe('var(--color-brand-violet-active)')
    expect(decl(away, 'border-style')).toBe('dotted')
    // No lime left in the frame.
    expect(on + away).not.toContain('--color-accent-secondary')
  })

  it('keeps its dash or dot in Highlight under forced colours', () => {
    const forced = atRuleBodies(PICK_ROW_CSS, '@media (forced-colors: active)').join('\n')
    expect(decl(declarationsFor(forced, '.erf-brw-frame--pick'), 'border-color')).toBe('Highlight')
    expect(decl(declarationsFor(forced, '.erf-brw-frame--pick-away'), 'border-color')).toBe('Highlight')
  })
})

describe('status bar (#508, Status bar card)', () => {
  it('is the card\'s strip: --header-height, --text-sm, the tertiary surface and a top rule', () => {
    const bar = declarationsFor(STATUS_BAR_CSS, '.erf-status-bar')
    expect(decl(bar, 'block-size')).toBe('var(--header-height)')
    expect(decl(bar, 'font-size')).toBe('var(--text-sm)')
    expect(decl(bar, 'background')).toBe('var(--color-bg-tertiary)')
    expect(decl(bar, 'border-block-start')).toBe('var(--border-width) solid var(--color-border-default)')
    expect(decl(bar, 'color')).toBe('var(--color-text-tertiary)')
    expect(decl(bar, 'white-space')).toBe('nowrap')
    expect(decl(bar, 'flex')).toBe('0 0 auto')
  })

  it('never cuts a word: every item is nowrap and never shrinks, and no rule ellipsises', () => {
    const item = declarationsFor(STATUS_BAR_CSS, '.erf-brw-statusbar__item')
    expect(decl(item, 'white-space')).toBe('nowrap')
    expect(decl(item, 'flex')).toBe('none')
    for (const selector of ['.erf-status-bar__lead', '.erf-status-bar__values', '.erf-status-bar__value', '.erf-brw-statusbar__button', '.erf-brw-statusbar__cluster']) {
      expect(decl(declarationsFor(STATUS_BAR_CSS, selector), 'flex'), selector).toBe('none')
    }
    expect(STATUS_BAR_CSS).not.toContain('text-overflow')
    expect(decl(declarationsFor(STATUS_BAR_CSS, '.erf-brw-statusbar'), 'overflow')).toBe('hidden')
  })

  it('takes its narrow steps by measuring, not by a fixed width: no container query and no width breakpoint', () => {
    expect(STATUS_BAR_CSS).not.toContain('@container')
    expect(STATUS_BAR_CSS).not.toMatch(/@media[^{]*width/)
  })

  it('draws its buttons at the 24px target floor with the focus ring', () => {
    const button = declarationsFor(STATUS_BAR_CSS, '.erf-brw-statusbar__button')
    expect(decl(button, 'block-size')).toBe('var(--btn-height-sm)')
    expect(decl(button, 'min-inline-size')).toBe('var(--btn-height-sm)')
    expect(decl(declarationsFor(STATUS_BAR_CSS, '.erf-brw-statusbar__button:focus-visible'), 'outline')).toBe(
      'var(--border-width-thick) solid var(--color-border-focus)'
    )
  })

  it('reads the hover label left to right in the mono face', () => {
    const hover = declarationsFor(STATUS_BAR_CSS, '.erf-brw-statusbar__item--hover')
    expect(decl(hover, 'font-family')).toBe('var(--font-mono)')
    expect(decl(hover, 'direction')).toBe('ltr')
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
