// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for `npm run manual`: the data, servers and case lists of docs/testing/manual/.
 *
 * Each test names the break it catches. Everything is written in a throw-away folder; the
 * `~/.erfana` and `.local/erfana-manual` of the person who runs the tests are never touched.
 */

/* global fetch -- Node 24+ global */

import { Buffer } from 'node:buffer'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assertBase, baseDir, claimBase, inside } from './lib/paths.mjs'
import { makeCertificate, startedPid, stopAll, waitUntilGone } from './lib/serve.mjs'
import { checkProject, copyOf, fill, link, noise, plan, programPath, removeBase, resetProject, setup } from './lib/build.mjs'
import { backup, backupDir, restore, savedKeys } from './lib/backup.mjs'
import { checkFilters, choose, doneIn, faults, print, readCases, readHead } from './lib/cases.mjs'
import { LOGIN, SERVERS, makeServer } from './lib/servers.mjs'
import { loadProjects } from './cli.mjs'
import { assertRoundName } from './lib/record.mjs'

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

// 'junction' is the folder link that Windows makes without special rights. Other systems ignore the word.
describe('the folder guard', () => {
  it('refuses a folder with files that the tool did not make (catches: a delete in a real folder)', () => {
    fs.mkdirSync(base)
    write('precious.txt', 'keep')
    expect(() => claimBase(base)).toThrow(/did not make it/)
    expect(() => removeBase(base)).toThrow(/did not make it/)
    expect(read('precious.txt')).toBe('keep')
  })

  it('refuses a base folder that is a link (catches: a delete through the link)', () => {
    const real = path.join(sandbox, 'real')
    claimBase(real)
    fs.symlinkSync(real, base, 'junction')
    expect(() => assertBase(base)).toThrow(/is a link/)
  })

  it('refuses a path outside the base (catches: a `..` in a file definition)', () => {
    claimBase(base)
    expect(() => inside(base, '..', 'x')).toThrow(/is outside/)
    expect(() => inside(base)).toThrow(/is outside/)
  })

  it('refuses a path that leaves through a link (catches: a write into the target of a link)', () => {
    claimBase(base)
    fs.mkdirSync(path.join(sandbox, 'elsewhere'))
    fs.symlinkSync(path.join(sandbox, 'elsewhere'), path.join(base, 'door'), 'junction')
    expect(() => inside(base, 'door', 'x.md')).toThrow(/through a link/)
  })

  it('resets no project folder that is a link (catches: a delete of the .git behind it)', () => {
    claimBase(base)
    const theirs = path.join(sandbox, 'theirs')
    fs.mkdirSync(path.join(theirs, '.git'), { recursive: true })
    fs.writeFileSync(path.join(theirs, 'README.md'), 'theirs')
    fs.symlinkSync(theirs, path.join(base, 'p'), 'junction')
    expect(() => resetProject(base, { project: 'p', git: true, files: { 'README.md': { value: 'mine' } } })).toThrow(/is a link/)
    expect(fs.existsSync(path.join(theirs, '.git'))).toBe(true)
  })

  it.each(['link', 'file'])('resets no project whose .git is a %s (catches: a delete of the branches of another repository)', (kind) => {
    claimBase(base)
    git('..', 'init', '-q', '-b', 'main', 'theirs')
    const theirs = path.join('..', 'theirs')
    git(theirs, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'x')
    git(theirs, '-c', 'tag.gpgsign=false', 'tag', 'test-data')
    git(theirs, 'branch', 'work')
    const gitDir = path.join(sandbox, 'theirs/.git')
    fs.writeFileSync(path.join(gitDir, 'index.lock'), '')
    fs.mkdirSync(path.join(base, 'p'))
    write('p/a.md', 'changed')
    if (kind === 'link') fs.symlinkSync(gitDir, path.join(base, 'p/.git'), 'junction')
    else write('p/.git', `gitdir: ${gitDir}\n`)

    expect(() => resetProject(base, { project: 'p', git: true, files: {}, untracked: {}, history: [], neededBy: [] })).toThrow(/another repository/)
    expect(git(theirs, 'branch', '--format=%(refname:short)').trim().split('\n')).toEqual(['main', 'work'])
    expect(fs.existsSync(path.join(gitDir, 'index.lock'))).toBe(true)
    expect(read('p/a.md')).toBe('changed')
  })

  it.each([['-1'], ['0'], ['1'], ['x'], ['']])('knows no started server from the pid file %j (catches: a stop that hits other programs)', (text) => {
    claimBase(base)
    fs.mkdirSync(path.join(base, '.logs'), { recursive: true })
    expect(startedPid(base, 'pages')).toBeNull()
    fs.writeFileSync(path.join(base, '.logs', 'pages.pid'), text)
    expect(startedPid(base, 'pages')).toBeNull()
  })

  it('uses .local/erfana-manual of this checkout, or the folder of ERFANA_MANUAL_DIR', () => {
    expect(baseDir({}, sandbox)).toBe(path.join(sandbox, '.local/erfana-manual'))
    expect(baseDir({})).toBe(path.join(ROOT, '.local/erfana-manual'))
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

  describe('files that a program makes', () => {
    /** A program that writes `text`, and then ends with `code`. */
    const program = (text, code = 0) => ({
      needs: ['node'],
      run: (out) => ['node', '-e', `require('fs').writeFileSync(process.argv[1], ${JSON.stringify(text)}); process.exit(${code})`, out]
    })
    const set = (value) => setup(base, plan([{ project: 'q', neededBy: 'X', files: { 'made.txt': value } }]))
    const kept = () => fs.readdirSync(path.join(base, '.cache'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name)

    it('a program that fails leaves no half file for the next run (catches: a broken picture that counts as ready)', () => {
      expect(set(program('half', 3))).toHaveLength(1)
      expect(kept()).toEqual([])
      expect(fs.existsSync(path.join(base, 'q/made.txt'))).toBe(false)
      expect(fs.readdirSync(path.join(base, '.cache/q'), { recursive: true }).filter((n) => String(n).includes('making'))).toEqual([])
    })

    it('a changed command makes the file again (catches: an old file after an update of the tool)', () => {
      expect(set(program('one'))).toEqual([])
      expect(read('q/made.txt')).toBe('one')
      expect(set(program('two'))).toEqual([])
      expect(read('q/made.txt')).toBe('two')
    })
  })

  it('changes only its own repository when GIT_DIR names another one (catches: a commit in the repository of a git hook)', () => {
    fs.mkdirSync(base)
    git('..', 'init', '-q', '-b', 'main', 'theirs')
    fs.rmdirSync(base)
    const theirs = path.join(sandbox, 'theirs/.git')
    const files = () => fs.readdirSync(theirs, { recursive: true }).sort()
    const [before, config] = [files(), fs.readFileSync(path.join(theirs, 'config'), 'utf8')]
    vi.stubEnv('GIT_DIR', theirs)
    vi.stubEnv('GIT_WORK_TREE', path.dirname(theirs))
    let problems
    try {
      problems = setup(base, project())
    } finally {
      vi.unstubAllEnvs()
    }
    expect(problems).toEqual([])
    expect(files()).toEqual(before)
    expect(fs.readFileSync(path.join(theirs, 'config'), 'utf8')).toBe(config)
    expect(git('p', 'tag').trim()).toBe('test-data')
  })

  it('never takes the repository above the base folder for the project (catches: a check that asks another repository)', () => {
    const p = plan([{ project: 'p', neededBy: 'X-S1', git: true, files: {} }])
    setup(base, p)
    fs.renameSync(path.join(base, 'p/.git'), path.join(sandbox, '.git'))
    fs.writeFileSync(path.join(sandbox, '.git/info/exclude'), '*\n')
    expect(checkProject(base, p.get('p')).map((x) => x.why)).toEqual(['git status is not clean', 'git is not on the first commit'])
  })

  it('says that git is needed (catches: "cannot read properties of null")', () => {
    const before = process.env.PATH
    process.env.PATH = sandbox
    try {
      expect(() => setup(base, project())).toThrow('needs git')
    } finally {
      process.env.PATH = before
    }
  })

  it.each([['EPERM'], ['EBUSY']])('a folder that Erfana holds (%s) is not deleted, and the text says what to do', (code) => {
    claimBase(base)
    const held = () => {
      throw Object.assign(new Error(`${code}: rename`), { code })
    }
    expect(() => removeBase(base, { rename: held })).toThrow(/^Close Erfana and try again\.$/)
    expect(fs.existsSync(base)).toBe(true)
    expect(() => removeBase(base, { remove: held })).toThrow(/^Close Erfana, then delete the rest by hand: /)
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

  it.each([
    ['far into it', 2_000_000],
    ['in its last byte', 2_500_000]
  ])('sees a change %s that keeps the size of a large file (catches: a look at the first line only)', (_where, at) => {
    const p = plan([{ project: 'q', neededBy: 'X', files: { 'big.md': fill(2_500_001, 'a line of text\n') } }])
    claimBase(base)
    expect(resetProject(base, p.get('q'))).toEqual([])
    expect(checkProject(base, p.get('q'))).toEqual([])
    const file = path.join(base, 'q/big.md')
    const first = fs.readFileSync(file)
    const fd = fs.openSync(file, 'r+')
    fs.writeSync(fd, '#', at)
    fs.closeSync(fd)

    expect(checkProject(base, p.get('q')).map((x) => `${x.item} ${x.why}`)).toEqual(['q/big.md is changed'])
    expect(resetProject(base, p.get('q'))).toEqual([])
    expect(fs.readFileSync(file).equals(first)).toBe(true)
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

  it('starts with an empty folder after a stopped run (catches: a removed key that comes back)', () => {
    const partial = `${backupDir(erfana)}.partial`
    fs.mkdirSync(partial)
    fs.writeFileSync(path.join(partial, 'gemini-api-key.enc'), 'removed since')
    backup(erfana)
    expect(fs.readdirSync(backupDir(erfana)).sort()).toEqual(['openai-api-key.enc', 'settings.json'])
  })

  it.each([
    ['a folder with other files', (partial) => {
      fs.mkdirSync(partial)
      fs.writeFileSync(path.join(partial, 'precious.txt'), 'keep')
    }],
    ...(process.platform === 'win32' ? [] : [['a link', (partial) => {
      fs.mkdirSync(path.join(sandbox, 'theirs'))
      fs.writeFileSync(path.join(sandbox, 'theirs', 'settings.json'), 'keep')
      fs.symlinkSync(path.join(sandbox, 'theirs'), partial, 'junction')
    }]])
  ])('deletes nothing when the folder of a stopped run is %s', (_name, make) => {
    const partial = `${backupDir(erfana)}.partial`
    make(partial)
    const files = fs.readdirSync(partial)
    expect(() => backup(erfana)).toThrow(/not a folder of this tool/)
    expect(fs.readdirSync(partial)).toEqual(files)
    expect(fs.existsSync(backupDir(erfana))).toBe(false)
  })

  it('restores after ~/.erfana was deleted, warns before it writes, and can do it again', () => {
    backup(erfana)
    fs.rmSync(erfana, { recursive: true })
    const say = vi.fn(() => expect(fs.existsSync(erfana)).toBe(false))
    const out = restore(erfana, say).join('\n')
    expect(say).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Close Erfana first.'))
    expect(fs.readFileSync(path.join(erfana, 'settings.json'), 'utf8')).toBe('mine')
    expect(out).toContain(`to restore it again, rename it to ${backupDir(erfana)}`)

    fs.renameSync(`${backupDir(erfana)}.restored`, backupDir(erfana))
    fs.rmSync(path.join(erfana, 'settings.json'))
    restore(erfana, say.mockImplementation(() => {}))
    expect(fs.readFileSync(path.join(erfana, 'settings.json'), 'utf8')).toBe('mine')
  })

  it('brings a deleted key back (catches: a backup of settings.json only)', () => {
    backup(erfana)
    fs.rmSync(path.join(erfana, 'openai-api-key.enc'))
    expect(savedKeys(erfana)).toEqual([])
    restore(erfana, () => {})
    expect(savedKeys(erfana)).toEqual(['openai-api-key.enc'])
    expect(fs.existsSync(backupDir(erfana))).toBe(false)
  })

  it('never prints the content, and leaves an extra key to a person', () => {
    fs.rmSync(path.join(erfana, 'openai-api-key.enc'))
    backup(erfana)
    fs.writeFileSync(path.join(erfana, 'openai-api-key.enc'), 'test-key-content')
    const out = restore(erfana, () => {}).join('\n')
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

  it('waits until a stopped server is gone (catches: a delete while the server holds its files)', async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
    await expect(waitUntilGone(child.pid, 'pages', 1)).rejects.toThrow('pages does not stop')
    child.kill()
    await waitUntilGone(child.pid, 'pages')
    expect(() => process.kill(child.pid, 0)).toThrow()
  })

  it('stopAll: a server of this folder that was left stops the delete; one of another folder does not', async () => {
    const stop = async (_base, name) => `LEFT     ${name}`
    const left = (at) => stopAll(base, { stop, whoIs: async (name) => (name === 'term' ? { name, pid: 1, base: at } : null) })
    await expect(left(base)).rejects.toThrow(/server term on port 8128 still uses/)
    expect(await left('/elsewhere')).toHaveLength(Object.keys(SERVERS).length)
  })

  it.skipIf(!programPath('openssl'))('makes a new certificate after 25 days (catches: one that ends in the middle of a round)', () => {
    const file = path.join(base, '.certs/cert.pem')
    const day = 24 * 60 * 60 * 1000
    makeCertificate(base)
    const first = fs.readFileSync(file, 'utf8')
    makeCertificate(base, Date.now() + 24 * day)
    expect(fs.readFileSync(file, 'utf8')).toBe(first)
    makeCertificate(base, Date.now() + 26 * day)
    expect(fs.readFileSync(file, 'utf8')).not.toBe(first)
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

  it('reads a chapter with Windows line ends (catches: no scenario found after a checkout on Windows)', () => {
    const chapter = `# Title\n\n**Contents:** none.\n\nIntro.\n\n${HEAD}${A}\n`
    fs.mkdirSync(base, { recursive: true })
    write('win.md', chapter.replaceAll('\n', '\r\n'))
    const all = readCases(base)
    expect(faults(all)).toEqual([])
    expect(all[0].scenario).toMatchObject({ title: 'AB-S1 – Title', covers: ['AB-01', 'CD-02'] })
    expect(readHead(base, 'win.md')).toBe('# Title\n\n\nIntro.')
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

  it.each([
    ['--os', { os: 'macos' }, /--os "macos" is not known.*mac/],
    ['--who', { who: 'agent' }, /--who "agent" is not known.*Agent, Person/],
    ['--p', { p: '4' }, /--p "4" is not known/],
    ['--feature', { feature: 'ZZ-01' }, /no case covers the feature "ZZ-01"/],
    ['a case ID', { ids: ['AB-S1', 'AB-S9'] }, /^no case AB-S9\./]
  ])('refuses a wrong %s (catches: "No case fits" for a typing mistake)', (_name, filters, text) => {
    expect(() => checkFilters(cases([A]), filters)).toThrow(text)
  })

  it('takes every right filter value', () => {
    expect(() => checkFilters(cases([A]), { ids: ['AB', 'AB-S1', 'AB-S1.1'], p: '1', who: 'Agent', os: 'win', feature: 'CD-02' })).not.toThrow()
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

describe('the command line', () => {
  /** Runs the tool with a home folder of its own. */
  const run = (args, env = {}) =>
    spawnSync(process.execPath, [path.join(ROOT, 'scripts/manual-test/cli.mjs'), ...args], {
      encoding: 'utf8',
      env: { ...process.env, HOME: sandbox, USERPROFILE: sandbox, ERFANA_MANUAL_DIR: base, ...env }
    })

  it('setup with a wrong name writes nothing (catches: a file in the home folder after an error)', () => {
    const r = run(['setup', 'no-such-project'])
    expect([r.status, r.stderr]).toEqual([1, expect.stringContaining('no project no-such-project')])
    expect(fs.readdirSync(sandbox)).toEqual([])
  })

  it.each([
    [['cases', '--os', 'macos'], /--os "macos"/],
    [['cases', 'NOPE-S1'], /no case NOPE-S1/],
    [['cases', '--todo', 'no-such-file.md'], /no results file/],
    [['cases', '--wrong'], /--wrong/]
  ])('%j says what is wrong and ends with 1', (args, text) => {
    const r = run(args)
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(text)
    expect(r.stdout).toBe('')
  })

  it.each(['.', '..', '...', 'a/b', ''])('refuses the round name %j (catches: results written outside the folder of the round)', (name) => {
    expect(() => assertRoundName(name)).toThrow(/letters, digits/)
  })

  it.each(['2026-12-26-abc1234-darwin', 'v1.2', '.x'])('takes the round name %j', (name) => {
    expect(() => assertRoundName(name)).not.toThrow()
  })

  it('round refuses a name that leads out of its folder, and starts nothing (catches: a check that is not called)', () => {
    const r = run(['round', '..'])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('STOP     use letters, digits, points and dashes in the name, and not points only')
    expect(r.stdout).toBe('')
  })

  it('round leaves one alone that has lost its results file (catches: the plan and the build of old results overwritten)', () => {
    const dir = path.join(import.meta.dirname, '../../.local/manual-test', `unit-test-${process.pid}`)
    fs.mkdirSync(dir, { recursive: true })
    try {
      // The oldest date there is, so nobody takes it for the newest round.
      fs.writeFileSync(path.join(dir, 'round.json'), '{"started":"0"}')
      expect(run(['round', path.basename(dir)]).stderr).toContain('exists, and no new one was made')
      expect(fs.readFileSync(path.join(dir, 'round.json'), 'utf8')).toBe('{"started":"0"}')
    } finally {
      fs.rmSync(dir, { recursive: true })
    }
  })

  it('round without git says so (catches: a TypeError)', () => {
    const r = run(['round'], { PATH: sandbox, Path: sandbox })
    expect([r.status, r.stderr.trim()]).toEqual([1, 'STOP     needs git'])
  })
})
