// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The `browser-isolation` Playwright project picks its tests by the
// `@hostile-page` tag. A test without the tag would leave the security suite
// and nobody would see it, so every top-level block of its files carries it.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const E2E = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'e2e')
const TAG = "{ tag: '@hostile-page' }"
const read = file => readFileSync(path.join(E2E, file), 'utf8')

/** The head of each top-level `test(` and `test.describe(`, from the call to its arrow, also over several lines. */
const blocks = text => text.match(/^test(?:\.\w+)*\(\s*['"`][\s\S]*?=>/gm) ?? []
/** Top-level loops: a test made in one is not seen by `blocks`. */
const loops = text => text.match(/^(?:for|while)\b.*|^[\w.[\]]+\.forEach\(.*/gm) ?? []

describe('the hostile-page suite', () => {
  it.each(['browser-tab-isolation.e2e.ts', 'browser-hostile-pages.e2e.ts', 'browser-hostile-terminal.e2e.ts'])('%s: every top-level block carries the tag', file => {
    const found = blocks(read(file))
    expect(loops(read(file)), 'put a loop of tests inside a tagged describe').toEqual([])
    expect(found.length).toBeGreaterThan(0)
    expect(found.filter(line => !line.includes(TAG))).toEqual([])
  })

  it('every test of browser-local-files.e2e.ts that says hostile carries the tag', () => {
    const found = (read('browser-local-files.e2e.ts').match(/^\s*test\(\s*['"`][\s\S]*?=>/gm) ?? []).filter(head => /hostile/.test(head.replace(TAG, '')))
    expect(found.length).toBeGreaterThan(0)
    expect(found.filter(line => !line.includes(TAG))).toEqual([])
  })
})
