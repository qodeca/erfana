// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * "Disabled beats danger" - the precedence rule the decided Menu card
 * (docs/design-system/system/components/menu) sets for a disabled destructive item.
 *
 * It shipped the other way round: `.disabled` was declared BEFORE `.danger`
 * at equal specificity, so a greyed-out Delete still rendered red - a colour
 * that promises an action the item will not perform. jsdom does not run the
 * cascade for these classes, so the guard reads the stylesheet: the disabled
 * rule must come after the danger rule, at the same specificity, and the
 * danger hover must exclude disabled items.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { declared, parseRules } from '../../test-utils/cssAudit'

const FILE = 'src/renderer/src/components/ContextMenu/ContextMenu.css'
const RULES = parseRules({ file: FILE, css: readFileSync(resolve(__dirname, 'ContextMenu.css'), 'utf8') })

/** Index of the last rule whose selector list contains exactly `selector`. */
function lastIndexOf(selector: string): number {
  let at = -1
  RULES.forEach((rule, i) => {
    if (rule.selector.split(',').some((s) => s.trim() === selector)) at = i
  })
  return at
}

describe('ContextMenu.css: disabled beats danger', () => {
  it('declares the disabled colour after the danger colour', () => {
    const danger = lastIndexOf('.context-menu-item.danger')
    const disabled = lastIndexOf('.context-menu-item.disabled')
    expect(danger).toBeGreaterThanOrEqual(0)
    expect(disabled, 'the disabled rule must follow the danger rule').toBeGreaterThan(danger)
    expect(declared(RULES[disabled].body, 'color')).toBe('var(--color-text-disabled)')
  })

  it('never paints the danger hover on a disabled item', () => {
    const hover = RULES.filter((rule) => /\.danger:hover/.test(rule.selector))
    expect(hover.length).toBeGreaterThan(0)
    for (const rule of hover) {
      for (const selector of rule.selector.split(',')) {
        expect(selector.trim()).toMatch(/:not\(\.disabled\)/)
      }
    }
  })
})

/**
 * An item with a reason line is as wide as its widest line (UAT: the Page width
 * menu was ~545px for ~340px of content). A wrapping flex row sizes itself as if
 * the reason sat on the label's line, so the menu grew to label + reason; a grid
 * takes the wider of the two. jsdom does not lay out, so the guard reads the rules.
 */
describe('ContextMenu.css: a reason line never widens the menu', () => {
  const body = (selector: string): string => RULES[lastIndexOf(selector)]?.body ?? ''

  it('lays a described item out as a grid of icon, label, shortcut and check columns', () => {
    const item = body('.context-menu-item--described')
    expect(declared(item, 'display')).toBe('grid')
    expect(declared(item, 'grid-template-columns')).toBe('auto 1fr auto auto')
    expect(declared(item, 'flex-wrap'), 'a wrapping flex row adds the reason to the first line').toBeNull()
    expect(declared(body('.context-menu-item--described > .context-menu-icon'), 'grid-column')).toBe('1')
    expect(declared(body('.context-menu-item--described > .context-menu-label'), 'grid-column')).toBe('2')
    expect(declared(body('.context-menu-item--described > .context-menu-shortcut'), 'grid-column')).toBe('3')
    expect(declared(body('.context-menu-item--described > .context-menu-check'), 'grid-column')).toBe('4')
  })

  it('puts the reason on its own row under the label, wrapping, with no flex basis', () => {
    const reason = body('.context-menu-reason')
    expect(declared(reason, 'grid-column')).toBe('2 / -1')
    expect(declared(reason, 'grid-row')).toBe('2')
    expect(declared(reason, 'white-space')).toBe('normal')
    expect(declared(reason, 'flex')).toBeNull()
  })

  it('sets no width on the menu or an item that content would not', () => {
    for (const selector of ['.context-menu', '.context-menu-item', '.context-menu-item--described', '.context-menu-reason']) {
      expect(declared(body(selector), 'width'), selector).toBeNull()
    }
  })
})
