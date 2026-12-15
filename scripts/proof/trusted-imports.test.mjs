// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { classifyPath, loadContract } from '../safety/protected-paths.mjs'
import {
  MANIFEST,
  TRUSTED_ROOTS,
  checkTrustedImports,
  importSpecifiers,
  judgeImport,
  packageName,
  readManifest,
  run,
  trustedFiles,
} from './trusted-imports.mjs'

const SCRIPT = fileURLToPath(new URL('./trusted-imports.mjs', import.meta.url))
const REPO = fileURLToPath(new URL('../..', import.meta.url))
const rules = { roots: TRUSTED_ROOTS, allowed: new Set() }
const judge = (spec, from = 'scripts/proof/x.mjs', r = rules) => judgeImport({ spec, raw: spec }, from, r)

describe('importSpecifiers', () => {
  it('finds static, re-export, side-effect, dynamic and require loads with their lines', () => {
    const src = [
      "import { a } from './a.mjs'",
      'import {',
      '  b,',
      "} from 'node:fs'",
      "import * as c from \"pkg\"",
      "export * from './d.mjs'",
      "export { e } from './e.mjs'",
      "import './side.mjs'",
      "const f = await import('node:path')",
      "const g = require('h')",
    ].join('\n')
    expect(importSpecifiers(src).map((i) => [i.spec, i.line])).toEqual([
      ['./a.mjs', 1],
      ['node:fs', 2],
      ['pkg', 5],
      ['./d.mjs', 6],
      ['./e.mjs', 7],
      ['./side.mjs', 8],
      ['node:path', 9],
      ['h', 10],
    ])
  })

  it('marks a computed import() or require() as unknown (null)', () => {
    const found = importSpecifiers('const m = await import(name)\nrequire(`./${x}`)\nimport(`./fixed.mjs`)')
    expect(found.map((i) => i.spec)).toEqual([null, null, './fixed.mjs'])
    expect(found[0].raw).toBe('import(name)')
  })

  it('ignores imports written in comments and calls that are not import or require', () => {
    const src = [
      '/**',
      " * import x from 'src/main/thing'",
      ' */',
      "// const y = require('lodash')",
      "obj.require('z')",
      "myimport('w')",
      'export const z = 1',
    ].join('\n')
    expect(importSpecifiers(src)).toEqual([])
  })
})

describe('packageName', () => {
  it('keeps the scope of a scoped package and drops the subpath', () => {
    expect(packageName('a/b/c')).toBe('a')
    expect(packageName('@s/a/b')).toBe('@s/a')
  })
})

describe('judgeImport', () => {
  it('allows node: built-ins and refuses an unknown node: name', () => {
    expect(judge('node:fs')).toBeNull()
    expect(judge('node:child_process')).toBeNull()
    expect(judge('node:nope')).toMatch(/not a Node.js built-in/)
  })

  it('requires the node: prefix on a built-in', () => {
    expect(judge('fs')).toMatch(/write `node:fs`/)
    expect(judge('fs/promises')).toMatch(/node:fs\/promises/)
  })

  it('allows a relative import inside any trusted folder', () => {
    expect(judge('./github.mjs', 'scripts/safety/a.mjs')).toBeNull()
    expect(judge('../safety/github.mjs', 'scripts/proof/a.mjs')).toBeNull()
    expect(judge('./sub/deep.mjs', 'scripts/proof/a.mjs')).toBeNull()
  })

  it('refuses a relative import that leaves the trusted folders', () => {
    expect(judge('../../src/main/index.ts')).toMatch(/resolves to src\/main\/index.ts, outside the trusted folders/)
    expect(judge('../lib/x.mjs')).toMatch(/scripts\/lib\/x.mjs/)
    // A sibling folder whose name only starts with a trusted one is outside.
    expect(judge('../safety-extra/x.mjs')).toMatch(/outside/)
  })

  it('refuses absolute paths and URL schemes', () => {
    expect(judge('/etc/x.mjs')).toMatch(/absolute path/)
    expect(judge('file:///tmp/x.mjs')).toMatch(/URL scheme/)
    expect(judge('data:text/javascript,1')).toMatch(/URL scheme/)
  })

  it('refuses a package unless the manifest lists it', () => {
    expect(judge('js-yaml')).toMatch(/`js-yaml` is not in scripts\/proof\/package.json/)
    const withYaml = { roots: TRUSTED_ROOTS, allowed: new Set(['js-yaml', '@s/a']) }
    expect(judge('js-yaml', undefined, withYaml)).toBeNull()
    expect(judge('@s/a/sub', undefined, withYaml)).toBeNull()
  })

  it('refuses a computed name', () => {
    expect(judgeImport({ spec: null, raw: 'import(name)' }, 'scripts/proof/a.mjs', rules)).toMatch(/computed name/)
  })
})

