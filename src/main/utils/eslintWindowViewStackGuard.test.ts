// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { ESLint } from 'eslint'

/**
 * Programmatic-lint test for the window view-stack rule (#530 plan slice 12,
 * QG A5): a window's `contentView.addChildView` / `removeChildView` is called
 * only by `WindowViewStack` and the modules that work on a window of their
 * own, so the menu layer is never buried under a page.
 */
describe('eslint window view-stack guard', () => {
  async function count(code: string, filePath: string): Promise<number> {
    const results = await new ESLint().lintText(code, { filePath })
    return results.flatMap((r) => r.messages).filter((m) => m.ruleId === 'no-restricted-syntax').length
  }

  const ADD = 'export const a = (host: { contentView: { addChildView(v: object): void } }, v: object) => host.contentView.addChildView(v)\n'
  const REMOVE =
    'export const a = (win: { contentView: { removeChildView(v: object): void } }, v: object) => win.contentView.removeChildView(v)\n'

  it.each(['src/main/services/browser/page/TabViewFrame.ts', 'src/main/services/preview/previewLiveWiring.ts', 'src/main/services/Foo.ts'])(
    'flags a direct add and remove in %s',
    async (file) => {
      expect(await count(ADD, file)).toBe(1)
      expect(await count(REMOVE, file)).toBe(1)
    }
  )

  it.each([
    'src/main/services/windowViews/WindowViewStack.ts',
    'src/main/services/browser/popups/BrowserPopupWindow.ts',
    'src/main/services/browser/pick/pickBandWindow.ts',
    'src/main/services/browser/pick/pickLabelWindow.ts',
    'src/main/testHooks/browserProbeHook.ts'
  ])('allows %s', async (file) => {
    expect(await count(ADD, file)).toBe(0)
    expect(await count(REMOVE, file)).toBe(0)
  })

  it("does not flag an add into a tab's own clip view", async () => {
    const code = 'export const a = (clip: { addChildView(v: object): void }, v: object) => clip.addChildView(v)\n'
    expect(await count(code, 'src/main/services/browser/page/TabViewFrame.ts')).toBe(0)
  })

  it('keeps the other main-process selectors on an exempt file', async () => {
    const code = "import { realpathSync } from 'fs'\nexport const a = realpathSync('/x')\n"
    expect(await count(code, 'src/main/services/windowViews/WindowViewStack.ts')).toBe(1)
  })
})
