// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The text of a pointed-at button takes the token for emphasis, not a palette colour. jsdom does not lay out, so the guard reads the rules. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { declared, parseRules } from '../../../test-utils/cssAudit'

const rules = parseRules({ file: 'MermaidToolbar.css', css: readFileSync(resolve(__dirname, 'MermaidToolbar.css'), 'utf8') })

it.each(['.mermaid-direction-btn:hover:not(:disabled)', '.mermaid-toolbar-expand-btn:hover:not(:disabled)'])('%s has the emphasis colour', (selector) => {
  const body = rules.find((rule) => rule.selector.trim() === selector)?.body ?? ''
  expect(declared(body, 'color')).toBe('var(--color-text-emphasis)')
})
