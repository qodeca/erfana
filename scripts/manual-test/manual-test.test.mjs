// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for `npm run manual`: the data, servers and case lists of docs/testing/manual/.
 *
 * Each test names the break it catches. Everything is written in a throw-away folder; the
 * `~/.erfana` and `~/erfana-manual` of the person who runs the tests are never touched.
 */

/* global fetch -- Node 24+ global */

import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertBase, baseDir, claimBase, inside } from './lib/paths.mjs'
import { startedPid } from './lib/serve.mjs'
import { checkProject, copyOf, fill, link, noise, plan, removeBase, resetProject, setup } from './lib/build.mjs'
import { backup, backupDir, restore, savedKeys } from './lib/backup.mjs'
import { choose, doneIn, faults, print, readCases, readHead } from './lib/cases.mjs'
import { LOGIN, makeServer } from './lib/servers.mjs'
import { loadProjects } from './cli.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DOCS = path.join(ROOT, 'docs/testing/manual')

let sandbox
let base

beforeEach(() => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-manual-')))
  base = path.join(sandbox, 'base')
})
afterEach(() => fs.rmSync(sandbox, { recursive: true, force: true }))

const write = (file, text) => fs.writeFileSync(path.join(base, file), text)
const read = (file) => fs.readFileSync(path.join(base, file), 'utf8')
const git = (dir, ...args) => execFileSync('git', ['-C', path.join(base, dir), '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' })

describe('the folder guard', () => {
  it('refuses a folder with files that the tool did not make (catches: a delete in a real folder)', () => {
    fs.mkdirSync(base)
    write('precious.txt', 'keep')
    expect(() => claimBase(base)).toThrow(/did not make it/)
    expect(() => removeBase(base)).toThrow(/did not make it/)
    expect(read('precious.txt')).toBe('keep')
  })

  it.skipIf(process.platform === 'win32')('refuses a base folder that is a link (catches: a delete through the link)', () => {
    const real = path.join(sandbox, 'real')
    claimBase(real)
    fs.symlinkSync(real, base)
    expect(() => assertBase(base)).toThrow(/is a link/)
  })

  it('refuses a path outside the base (catches: a `..` in a file definition)', () => {
    claimBase(base)
    expect(() => inside(base, '..', 'x')).toThrow(/is outside/)
    expect(() => inside(base)).toThrow(/is outside/)
  })

  it.skipIf(process.platform === 'win32')('refuses a path that leaves through a link (catches: a write into the target of a link)', () => {
    claimBase(base)
    fs.mkdirSync(path.join(sandbox, 'elsewhere'))
    fs.symlinkSync(path.join(sandbox, 'elsewhere'), path.join(base, 'door'))
    expect(() => inside(base, 'door', 'x.md')).toThrow(/through a link/)
  })

  it.skipIf(process.platform === 'win32')('resets no project folder that is a link (catches: a delete of the .git behind it)', () => {
    claimBase(base)
    const theirs = path.join(sandbox, 'theirs')
    fs.mkdirSync(path.join(theirs, '.git'), { recursive: true })
    fs.writeFileSync(path.join(theirs, 'README.md'), 'theirs')
    fs.symlinkSync(theirs, path.join(base, 'p'))
    expect(() => resetProject(base, { project: 'p', git: true, files: { 'README.md': { value: 'mine' } } })).toThrow(/is a link/)
    expect(fs.existsSync(path.join(theirs, '.git'))).toBe(true)
  })

  it.each([['-1'], ['0'], ['1'], ['x'], ['']])('knows no started server from the pid file %j (catches: a stop that hits other programs)', (text) => {
    claimBase(base)
    fs.mkdirSync(path.join(base, '.logs'), { recursive: true })
    expect(startedPid(base, 'pages')).toBeNull()
    fs.writeFileSync(path.join(base, '.logs', 'pages.pid'), text)
    expect(startedPid(base, 'pages')).toBeNull()
  })

  it('uses ~/erfana-manual, or the folder of ERFANA_MANUAL_DIR', () => {
    expect(baseDir({}, sandbox)).toBe(path.join(sandbox, 'erfana-manual'))
    expect(baseDir({ ERFANA_MANUAL_DIR: base }, sandbox)).toBe(base)
  })
})

