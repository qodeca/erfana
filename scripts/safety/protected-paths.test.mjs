// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { readFileSync } from 'node:fs'
import yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'
import {
  CONTRACT_FILE,
  classifyPath,
  compileContract,
  globToRegExp,
  loadContract,
  parseContractYaml,
  parseScalar,
  protectedFiles,
} from './protected-paths.mjs'

const contract = loadContract()
const groupOf = (p) => classifyPath(contract, p).group

describe('protected-path contract file', () => {
  it('reads exactly as js-yaml reads it', () => {
    const text = readFileSync(CONTRACT_FILE, 'utf8')
    expect(parseContractYaml(text)).toEqual(yaml.load(text))
  })

  it('compiles every glob in it', () => {
    expect(contract.groups.length).toBeGreaterThan(5)
    expect(contract.loosening.keys).toEqual(['allow', 'exclude', 'skip', 'quarantine', 'mask'])
  })
})

describe('A2 groups', () => {
  it.each([
    ['ci', ['.github/workflows/checks.yml', '.github/CODEOWNERS', '.github/actions/setup-node-with-retry/action.yml']],
    ['contract', ['contract/protected-paths.yml', 'contract/expected-settings.json', 'contract/autonomy-level.yml']],
    ['gates', ['scripts/safety/safety-claim.mjs', 'scripts/wip-cap/wip-cap.mjs', 'scripts/redteam/redteam.mjs', 'scripts/redteam/workflows/redteam-secrets.yml']],
    ['proof', ['scripts/proof/run.mjs', 'e2e/proof/a/b.ts', 'e2e/fixtures/x.md', 'e2e/screenshots/linux/a.png']],
    ['test-config', ['playwright.config.ts', 'vitest.config.ts', 'vitest.main.config.ts', 'stryker.config.mjs', 'stryker.conf.config.json',
      'vitest.main.projects.ts', 'vitest.workers.ts', 'scripts/test-cov.mjs', 'scripts/lib/test-cov-projects.mjs']],
    ['secret-scan', ['.gitleaksignore']],
    ['test-seams', ['src/shared/testing/clock.ts', 'src/main/ipc/registry.ts']],
    [
      'agent-instructions',
      ['CLAUDE.md', 'src/renderer/CLAUDE.md', 'AGENTS.md', 'SDLC.md', 'CODE_REVIEW.md', 'docs/claude-code/github-issues-protocol.md',
        'docs/testing/ai-agent-operating-model.md', 'docs/testing/ai-agent-operating-model-decisions.md'],
    ],
    ['agent-settings', ['.claude/settings.json', '.claude/skills/releasing-erfana/SKILL.md', '.codex/config.toml', '.mcp.json', 'scripts/agent-guard/guard.mjs']],
    ['runners-and-release', ['build/entitlements.mac.plist', 'electron-builder.yml', 'e2e/docker/Dockerfile', 'scripts/e2e-linux.sh', 'scripts/fuses.js', 'scripts/resign.js']],
  ])('%s matches its paths', (group, paths) => {
    for (const p of paths) expect([p, groupOf(p)]).toEqual([p, group])
  })

  it.each([
    'src/main/ipc/clipboard-handlers.ts', // a sibling of registry.ts
    'src/main/ipc/registry.test.ts',
    'src/shared/testingHelpers.ts', // not inside src/shared/testing/
    'docs/ci.md',
    'docs/testing/flake-ledger.md',
    'docs/testing/ai-agent-operating-model.md.bak', // `*.md` must end the name
    'CLAUDE.md.txt',
    'e2e/terminal.e2e.ts',
    'e2e/proofs/x.ts',
    'my.github/workflows/x.yml',
    'src/.github/x', // `.github/**` is anchored at the root
    'scripts/check-claims.mjs',
    'scripts/safety-notes.md',
    'playwright.config.js', // A2 lists *.config.ts only
    'package.json',
    'scripts/lib/test-cov-projects.test.mjs', // a test of the floors file, not the floors
    'vitest.ts.bak',
    'electron-builder.yml.bak',
    'buildx/a',
  ])('%s is not protected', (p) => {
    expect(classifyPath(contract, p)).toEqual({ protected: false, group: null, label: null, loosening: null })
  })

  it('accepts a leading ./ and lists protected files in input order', () => {
    expect(groupOf('./AGENTS.md')).toBe('agent-instructions')
    expect(protectedFiles(contract, ['README.md', 'SDLC.md', 'src/a.ts', '.github/x'])).toEqual(['SDLC.md', '.github/x'])
    expect(protectedFiles(contract, [])).toEqual([])
  })
})

