// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Two spaces in a file name show as two, on its tab as in the project tree
 * (DT-047): `a  b.md` and `a b.md` are two files. jsdom does not lay out, so
 * the guard reads the rules.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { declared, parseRules } from '../../test-utils/cssAudit'

const COMPONENTS = resolve(__dirname, '..')

/** Every rule for exactly `selector`, joined. */
function bodyOf(file: string, selector: string): string {
  return parseRules({ file, css: readFileSync(resolve(COMPONENTS, file), 'utf8') })
    .filter((rule) => rule.selector.split(',').some((part) => part.trim() === selector))
    .map((rule) => rule.body)
    .join(';')
}

describe('a file name keeps its spaces and stays on one line', () => {
  it.each([
    ['ProjectTree/ProjectTree.css', '.file-name'],
    ['Tabs/EditorTab.css', '.editor-tab-filename'],
    ['Tabs/HtmlPreviewTab.css', '.html-preview-tab-label'],
    ['Tabs/ImageTab.css', '.image-tab-label'],
    ['DockLayout/components/TabOverflowMenu.css', '.tab-overflow-menu .context-menu-label']
  ])('%s %s', (file, selector) => {
    const body = bodyOf(file, selector)
    expect(declared(body, 'white-space')).toBe('pre')
    // A long name is still cut with "…"
    expect(declared(body, 'overflow')).toBe('hidden')
    expect(declared(body, 'text-overflow')).toBe('ellipsis')
  })
})