describe('the test projects', () => {
  const project = (extra = {}) =>
    plan([{ project: 'p', neededBy: 'X-S1', git: true, files: { 'a.md': 'A\n', 'dir/b.md': 'B\n', 'c.md': copyOf('a.md'), ...extra } }])

  it('reset brings back files, branch and commit (catches: a reset that restores files only)', () => {
    const p = project()
    expect(setup(base, p)).toEqual([])
    const first = git('p', 'rev-parse', 'HEAD')
    write('p/a.md', 'changed')
    fs.rmSync(path.join(base, 'p/dir'), { recursive: true })
    fs.mkdirSync(path.join(base, 'p/empty/deep'), { recursive: true })
    write('p/new.md', 'new')
    git('p', 'switch', '-q', '-c', 'other')
    git('p', 'add', '-A')
    git('p', 'commit', '-qm', 'other')

    expect(resetProject(base, p.get('p'))).toEqual([])
    expect(git('p', 'rev-parse', 'HEAD')).toBe(first)
    expect(git('p', 'branch', '--format=%(refname:short)').trim()).toBe('main')
    expect(git('p', 'status', '--porcelain')).toBe('')
    expect(read('p/a.md')).toBe('A\n')
    expect(read('p/dir/b.md')).toBe('B\n')
    expect(fs.existsSync(path.join(base, 'p/new.md'))).toBe(false)
    expect(fs.existsSync(path.join(base, 'p/empty'))).toBe(false)
  })

  it('reset gets out of a merge conflict (catches: "cannot switch branch while merging")', () => {
    const p = project()
    setup(base, p)
    const change = (text) => {
      write('p/a.md', text)
      git('p', 'commit', '-qam', text)
    }
    git('p', 'switch', '-q', '-c', 'other')
    change('theirs')
    git('p', 'switch', '-q', 'main')
    change('ours')
    expect(() => git('p', 'merge', 'other')).toThrow()
    expect(resetProject(base, p.get('p'))).toEqual([])
    expect(checkProject(base, p.get('p'))).toEqual([])
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a file without read permission is reported and repaired', () => {
    const p = project()
    setup(base, p)
    fs.chmodSync(path.join(base, 'p/a.md'), 0)
    expect(checkProject(base, p.get('p')).map((x) => x.item)).toContain('p/a.md')
    resetProject(base, p.get('p'))
    expect(checkProject(base, p.get('p'))).toEqual([])
  })

  it('reset keeps the browser data of Erfana and the project stays clean (catches: signed-out test pages)', () => {
    const p = project()
    setup(base, p)
    fs.mkdirSync(path.join(base, 'p/.erfana/browser'), { recursive: true })
    write('p/.erfana/browser/data', 'keep')
    write('p/.erfana/settings.json', '{}')
    resetProject(base, p.get('p'))
    expect(read('p/.erfana/browser/data')).toBe('keep')
    expect(fs.existsSync(path.join(base, 'p/.erfana/settings.json'))).toBe(false)
    expect(checkProject(base, p.get('p'))).toEqual([])
  })

  it('check names each changed and each missing file (catches: a check of folders only)', () => {
    const p = project()
    setup(base, p)
    write('p/a.md', 'B\n')
    fs.rmSync(path.join(base, 'p/dir/b.md'))
    const found = checkProject(base, p.get('p')).map((x) => `${x.item} ${x.why}`)
    expect(found).toEqual(expect.arrayContaining(['p/a.md is changed', 'p/dir/b.md is missing', 'p/ git status is not clean']))
  })

  it('check reports a project that was never made', () => {
    claimBase(base)
    expect(checkProject(base, project().get('p'))[0]).toMatchObject({ item: 'p/', neededBy: 'X-S1' })
  })

  it('a file without its program is one problem, not a stop (catches: no data at all without ffmpeg)', () => {
    const p = project({ 'photo.png': { needs: ['no-such-program-x'], run: () => ['no-such-program-x'] } })
    expect(setup(base, p)).toEqual([{ item: 'p/photo.png', why: 'needs no-such-program-x', neededBy: 'X-S1' }])
    expect(read('p/a.md')).toBe('A\n')
  })

  it('refuses the same file from two modules', () => {
    const one = { project: 'p', neededBy: 'X', files: { 'a.md': '' } }
    expect(() => plan([one, one])).toThrow(/two times/)
  })

  it('makes a file of an exact size, and the same noise on each run', () => {
    const p = plan([{ project: 'q', neededBy: 'X', files: { 'big.md': fill(1001, 'line\n') } }])
    setup(base, p)
    expect(fs.statSync(path.join(base, 'q/big.md')).size).toBe(1001)
    expect(noise(50)).toEqual(noise(50))
  })

  it.skipIf(process.platform === 'win32')('never writes through a link of a project (catches: a changed link target)', () => {
    const p = plan([{ project: 'q', neededBy: 'X', files: { 'l.md': link('t.md'), 't.md': 'target' } }])
    setup(base, p)
    fs.rmSync(path.join(base, 'q/l.md'))
    fs.symlinkSync('/etc/hosts', path.join(base, 'q/l.md'))
    resetProject(base, p.get('q'))
    expect(fs.readlinkSync(path.join(base, 'q/l.md'))).toBe('t.md')
  })

  it('all project modules load and fit together', async () => {
    const all = await loadProjects()
    expect([...all.keys()]).toEqual(expect.arrayContaining(['smoke', 'proj-a', 'outside', 'exports']))
  })
})