describe('loosening paths', () => {
  it('labels masks, quarantine, workflows and the gitleaks allow list', () => {
    expect(classifyPath(contract, 'contract/masks.yml').loosening).toBe('**/masks.yml')
    expect(classifyPath(contract, 'quarantine.yml').loosening).toBe('**/quarantine.yml')
    expect(classifyPath(contract, '.github/workflows/new.yml').loosening).toBe('.github/workflows/**')
    expect(classifyPath(contract, '.gitleaksignore').loosening).toBe('.gitleaksignore')
    expect(classifyPath(contract, '.github/CODEOWNERS').loosening).toBeNull()
  })

  it('makes a loosening file protected even outside every group', () => {
    expect(classifyPath(contract, 'e2e/visual/masks.yml')).toEqual({
      protected: true, group: null, label: 'Loosening list', loosening: '**/masks.yml',
    })
    expect(classifyPath(contract, 'e2e/visual/masks.yaml').protected).toBe(false)
  })
})

describe('globToRegExp', () => {
  it.each([
    ['a/**', ['a/b', 'a/b/c'], ['a', 'ab/c', 'b/a/c']],
    ['**/x.md', ['x.md', 'a/x.md', 'a/b/x.md'], ['ax.md', 'x.mdx']],
    ['a/**/b', ['a/b', 'a/x/b', 'a/x/y/b'], ['a/xb', 'ab']],
    ['*.ts', ['a.ts'], ['a/b.ts', 'a.tsx']],
    ['v?.md', ['v1.md'], ['v12.md', 'v/.md']],
    ['a+b(c).$', ['a+b(c).$'], ['aab(c)x$']],
  ])('%s', (glob, yes, no) => {
    const re = globToRegExp(glob)
    for (const p of yes) expect([p, re.test(p)]).toEqual([p, true])
    for (const p of no) expect([p, re.test(p)]).toEqual([p, false])
  })

  it.each(['', 'a/{b,c}', 'a/[ab]', '!a', '/abs', 'a\\b', 'a**', '**b', 'a/**b'])('rejects %j', (glob) => {
    expect(() => globToRegExp(glob)).toThrow()
  })
})

describe('parseContractYaml', () => {
  it('reads mappings, lists, quotes, integers and comments', () => {
    const text = [
      '# top',
      'version: 1',
      'a:',
      '  b:',
      "    - 'x # not a comment'",
      '    - "y"',
      '    - plain/path.md # trailing comment',
      "  c: 'it''s'",
      'd:',
      '- top-level list',
    ].join('\r\n')
    const want = { version: 1, a: { b: ['x # not a comment', 'y', 'plain/path.md'], c: "it's" }, d: ['top-level list'] }
    expect(parseContractYaml(text)).toEqual(want)
    expect(parseContractYaml(text)).toEqual(yaml.load(text))
  })

  it.each([
    ['', /empty/],
    ['  a: 1', /must not be indented/],
    ['a: 1\na: 2', /duplicate key/],
    ['a:\n\t- x', /tabs/],
    ['a:', /has no value/],
    ['a: [x, y]', /unsupported value/],
    ['a: *ref', /unsupported value/],
    ['a: true', /unsupported value/],
    ['a: "esc\\n"', /unsupported value/],
    ['a:\n  - b: c', /plain values/],
    ['a:\n  -', /plain values/],
    ['just text', /expected "key:"/],
    ['a:\n    b: 1\n  c: 2', /unexpected indentation/],
  ])('rejects %j', (text, error) => {
    expect(() => parseContractYaml(text)).toThrow(error)
  })

  it('parseScalar names the line', () => {
    expect(() => parseScalar('a: b', 7)).toThrow(/line 7/)
  })
})

describe('compileContract', () => {
  const good = () => ({
    version: 1,
    protected: { g: { label: 'G', paths: ['a/**'] } },
    loosening: { paths: ['**/masks.yml'], keys: ['skip'] },
  })

  it('compiles a minimal contract', () => {
    const c = compileContract(good())
    expect(c.groups.map((g) => g.id)).toEqual(['g'])
    expect(classifyPath(c, 'a/b').label).toBe('G')
  })

  it.each([
    ['an unknown top key', (d) => { d.extra = 1 }, /unknown key/],
    ['another version', (d) => { d.version = 2 }, /version/],
    ['a list for protected', (d) => { d.protected = [] }, /must be a mapping/],
    ['no groups', (d) => { d.protected = {} }, /at least one group/],
    ['a group without a label', (d) => { d.protected.g.label = '' }, /label/],
    ['an unknown group key', (d) => { d.protected.g.skip = ['x'] }, /unknown key/],
    ['an empty path list', (d) => { d.protected.g.paths = [] }, /non-empty list/],
    ['a bad glob', (d) => { d.protected.g.paths = ['{a,b}'] }, /unsupported glob/],
    ['no loosening', (d) => { delete d.loosening }, /must be a mapping/],
    ['a key with a space', (d) => { d.loosening.keys = ['a b'] }, /single words/],
  ])('rejects %s', (_name, mutate, error) => {
    const d = good()
    mutate(d)
    expect(() => compileContract(d)).toThrow(error)
  })
})
