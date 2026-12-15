// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkRepo,
  checkText,
  hygieneFiles,
  judgeUses,
  run,
  stripComment,
  topLevelBlock,
  triggers,
  usesValues,
} from './workflow-hygiene.mjs'

const SCRIPT = fileURLToPath(new URL('./workflow-hygiene.mjs', import.meta.url))
const REPO = fileURLToPath(new URL('../..', import.meta.url))
const SHA = 'a'.repeat(40)
const rules = (text, kind = 'workflow') => checkText(text, kind).map((f) => `${f.level}:${f.rule}`)

const workflow = (on, extra = '') =>
  ['name: T', on, 'permissions:', '  contents: read', 'jobs:', '  j:', '    runs-on: ubuntu-latest', '    steps:', extra]
    .filter(Boolean)
    .join('\n')

describe('stripComment', () => {
  it('drops a comment that starts a word, keeps a # inside quotes or a word', () => {
    expect(stripComment('uses: a/b@x # v1')).toBe('uses: a/b@x ')
    expect(stripComment("run: echo '# not a comment'")).toBe("run: echo '# not a comment'")
    expect(stripComment('key: a#b')).toBe('key: a#b')
  })
})

describe('judgeUses', () => {
  it('passes a full SHA, a local path and a Docker digest', () => {
    expect(judgeUses(`actions/checkout@${SHA}`)).toBeNull()
    expect(judgeUses(`org/repo/.github/workflows/x.yml@${SHA}`)).toBeNull()
    expect(judgeUses('./.github/actions/setup')).toBeNull()
    expect(judgeUses(`docker://alpine@sha256:${'b'.repeat(64)}`)).toBeNull()
  })

  it('fails a tag, a branch, a short SHA, no ref and an undigested image', () => {
    expect(judgeUses('actions/checkout@v4')).toMatch(/pinned to `v4`/)
    expect(judgeUses('actions/checkout@main')).toMatch(/pinned to `main`/)
    expect(judgeUses('actions/checkout@3d3c42e')).toMatch(/not a 40-character/)
    expect(judgeUses(`actions/checkout@${'A'.repeat(40)}`)).toMatch(/not a 40-character/)
    expect(judgeUses('actions/checkout')).toMatch(/no `@<commit-sha>`/)
    expect(judgeUses('docker://alpine:3.20')).toMatch(/without an `@sha256:` digest/)
  })
})

describe('usesValues', () => {
  it('reads step, job and quoted forms and skips comments', () => {
    const text = [
      '# uses: commented/out@v1',
      `      - uses: a/b@${SHA} # v1`,
      `    uses: "c/d/.github/workflows/x.yml@${SHA}"`,
      "      - name: x\n        uses: './local'",
    ].join('\n')
    expect(usesValues(text).map((u) => [u.n, u.value])).toEqual([
      [2, `a/b@${SHA}`],
      [3, `c/d/.github/workflows/x.yml@${SHA}`],
      [5, './local'],
    ])
  })
})

describe('triggers and topLevelBlock', () => {
  it('reads block, list, inline and quoted forms of on:', () => {
    expect(triggers('on:\n  push:\n    branches: [develop]\n  pull_request:\njobs: {}')).toEqual(['push', 'pull_request'])
    expect(triggers('on:\n  - push\n  - workflow_run\n')).toEqual(['push', 'workflow_run'])
    expect(triggers('on: [push, pull_request_target]\n')).toEqual(['push', 'pull_request_target'])
    expect(triggers('on: push\n')).toEqual(['push'])
    expect(triggers('"on":\n  schedule:\n    - cron: "0 0 * * *"\n')).toEqual(['schedule'])
    expect(triggers('name: x\n')).toEqual([])
  })

  it('does not read a trigger name from inside a run script', () => {
    const text = workflow('on:\n  push:', "      - run: grep 'pull_request_target:' .github/workflows/")
    expect(triggers(text)).toEqual(['push'])
    expect(rules(text)).toEqual([])
  })

  it('stops a block at the next top-level key', () => {
    expect(topLevelBlock('permissions:\n  contents: read\njobs:\n  a: 1\n', 'permissions').lines.map((l) => l.text)).toEqual([
      '  contents: read',
    ])
    expect(topLevelBlock('permissions: {}\n', 'permissions')).toMatchObject({ inline: '{}', lines: [] })
  })
})