describe('the backup of ~/.erfana', () => {
  let erfana
  beforeEach(() => {
    erfana = path.join(sandbox, '.erfana')
    fs.mkdirSync(erfana)
    fs.writeFileSync(path.join(erfana, 'settings.json'), 'mine')
    fs.writeFileSync(path.join(erfana, 'openai-api-key.enc'), 'key')
  })

  it('the first backup wins (catches: a second run that saves the changes of a test)', () => {
    backup(erfana)
    fs.writeFileSync(path.join(erfana, 'settings.json'), 'test')
    backup(erfana)
    expect(fs.readFileSync(path.join(backupDir(erfana), 'settings.json'), 'utf8')).toBe('mine')
  })

  it('brings a deleted key back (catches: a backup of settings.json only)', () => {
    backup(erfana)
    fs.rmSync(path.join(erfana, 'openai-api-key.enc'))
    expect(savedKeys(erfana)).toEqual([])
    restore(erfana)
    expect(savedKeys(erfana)).toEqual(['openai-api-key.enc'])
    expect(fs.existsSync(backupDir(erfana))).toBe(false)
  })

  it('never prints the content, and leaves an extra key to a person', () => {
    fs.rmSync(path.join(erfana, 'openai-api-key.enc'))
    backup(erfana)
    fs.writeFileSync(path.join(erfana, 'openai-api-key.enc'), 'test-key-content')
    const out = restore(erfana).join('\n')
    expect(out).toMatch(/LOOK\s+openai-api-key.enc/)
    expect(out).not.toContain('test-key-content')
    expect(savedKeys(erfana)).toEqual(['openai-api-key.enc'])
  })

  it('refuses to restore without a backup', () => {
    expect(() => restore(erfana)).toThrow(/no backup/)
  })
})

describe('the servers', () => {
  let server
  afterEach(() => new Promise((r) => (server ? server.close(r) : r())))
  async function open(name) {
    server = makeServer(name, base)
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    return `http://127.0.0.1:${server.address().port}`
  }

  it('the sign-in page needs the made-up sign-in', async () => {
    const url = await open('login')
    expect((await fetch(`${url}/private`)).status).toBe(401)
    const authorization = `Basic ${Buffer.from(`${LOGIN.user}:${LOGIN.word}`).toString('base64')}`
    expect((await fetch(`${url}/private`, { headers: { authorization } })).status).toBe(200)
  })

  it('a page server does not leave its folder (catches: a server that shows the home folder)', async () => {
    fs.mkdirSync(path.join(base, 'preview-test/web'), { recursive: true })
    write('secret.txt', 'secret')
    write('preview-test/web/index.html', 'home')
    const url = await open('pages')
    expect(await (await fetch(url)).text()).toBe('home')
    expect(await (await fetch(`${url}/..%2f..%2fsecret.txt`)).text()).not.toContain('secret')
  })

  it('says who it is, so that a stranger on the port is never stopped', async () => {
    expect(await (await fetch(`${await open('remote')}/__whoami`)).json()).toMatchObject({ name: 'remote', base })
  })
})

