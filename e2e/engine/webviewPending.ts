// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The `electron-webview` project's ledger of known failures (engine plan T3): browser specs written for the
 * native page view that do not pass on the `<webview>` page host yet. Each entry names the spec file, a part of
 * the test's title and the reason; the project leaves those tests out, so the rest of the suite can run green
 * on the engine Erfana will ship. Remove an entry once its test passes on `--project=electron-webview`.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'

export interface WebviewPending {
  /** The spec file, from the repository root (`e2e/browser-….e2e.ts`). */
  file: string
  /** A part of the test's title (describe titles included) that picks the test out. */
  title: string
  /** Why it fails on the `<webview>` page host, in a few words. */
  reason: string
}

const LEDGER = path.join(__dirname, 'webview-pending.json')

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function readWebviewPending(file = LEDGER): WebviewPending[] {
  const entries = JSON.parse(fs.readFileSync(file, 'utf-8')) as WebviewPending[]
  for (const e of entries) {
    if (!e.file || !e.title || !e.reason) throw new Error(`${file}: every entry needs file, title and reason: ${JSON.stringify(e)}`)
  }
  return entries
}

/**
 * The `grepInvert` of the `electron-webview` project: `@engine:view-only`, and each ledger entry as its file
 * name followed (anywhere later) by its title part – Playwright matches against the project name, the file
 * name, the describe titles, the test title and the tags, joined by spaces.
 */
export function webviewPendingGrep(entries = readWebviewPending()): RegExp {
  const parts = ['@engine:view-only', ...entries.map((e) => `${escape(path.basename(e.file))} .*${escape(e.title)}`)]
  return new RegExp(parts.join('|'))
}
