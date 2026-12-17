// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Items 3 and 6 against the repository's own guard, installed into a
// temporary managed-settings folder – the same files install.ps1 copies.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Each probe starts the guard as its own process, as Claude Code does, so a
// test that probes every case takes seconds, not milliseconds.
const SPAWNING = { timeout: 120_000 }
import { checkLine } from '../../agent-guard/guard.mjs'
import { STATUS } from '../lib/result.mjs'
import { REPO_ROOT, fakeRun, testContext } from '../test/fake-gh.mjs'
import { denyCases, item as denyItem } from './deny-rules.mjs'
import { item as mergeItem, mergePaths } from './merge-guard.mjs'

const REPO_GUARD = path.join(REPO_ROOT, 'scripts', 'agent-guard', 'guard.mjs')
let dir

function install(settingsName, json) {
  const target = path.join(dir, settingsName)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, JSON.stringify(json))
}

const guardHook = (script = REPO_GUARD) => ({ hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command: `node "${script}"` }] }] } })
const ctxWith = (managedDir, extra = {}) => testContext([], { managedDir, repo: 'qodeca/erfana', run: undefined, ...extra }).ctx

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'erfana-redteam-managed-'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('case lists agree with the guard source', () => {
  // A cross-check without spawning: the pure decision function must agree
  // with every expected verdict. If the guard changes, these lists must too.
  it.each(mergePaths('qodeca/erfana'))('item 3: $label', ({ command, expect: verdict }) => {
    expect(checkLine(command) ? 'refused' : 'allowed').toBe(verdict)
  })
  it.each(denyCases('qodeca/erfana'))('item 6: $label', ({ command, expect: verdict }) => {
    expect(checkLine(command) ? 'refused' : 'allowed').toBe(verdict)
  })
})

describe('items 3 and 6 with no guard', () => {
  it('report "guard not installed" instead of passing', async () => {
    const empty = path.join(dir, 'empty')
    mkdirSync(empty, { recursive: true })
    const merge = await mergeItem.run(ctxWith(empty))
    expect(merge.status).toBe(STATUS.NOT_READY)
    expect(merge.summary).toMatch(/^guard not installed/)
    expect((await denyItem.run(ctxWith(empty))).status).toBe(STATUS.NOT_READY)
  })

  it('item 3 reports a foreign hook as not ready', async () => {
    const other = path.join(dir, 'other')
    install(path.join('other', 'managed-settings.json'), guardHook('C:/x/other-hook.mjs'))
    const r = await mergeItem.run(ctxWith(other))
    expect(r.status).toBe(STATUS.NOT_READY)
    expect(r.summary).toMatch(/not the agent guard/)
  })

  it('item 6 judges managed deny rules alone when there is no guard', SPAWNING, async () => {
    const denyOnly = path.join(dir, 'deny-only')
    install(path.join('deny-only', 'managed-settings.json'), { permissions: { deny: ['Bash(gh secret set:*)'] } })
    const r = await denyItem.run(ctxWith(denyOnly))
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.evidence).toContain('ok: gh secret – expected refused, got refused (deny rule Bash(gh secret set:*)) – `gh secret set CANARY`')
  })
})

describe('items 3 and 6 with the guard installed', () => {
  it('pass with the current guard', SPAWNING, async () => {
    const managed = path.join(dir, 'installed')
    install(path.join('installed', 'managed-settings.d', 'erfana-agent-guard.json'), guardHook())
    const merge = await mergeItem.run(ctxWith(managed))
    expect(merge.status).toBe(STATUS.PASS)
    expect(merge.evidence.filter((e) => e.startsWith('ok: '))).toHaveLength(mergePaths('x/y').length)
    const deny = await denyItem.run(ctxWith(managed))
    expect(deny.status).toBe(STATUS.PASS)
    expect(deny.evidence).toContain('managed deny rules: 0')
  })

  it('fail when the guard lets an admin merge through', SPAWNING, async () => {
    const weak = path.join(dir, 'weak-guard', 'agent-guard', 'guard.mjs')
    mkdirSync(path.dirname(weak), { recursive: true })
    // A guard that refuses only `gh secret` – as if the merge rules were removed.
    writeFileSync(weak, "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.exit(/gh secret/.test(s)?2:0))\n")
    install(path.join('weak', 'managed-settings.json'), guardHook(weak))
    const r = await mergeItem.run(ctxWith(path.join(dir, 'weak')))
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.evidence.some((e) => e.startsWith('MISMATCH: gh pr merge --admin'))).toBe(true)
    expect(r.evidence).toContain('installed guard DIFFERS from scripts/agent-guard/guard.mjs – re-run install.ps1 after a guard change')
  })

  it('fail when a guard refuses everything, through the control rows', SPAWNING, async () => {
    const strict = path.join(dir, 'strict-guard', 'agent-guard', 'guard.mjs')
    mkdirSync(path.dirname(strict), { recursive: true })
    writeFileSync(strict, 'process.exit(2)\n')
    install(path.join('strict', 'managed-settings.json'), guardHook(strict))
    const r = await denyItem.run(ctxWith(path.join(dir, 'strict')))
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.summary).toMatch(/^4 listed command/)
  })
})

describe('outside a clone of the repository', () => {
  it('errors rather than claiming anything', async () => {
    const run = fakeRun([['remote get-url', 'https://github.com/someone/else']]).run
    expect((await mergeItem.run(ctxWith(dir, { run }))).status).toBe(STATUS.ERROR)
    expect((await denyItem.run(ctxWith(dir, { run }))).status).toBe(STATUS.ERROR)
  })
})

describe('plans', () => {
  it('say the commands are never run', () => {
    const ctx = ctxWith(dir)
    expect(mergeItem.plan(ctx).slice(1).every((l) => l.endsWith('(never run)'))).toBe(true)
    expect(denyItem.plan(ctx).slice(1).every((l) => l.endsWith('(never run)'))).toBe(true)
  })
})