describe('the case tables', () => {
  const HEAD = '## AB-S1 – Title\n\n**Start:** x. **Covers:** AB-01, CD-02.\n\n| Case | P | Who | OS | Steps | Expected |\n|---|---|---|---|---|---|\n'
  const cases = (rows, head = HEAD) => {
    fs.mkdirSync(base, { recursive: true })
    write('c.md', head + rows.join('\n'))
    return readCases(base)
  }
  const A = '| AB-S1.1 | 1 | Agent | any | Open `a \\| b` | It opens |'

  it('the tables of the repository have no fault', () => {
    expect(faults(readCases(DOCS))).toEqual([])
  })

  it('every feature of the inventory has a case, except the removed ones (catches: a new feature with no case)', () => {
    const covered = new Set(readCases(DOCS).flatMap((c) => c.scenario.covers))
    const inventory = fs.readFileSync(path.join(ROOT, 'docs/user-guide/feature-inventory.md'), 'utf8')
    const ids = [...inventory.matchAll(/^\| ([A-Z]+-\d+) \|/gm)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(150)
    expect(ids.filter((i) => !covered.has(i) && !['TERM-13', 'SET-14'].includes(i))).toEqual([])
  })

  it('reads a cell with an escaped bar as one cell', () => {
    const all = cases([A])
    expect(faults(all)).toEqual([])
    expect(print(choose(all))).toContain('Open `a | b`')
  })

  it.each([
    ['an ID that is used two times', [A, A], /two times/],
    ['a missing column', ['| AB-S1.1 | 1 | Agent | Open | It opens |'], /5 columns/],
    ['a row of another scenario', ['| AB-S2.1 | 1 | Agent | any | x | y |'], /another scenario/],
    ['a needed row that is not above', ['| AB-S1.2 | 1 | Agent | any | **After AB-S1.1.** x | y |', A], /not above/],
    ['an agent that needs a person', ['| AB-S1.1 | 1 | Person | any | x | y |', '| AB-S1.2 | 1 | Agent | any | **After AB-S1.1.** x | y |'], /needs the Person case/]
  ])('finds %s', (_name, rows, text) => {
    expect(faults(cases(rows)).join('\n')).toMatch(text)
  })

  it('gives the needed rows too, and says that they are only for the state', () => {
    const all = cases([A, '| AB-S1.2 | 3 | Agent | mac | **After AB-S1.1.** x | y |', '| AB-S1.3 | 1 | Agent | win | x | y |'])
    const some = choose(all, { ids: ['AB-S1.2'] })
    expect(some.map((c) => [c.id, c.onlyForState])).toEqual([['AB-S1.1', true], ['AB-S1.2', false]])
    expect(print(some)).toContain('write no result for them: AB-S1.1')
  })

  it('shows the notes of a chapter one time, before its first scenario (catches: rows without their setup)', () => {
    const all = cases([A, '', '## AB-S2 – Next', '', '**Start:** x. **Covers:** AB-01.', '', '| AB-S2.1 | 1 | Agent | any | x | y |'], `<!--\nSPDX\n-->\n\n# Chapter\n\nStart the server.\n\n**Contents:** long list\n\n${HEAD}`)
    const text = print(all, (file) => readHead(base, file))
    expect(text.match(/Start the server\./g)).toHaveLength(1)
    expect(text.indexOf('Start the server.')).toBeLessThan(text.indexOf('## AB-S1'))
    expect(text).not.toMatch(/SPDX|long list/)
  })

  it('chooses by priority, system and feature, and leaves out finished cases', () => {
    const all = cases([A, '| AB-S1.2 | 3 | Agent | mac | x | y |', '| AB-S1.3 | 1 | Person | win | x | y |'])
    const ids = (o) => choose(all, o).map((c) => c.id)
    expect(ids({ p: 1 })).toEqual(['AB-S1.1', 'AB-S1.3'])
    expect(ids({ os: 'mac' })).toEqual(['AB-S1.1', 'AB-S1.2'])
    expect(ids({ who: 'Agent', feature: 'CD-02' })).toEqual(['AB-S1.1', 'AB-S1.2'])
    expect(ids({ feature: 'ZZ-01' })).toEqual([])
    expect(ids({ done: doneIn('| AB-S1.1 | PASS | seen |\n| AB-S1.2 | | |') })).toEqual(['AB-S1.2', 'AB-S1.3'])
  })
})
