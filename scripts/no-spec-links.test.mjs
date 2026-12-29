// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Tests and specs have no connection (SDLC.md § Steps of a change): a spec is
// a start plan that goes out of date. No test file names a spec ID or a file
// under specs/. The comment fixtures (`__fixtures__`) are left out, as their
// bytes are locked; of the browser fixtures it reads the code, pages and notes
// (`.ts`, `.tsx`, `.html`, `.md`).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
/**
 * This file, the two that name a spec path only to refuse or skip it, and one
 * page whose text is in the macOS and Windows screenshot baselines
 * (`browser-pick-over-still`): its IDs can go when those are taken again.
 */
const ALLOWED = [
  'scripts/no-spec-links.test.mjs',
  'scripts/check-claims.test.mjs',
  'src/main/services/comments/corpus/__test-helpers__/corpusSources.ts',
  'e2e/fixtures/browser/apps/static/elements.html'
]
const TEST_FILE = /\.(?:test|e2e|guide|bench)\.\w+$|^e2e\/(?!.*\/bundle\/).*\.tsx?$|^e2e\/fixtures\/browser\/(?!.*\/bundle\/).*\.(?:html|md)$|^tests\/.*\.ts$|\/__(?:test-helpers|conformance)__\/|^(?:vitest|playwright)[\w.]*config\.ts$/
const SPEC_LINK = /\b(?:AC|FR|NFR)-\d{1,3}[a-z]?\b|\b[Ss]pec[- ]#?0\d\d\b|\bspec-t\d-|\bspecs\/spec-/

/** `line: text` of each line that names a spec ID or a spec file. */
export function specLinks(text) {
  return text.split('\n').flatMap((line, i) => (SPEC_LINK.test(line) ? [`${i + 1}: ${line.trim()}`] : []))
}

describe('tests and specs', () => {
  it('no test file names a spec', () => {
    const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\n')
      .filter(f => TEST_FILE.test(f) && !ALLOWED.includes(f) && existsSync(path.join(ROOT, f)))
    expect(files.length).toBeGreaterThan(1000)
    expect(files.flatMap(f => specLinks(readFileSync(path.join(ROOT, f), 'utf8')).map(hit => `${f}:${hit}`))).toEqual([])
  })

  it('finds an ID and a path, and leaves other numbers alone', () => {
    expect(specLinks("it('025-AC-046 x')\nit('AC-004: x')\nit('AC-009a: x')\n// @see Spec #021\n// see specs/spec-t4-025-x/a.md\n// 2025-10-03, ADR 0011, the e2e spec 3")).toHaveLength(5)
  })
})
