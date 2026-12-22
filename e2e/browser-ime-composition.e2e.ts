// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Engine plan row K10 (05-quality-a11y-ime § 4, PLAN M10): the scripted
 * composition smoke. An input method's text reaches a field in the page,
 * through the page's own protocol input (`Input.imeSetComposition`, then
 * `Input.insertText`), with the composition events the page would see from a
 * real input method. It runs in every project that takes `browser-*.e2e.ts`,
 * so on CI it covers stock Electron, the own engine's native view (C2) and its
 * `<webview>` host (C1).
 *
 * The commands go to the page's `webContents.debugger` from the test, not
 * through Erfana code: this checks that the engine and the page host carry a
 * composition to the page; that Erfana leaves a composition alone is
 * `browser-send-keys.e2e.ts`'s part.
 */
import { test, expect } from './fixtures/browserHarness'
import { BrowserSendUi } from './pages/browser-send.page'

const COMPOSED = 'にほん'

test.describe('K10 scripted composition smoke', () => {
  test.use({ needsOsFocus: true })

  test('a composition typed with the input method reaches the page field, with its composition events', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    await send.load(browserServers.sites.static.url('/events.html'))
    await send.panel.dismissHostRows()
    const page = await send.panel.page()
    await page.eval(
      `window.__ime = []; for (const t of ['compositionstart', 'compositionupdate', 'compositionend']) document.addEventListener(t, (e) => window.__ime.push(t + ':' + e.data), true); 0`
    )
    await page.clickSelector('#text')
    await page.waitFor(`document.activeElement === document.querySelector('#text')`, 'the page field has focus')

    const contentsId = (await send.panel.hookTab()).webContentsId
    const cdp = (method: string, params: Record<string, unknown>): Promise<unknown> =>
      appWithTestProject.evaluate(
        ({ webContents }, [id, m, p]) => webContents.fromId(id as number)!.debugger.sendCommand(m as string, p as Record<string, unknown>),
        [contentsId, method, params] as const
      )

    // Mid-composition the field already shows the marked text.
    await cdp('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 })
    await expect.poll(() => page.eval<string>(`document.querySelector('#text').value`)).toBe('に')
    await cdp('Input.imeSetComposition', { text: COMPOSED, selectionStart: COMPOSED.length, selectionEnd: COMPOSED.length })
    // Commit: the composed text replaces the marked text, once.
    await cdp('Input.insertText', { text: COMPOSED })
    await expect.poll(() => page.eval<string>(`document.querySelector('#text').value`)).toBe(COMPOSED)
    await expect.poll(() => page.eval<string[]>('window.__ime')).toEqual(
      expect.arrayContaining(['compositionstart:', `compositionupdate:${COMPOSED}`, `compositionend:${COMPOSED}`])
    )
    const events = await page.eval<string[]>('window.__ime')
    expect(events[0], 'the composition starts first').toBe('compositionstart:')
    expect(events.at(-1), 'and ends last').toBe(`compositionend:${COMPOSED}`)
    // The field keeps its focus: nothing in Erfana took the keys.
    expect(await page.eval<boolean>(`document.activeElement === document.querySelector('#text')`)).toBe(true)
  })
})