describe('checkText', () => {
  it('passes a clean workflow', () => {
    expect(rules(workflow('on:\n  pull_request:', `      - uses: actions/checkout@${SHA}`))).toEqual([])
  })

  it('fails an unpinned action, with its line', () => {
    const found = checkText(workflow('on: push', '      - uses: actions/checkout@v4'), 'workflow')
    expect(found).toEqual([{ rule: 'unpinned', line: 9, level: 'error', message: expect.stringMatching(/pinned to `v4`/) }])
  })

  it('fails a workflow with no top-level permissions; job-level ones do not count', () => {
    const text = 'on: push\njobs:\n  j:\n    permissions:\n      contents: read\n    runs-on: x\n'
    expect(rules(text)).toEqual(['error:no-permissions'])
  })

  it('fails write-all and read-all at any level', () => {
    expect(rules('on: push\npermissions: write-all\n')).toEqual(['error:broad-permissions'])
    expect(rules(workflow('on: push').replace('    steps:', "    permissions: 'read-all'\n    steps:"))).toEqual([
      'error:broad-permissions',
    ])
  })

  it('warns, without failing, on a top-level write grant', () => {
    expect(rules('on: push\npermissions:\n  contents: write # release assets\n')).toEqual(['warning:top-level-write'])
  })

  it('fails a pull_request_target trigger in every form', () => {
    expect(rules(workflow('on:\n  pull_request_target:\n    types: [opened]'))).toEqual(['error:pull-request-target'])
    expect(rules(workflow('on: [push, pull_request_target]'))).toEqual(['error:pull-request-target'])
  })

  it('fails a workflow_run job that checks out or fetches the triggering head', () => {
    const on = 'on:\n  workflow_run:\n    workflows: [U]\n    types: [completed]'
    const checkout = `      - uses: actions/checkout@${SHA}\n        with:\n          ref: \${{ github.event.workflow_run.head_sha }}`
    expect(rules(workflow(on, checkout))).toEqual(['error:workflow-run-checkout'])
    const fetch = '      - run: git fetch origin ${{ github.event.workflow_run.head_branch }}'
    expect(rules(workflow(on, fetch))).toEqual(['error:workflow-run-checkout'])
    const prCheckout = '      - run: gh pr checkout ${{ github.event.pull_request.head.ref }}'
    expect(rules(workflow(on, prCheckout))).toEqual(['error:workflow-run-checkout'])
  })

  it('lets a workflow_run job read the head SHA to bind its inputs, and a pull_request job check out the PR', () => {
    const bind = '      - run: test "$SHA" = "${{ github.event.workflow_run.head_sha }}"'
    expect(rules(workflow('on:\n  workflow_run:\n    workflows: [U]', bind))).toEqual([])
    const prRef = `      - uses: actions/checkout@${SHA}\n        with:\n          ref: \${{ github.event.pull_request.head.sha }}`
    expect(rules(workflow('on:\n  pull_request:', prRef))).toEqual([])
  })

  it('checks only pins in a composite action', () => {
    expect(rules('runs:\n  using: composite\n  steps:\n    - uses: a/b@v1\n', 'action')).toEqual(['error:unpinned'])
  })
})

describe('checkRepo on a scratch repo', () => {
  let dir
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))

  const scratch = (files) => {
    dir = mkdtempSync(path.join(tmpdir(), 'workflow-hygiene-'))
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
      writeFileSync(path.join(dir, rel), text)
    }
    return dir
  }

  it('finds workflows and nested composite actions, ignoring other files', () => {
    const root = scratch({
      '.github/workflows/a.yml': workflow('on: push'),
      '.github/workflows/b.yaml': workflow('on: push'),
      '.github/workflows/README.md': '',
      '.github/actions/x/action.yml': 'runs:\n  using: composite\n  steps:\n    - uses: a/b@main\n',
      '.github/actions/y/nested/action.yaml': 'runs: {}\n',
    })
    expect(hygieneFiles(root)).toEqual([
      { file: '.github/actions/x/action.yml', kind: 'action' },
      { file: '.github/actions/y/nested/action.yaml', kind: 'action' },
      { file: '.github/workflows/a.yml', kind: 'workflow' },
      { file: '.github/workflows/b.yaml', kind: 'workflow' },
    ])
    expect(checkRepo(root).findings.map((f) => `${f.file}:${f.rule}`)).toEqual(['.github/actions/x/action.yml:unpinned'])
  })

  it('run() returns 1 on an error, 0 on warnings only, and throws with no workflows', () => {
    const lines = []
    const log = (l) => lines.push(l)
    expect(run({ repoRoot: scratch({ '.github/workflows/a.yml': 'on: push\n' }), log })).toBe(1)
    expect(lines).toEqual([
      expect.stringMatching(/^::error file=\.github\/workflows\/a\.yml::no-permissions: /),
      'Workflow hygiene: 1 file(s), 1 error(s), 0 warning(s).',
    ])
    rmSync(dir, { recursive: true, force: true })
    expect(run({ repoRoot: scratch({ '.github/workflows/a.yml': 'on: push\npermissions:\n  contents: write\n' }), log })).toBe(0)
    rmSync(dir, { recursive: true, force: true })
    expect(() => run({ repoRoot: scratch({}), log })).toThrow(/no workflow files/)
  })
})

describe('the real workflows', () => {
  const files = hygieneFiles(REPO)

  it('have no hygiene errors', () => {
    expect(checkRepo(REPO).findings.filter((f) => f.level === 'error')).toEqual([])
  })

  // The line reader must see exactly what GitHub sees: compare it with a full
  // YAML parse of every real file, so a style it cannot read fails here.
  it.each(files.map((f) => [f.file]))('%s: the line reader finds the same uses: and triggers as a YAML parse', (file) => {
    const text = readFileSync(path.join(REPO, file), 'utf8')
    const doc = yaml.load(text)
    const steps = (list) => (list ?? []).map((s) => s.uses).filter(Boolean)
    const parsed = file.includes('/actions/')
      ? steps(doc.runs?.steps)
      : Object.values(doc.jobs ?? {}).flatMap((j) => [j.uses, ...steps(j.steps)].filter(Boolean))
    expect(usesValues(text).map((u) => u.value).sort()).toEqual(parsed.sort())
    if (!file.includes('/actions/')) {
      const on = doc.on ?? doc.true
      const names = typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on)
      expect(triggers(text).sort()).toEqual(names.sort())
    }
  })

  it('runs as a command and exits 0 on this repo', () => {
    const r = spawnSync(process.execPath, [SCRIPT, REPO], { encoding: 'utf8' })
    expect(r.status).toBe(0)
    expect(r.stdout).toMatch(/Workflow hygiene: \d+ file\(s\), 0 error\(s\)/)
  })
})
