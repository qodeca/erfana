// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { ESLint } from 'eslint'

/**
 * Programmatic-lint test for the renderer's no-sub-frame rule (engine plan S2, G-12,
 * docs/engine/plan/04-security.md § 4.2): no renderer file creates an element that loads another document,
 * so the main window keeps exactly one frame. Every renderer block carries the selectors, tests and the
 * pattern owners included.
 */
describe('eslint renderer no-sub-frame guard', () => {
  async function count(code: string, filePath: string): Promise<number> {
    const results = await new ESLint().lintText(code, { filePath })
    return results
      .flatMap((r) => r.messages)
      .filter((m) => m.ruleId === 'no-restricted-syntax' && m.message.includes('engine plan S2')).length
  }

  const FILES = [
    'src/renderer/src/components/Foo.tsx',
    'src/renderer/src/imageExport/harness.ts',
    'src/renderer/src/utils/openFileInPanel.ts',
    'src/renderer/src/components/Foo.test.tsx'
  ]
  const TAGS = ['iframe', 'IFRAME', 'frame', 'frameset', 'object', 'embed', 'webview', 'portal', 'fencedframe']

  it.each(FILES.flatMap((file) => TAGS.map((tag) => [file, tag])))('flags document.createElement(%s) in %s', async (file, tag) => {
    expect(await count(`export const e = document.createElement('${tag}')\n`, file)).toBe(1)
  })

  it.each(FILES)('flags createElementNS with a frame-like tag in %s', async (file) => {
    expect(await count(`export const e = document.createElementNS('http://www.w3.org/1999/xhtml', 'iframe')\n`, file)).toBe(1)
  })

  it.each(FILES.filter((f) => f.endsWith('.tsx')))('flags the JSX forms in %s', async (file) => {
    for (const tag of ['iframe', 'object', 'embed', 'webview', 'frame', 'portal']) {
      expect(await count(`export const E = () => <${tag} src="x" />\n`, file)).toBe(1)
    }
  })

  it('leaves ordinary elements alone', async () => {
    expect(await count(`export const e = document.createElement('div')\nexport const i = document.createElement('img')\n`, FILES[0]!)).toBe(0)
    expect(await count(`export const E = () => <img src="x" />\n`, FILES[0]!)).toBe(0)
  })
})
