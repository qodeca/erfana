// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * 025-NFR-001 bullet 2 and solution design § 5: the DevTools-protocol methods
 * Erfana sends come from a fixed allow-list in code. That holds only if no
 * code path reaches `webContents.debugger.sendCommand` except through
 * `BrowserCdpSession.send`. This test reads every main-process source file
 * and fails on any other caller.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const CDP_DIR = path.dirname(fileURLToPath(import.meta.url))
const MAIN_DIR = path.resolve(CDP_DIR, '../../..')
const TEST_SUPPORT = new Set(['__tests__', '__test__', '__test-helpers__', '__test-utils__', 'test-utils', '__fixtures__'])

/** Production source files under `dir` (tests and test support left out). */
function sources(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!TEST_SUPPORT.has(entry.name)) out.push(...sources(full))
    } else if (entry.isFile() && /\.(m?[jt]sx?)$/.test(entry.name) && !/\.test\.|\.d\.ts$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

const rel = (file: string): string => path.relative(MAIN_DIR, file).split(path.sep).join('/')

describe('CDP sendCommand guard (025-NFR-001, S23)', () => {
  it('finds the main-process sources it guards', () => {
    const files = sources(MAIN_DIR).map(rel)
    expect(files).toContain('services/browser/cdp/BrowserCdpSession.ts')
    expect(files.length).toBeGreaterThan(100)
  })

  it('no main-process source outside cdp/ mentions sendCommand', () => {
    const offenders = sources(MAIN_DIR)
      .filter(f => !f.startsWith(CDP_DIR + path.sep))
      .filter(f => readFileSync(f, 'utf8').includes('sendCommand'))
      .map(rel)
    expect(offenders).toEqual([])
  })

  it('inside cdp/, only BrowserCdpSession calls sendCommand, once (cdpTypes declares it)', () => {
    const calls = sources(CDP_DIR).flatMap(f => {
      const count = readFileSync(f, 'utf8').match(/\bsendCommand\s*\(/g)?.length ?? 0
      return count > 0 ? [[rel(f), count]] : []
    })
    expect(calls).toEqual([
      ['services/browser/cdp/BrowserCdpSession.ts', 1],
      ['services/browser/cdp/cdpTypes.ts', 1]
    ])
  })

  // #499 plan § 2: a page's DevTools front end and page script run only from the test hooks, compiled out of
  // production builds. The named exceptions below never run script in a browser tab's page; everything else stays
  // banned, and a new exception needs the owner's approval.
  const EXECUTE_JAVASCRIPT_EXCEPTIONS: Readonly<Record<string, string>> = {
    // A readiness check in PdfService's own hidden window.
    'services/PdfService.ts': 'readiness check in its own hidden window',
    // #614, owner-approved 2026-12-20 for this one call: one fixed script (REMOVE_SUBFRAME_SCRIPT) in a new
    // sub-frame of Erfana's MAIN window, which removes that frame before its own scripts run. Never a page.
    'services/session/mainWindowFrameWatch.ts': '#614 removes a sub-frame of the main window',
    // A9 G-18, owner-approved 2026-12-21 for this one call: one fixed script (EXIT_WINDOW_FULLSCREEN_SCRIPT) in
    // Erfana's MAIN window, which ends a full screen the macOS window left behind. Never a page.
    'services/browser/webview/pageFullscreenExit.ts': "A9 G-18: one fixed script exits full screen in Erfana's main window after the OS window left it; never a page – owner approved 2026-12-21"
  }
  it('no main-process source outside testHooks/ reaches DevTools\' front end or runs page script by executeJavaScript', () => {
    const testHooks = path.join(MAIN_DIR, 'testHooks') + path.sep
    const offenders = sources(MAIN_DIR)
      .filter(f => !f.startsWith(testHooks))
      .filter(f => {
        const text = readFileSync(f, 'utf8')
        return text.includes('devToolsWebContents') || (/\.executeJavaScript\s*\(/.test(text) && !(rel(f) in EXECUTE_JAVASCRIPT_EXCEPTIONS))
      })
      .map(rel)
    expect(offenders).toEqual([])
  })

  it('each executeJavaScript exception is a real source that still calls it exactly once, with the fixed script where named', () => {
    for (const file of Object.keys(EXECUTE_JAVASCRIPT_EXCEPTIONS)) {
      const text = readFileSync(path.join(MAIN_DIR, file), 'utf8')
      expect(text.match(/\.executeJavaScript\s*\(/g) ?? [], file).toHaveLength(1)
    }
    // The main-window frame watch runs only its one exported constant, never a built string.
    const watch = readFileSync(path.join(MAIN_DIR, 'services/session/mainWindowFrameWatch.ts'), 'utf8')
    expect(watch).toMatch(/\.executeJavaScript\(REMOVE_SUBFRAME_SCRIPT\)/)
  })

  // #499 SEC-4: the test hooks reach production code only through the one gated entry, `index.ts`'s
  // `loadTestHooks` (a dynamic import behind `__ERFANA_TEST_HOOKS__`), so none is bundled into a production path.
  it('no main-process source outside testHooks/ imports from testHooks/, except index.ts loading loadTestHooks', () => {
    const testHooks = path.join(MAIN_DIR, 'testHooks') + path.sep
    const imports = sources(MAIN_DIR)
      .filter(f => !f.startsWith(testHooks))
      .flatMap(f =>
        [...readFileSync(f, 'utf8').matchAll(/(?:\bfrom|\bimport\s*\(|\brequire\s*\()\s*['"]([^'"]*testHooks(?:\/[^'"]*)?)['"]/g)].map(m => `${rel(f)} → ${m[1]}`)
      )
    expect(imports).toEqual(['index.ts → ./testHooks/loadTestHooks'])
  })

  // SEC-L2: `scripts/check-no-test-hooks.mjs` finds a bundled hook by the sentinel `index.ts` exports. That holds
  // for every hook module (devToolsDriver.ts and browserDeviceHook.ts included) only while each is reachable
  // through `index.ts` alone: the test above keeps production code out, this keeps the one gate on `index.ts`.
  it('loadTestHooks reaches the hooks only through a dynamic import of index.ts, which carries the sentinel', () => {
    const loader = readFileSync(path.join(MAIN_DIR, 'testHooks', 'loadTestHooks.ts'), 'utf8')
    const local = [...loader.matchAll(/(?:\bfrom|\bimport\s*\(|\brequire\s*\()\s*['"](\.\/[^'"]*)['"]/g)].map(m => m[0].replace(/\s+/g, ''))
    expect(local).toEqual(["import('./index'"])
    expect(readFileSync(path.join(MAIN_DIR, 'testHooks', 'index.ts'), 'utf8')).toMatch(/export const TEST_HOOK_SENTINEL = '[A-Z_]+'/)
  })

  it('inside testHooks/, only the one DevTools driver names DevTools\' device-mode internals', () => {
    const offenders = sources(path.join(MAIN_DIR, 'testHooks'))
      .filter(f => /DeviceModeModel|models\/emulation/.test(readFileSync(f, 'utf8')))
      .map(rel)
    expect(offenders).toEqual(['testHooks/devToolsDriver.ts'])
  })

  it('no main-process source reaches the debugger object directly outside cdp/', () => {
    const offenders = sources(MAIN_DIR)
      .filter(f => !f.startsWith(CDP_DIR + path.sep))
      .filter(f => /\.debugger\b|\[\s*['"`]debugger['"`]\s*\]/.test(readFileSync(f, 'utf8')))
      .map(rel)
    expect(offenders).toEqual([])
  })
})