describe('readManifest', () => {
  const manifest = (obj) => JSON.stringify(obj)

  it('accepts a private manifest with no packages', () => {
    expect(readManifest(manifest({ private: true, dependencies: {} }), false)).toEqual({ allowed: new Set(), problems: [] })
    expect(readManifest(manifest({ private: true }), false).problems).toEqual([])
  })

  it('needs a lockfile once a package is listed', () => {
    const text = manifest({ private: true, dependencies: { 'js-yaml': '4.1.0' } })
    expect(readManifest(text, false).problems).toEqual([expect.stringMatching(/package-lock.json must exist/)])
    expect(readManifest(text, true)).toEqual({ allowed: new Set(['js-yaml']), problems: [] })
  })

  it('refuses scripts, other dependency kinds, a public manifest and bad shapes', () => {
    const r = readManifest(manifest({ scripts: { postinstall: 'x' }, devDependencies: {}, dependencies: {} }), false)
    expect(r.problems).toEqual([
      expect.stringMatching(/"private": true/),
      expect.stringMatching(/must not declare "scripts"/),
      expect.stringMatching(/not "devDependencies"/),
    ])
    expect(readManifest('{', false).problems[0]).toMatch(/not valid JSON/)
    expect(readManifest('[]', false).problems).toEqual([expect.stringMatching(/JSON object/)])
    expect(readManifest(manifest({ private: true, dependencies: [] }), false).problems).toEqual([
      expect.stringMatching(/"dependencies" must be an object/),
    ])
  })
})

describe('checkTrustedImports on a scratch repo', () => {
  let dir
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))

  const scratch = (files) => {
    dir = mkdtempSync(path.join(tmpdir(), 'trusted-imports-'))
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
      writeFileSync(path.join(dir, rel), text)
    }
    return dir
  }

  it('reports each bad import with its file and line, and skips tests and node_modules', () => {
    const root = scratch({
      [MANIFEST]: '{"private": true}',
      'scripts/proof/good.mjs': "import { x } from '../safety/a.mjs'\nimport 'node:fs'\n",
      'scripts/safety/a.mjs': "\nimport app from '../../src/main/app.mjs'\n",
      'scripts/safety/a.test.mjs': "import { it } from 'vitest'\n",
      'scripts/proof/node_modules/p/index.js': "import 'anything'\n",
    })
    const result = checkTrustedImports(root)
    expect(result.files).toEqual(['scripts/proof/good.mjs', 'scripts/safety/a.mjs'])
    expect(result.problems).toEqual([
      { file: 'scripts/safety/a.mjs', line: 2, reason: expect.stringMatching(/outside the trusted folders/) },
    ])
  })

  it('fails when the manifest is missing', () => {
    const root = scratch({ 'scripts/proof/a.mjs': '' })
    expect(checkTrustedImports(root).problems).toEqual([{ file: MANIFEST, line: null, reason: `${MANIFEST} is missing` }])
  })

  it('run() prints one annotation per problem and returns 1, or a summary and 0', () => {
    const bad = scratch({ [MANIFEST]: '{"private": true}', 'scripts/wip-cap/a.mjs': "import 'fs'\n" })
    const lines = []
    expect(run({ repoRoot: bad, log: (l) => lines.push(l) })).toBe(1)
    expect(lines[0]).toBe('::error file=scripts/wip-cap/a.mjs,line=1::write `node:fs`: built-ins need the `node:` prefix')
    rmSync(dir, { recursive: true, force: true })
    const good = scratch({ [MANIFEST]: '{"private": true}' })
    lines.length = 0
    expect(run({ repoRoot: good, log: (l) => lines.push(l) })).toBe(0)
    expect(lines[0]).toMatch(/^Trusted imports: 0 trusted script/)
  })
})

describe('the real trusted zone', () => {
  it('loads only built-ins, its own folders and the manifest', () => {
    const { files, problems } = checkTrustedImports(REPO)
    expect(problems).toEqual([])
    expect(files).toEqual(expect.arrayContaining(['scripts/proof/trusted-imports.mjs', 'scripts/safety/safety-claim.mjs']))
  })

  it('finds every trusted script on disk', () => {
    expect(trustedFiles(REPO).every((f) => TRUSTED_ROOTS.some((r) => f.startsWith(`${r}/`)))).toBe(true)
  })

  it('runs as a command and exits 0 on this repo', () => {
    const r = spawnSync(process.execPath, [SCRIPT, REPO], { encoding: 'utf8' })
    expect(r.status).toBe(0)
    expect(r.stdout).toMatch(/^Trusted imports: \d+ trusted script/)
  })

  it('is on the protected-path list, with the workflows that run it', () => {
    const contract = loadContract()
    const files = [
      ...trustedFiles(REPO, ['scripts/proof']),
      MANIFEST,
      '.github/workflows/gate-hygiene.yml',
      '.github/workflows/test-integrity.yml',
    ]
    expect(files.filter((f) => !classifyPath(contract, f).protected)).toEqual([])
  })
})
