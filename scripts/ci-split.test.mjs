// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The parts CI splits its suites into: a part left out would leave its tests unrun with every check green. */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// A Windows checkout has CRLF line ends.
const workflow = (name) => readFileSync(`${root}/.github/workflows/${name}`, 'utf8').replaceAll('\r\n', '\n')
const upTo = (total) => Array.from({ length: total }, (_, i) => i + 1)

describe('the CI split', () => {
  it('runs every e2e shard, under the total its names and its raw results give', () => {
    const text = workflow('e2e-linux.yml')
    const shards = /^ +shard: \[([\d, ]+)\]$/m.exec(text)[1].split(', ').map(Number)
    expect(shards).toEqual(upTo(shards.length))
    expect(new Set([...text.matchAll(/matrix\.shard \}\}\/(\d+)/g)].map((match) => Number(match[1])))).toEqual(new Set([shards.length]))
    expect(text).toContain(`SHARD_TOTAL: '${shards.length}'`)
  })

  it('runs every shard of each split unit suite, on Linux and on Windows', () => {
    const suites = new Map()
    for (const [, suite, shard, total] of workflow('checks.yml').matchAll(/'([^']+) --shard=(\d+)\/(\d+)'/g)) {
      suites.set(suite, [...(suites.get(suite) ?? []), [Number(shard), Number(total)]])
    }
    expect([...suites.keys()].sort()).toEqual(['--project !main-perf', '--project main', '--project renderer', 'npx vitest --run --config vitest.main.config.ts --project main'])
    for (const shards of suites.values()) expect(shards).toEqual(upTo(shards.length).map((shard) => [shard, shards.length]))
  })

  it('gives the signature check a download cache of its own, so it does not ask npm for every attestation on each run', () => {
    expect(/ {2}audit-signatures:\n[\s\S]*?npm audit signatures\n\n/.exec(workflow('checks.yml'))[0]).toContain('cache-name: npm-signatures')
    const action = readFileSync(`${root}/.github/actions/setup-node-with-retry/action.yml`, 'utf8')
    expect(action).toContain("key: ${{ inputs.cache-name }}-${{ runner.os }}-${{ hashFiles('package-lock.json') }}")
  })

  it('names only test files that exist in the Windows terminal part', () => {
    const names = /^ +TERMINAL: (.+)$/m.exec(workflow('checks.yml'))[1].split(' ')
    const files = readdirSync(`${root}/src/main`, { recursive: true }).map(String).filter((file) => /\.test\.ts$/.test(file))
    expect(names.filter((name) => !files.some((file) => file.includes(name)))).toEqual([])
  })
})
