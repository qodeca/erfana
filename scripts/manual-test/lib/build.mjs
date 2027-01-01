// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Writes, resets and checks the test projects. A project is data, in `../projects/`: `project` (the
// folder), `neededBy` (case IDs), `git` (true: one commit with the tag `test-data`), `files` (path to a
// string, a Buffer or a helper of this file; a path that ends with `/` is an empty folder), `untracked`
// (files written after the commit) and `history(git, dir)` (more commits or branches).

import { Buffer } from 'node:buffer'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync, closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, readlinkSync,
  renameSync, rmSync, statSync, symlinkSync, writeFileSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { assertBase, claimBase, inside } from './paths.mjs'

const WIN = process.platform === 'win32'
const BASE_TAG = 'test-data'
const BRANCH = 'main'
/** How much of a large file is compared at a time. */
const COMPARE_BYTES = 1024 * 1024
/** Never compared and never removed by a reset: git's own data, and what Erfana keeps in the project. */
const KEEP = new Set(['.git', '.erfana/browser'])

export const link = (target) => ({ link: target })
export const empty = () => ''
/** `bytes` bytes of `line`, again and again. */
export const fill = (bytes, line) => ({ bytes, line })
/** The same bytes as another file of the same project. */
export const copyOf = (path) => ({ copyOf: path })
/** Bytes that are not text, the same on every run. */
export function noise(bytes) {
  const out = Buffer.alloc(bytes)
  let x = 1
  for (let i = 0; i < bytes; i++) {
    x = (x * 1103515245 + 12345) % 2147483648
    out[i] = (x >> 8) & 255
  }
  out[0] = 0
  return out
}
/**
 * A file that a program makes, such as ffmpeg. `run(out, dir)` returns `[program, ...arguments]`, or a
 * list of such commands; the last one must write `out`. The result is kept, so a reset does not run it again.
 */
export const made = (needs, run) => ({ needs, run })
/** A file for one system only: `only('darwin', 'text')`. */
export const only = (platform, value) => ({ platform, value })

/** A string has a method named `link`, so a helper is known by its own keys. */
const is = (value, key) => typeof value === 'object' && Object.hasOwn(value, key)

export function plan(modules) {
  const byProject = new Map()
  for (const m of modules) {
    const p = byProject.get(m.project) ?? { project: m.project, git: false, files: {}, untracked: {}, history: [], neededBy: [] }
    for (const [path, raw] of Object.entries(m.files)) {
      if (path in p.files) throw new Error(`${m.project}/${path} is defined two times`)
      let value = raw
      if (raw && typeof raw === 'object' && 'platform' in raw) {
        if (raw.platform !== process.platform) continue
        value = raw.value
      }
      p.files[path] = { value, neededBy: m.neededBy }
    }
    for (const [path, value] of Object.entries(m.untracked ?? {})) p.untracked[path] = { value, neededBy: m.neededBy }
    p.git ||= m.git === true
    if (m.history) p.history.push(m.history)
    p.neededBy.push(m.neededBy)
    byProject.set(m.project, p)
  }
  return byProject
}

export function programPath(name) {
  if (name === 'soffice') {
    const known = [
      '/Applications/LibreOffice.app/Contents/MacOS/soffice',
      'C:\\Program Files\\LibreOffice\\program\\soffice.exe'
    ].find(existsSync)
    if (known) return known
  }
  if (name === 'openssl' && WIN) {
    const known = ['C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'].find(existsSync)
    if (known) return known
  }
  const found = spawnSync(WIN ? 'where' : 'which', [name], { encoding: 'utf8' })
  return found.status === 0 ? found.stdout.split(/\r?\n/)[0] : null
}

/**
 * The environment for a git call. `GIT_DIR` and its like (a git hook sets them) would send the call to
 * another repository, and without a ceiling git looks for one in every folder above.
 */
export function gitEnv(ceiling, env = process.env) {
  const own = Object.entries(env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))
  return { ...Object.fromEntries(own), GIT_CEILING_DIRECTORIES: ceiling }
}

/** Asks Git about this checkout. */
export function askGit(root, ...args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: gitEnv(dirname(root)) })
  if (r.error) throw new Error('needs git')
  if (r.status !== 0) throw new Error(`git ${args[0]} did not work: ${r.stderr.trim()}`)
  return r.stdout.trim()
}

/** Runs git in a project folder, which lies directly in the base folder. */
function git(dir, args, { mayFail = false } = {}) {
  const r = spawnSync('git', ['-C', dir, '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'core.hooksPath=.git/no-hooks', ...args], { encoding: 'utf8', env: gitEnv(dirname(dir)) })
  if (r.error?.code === 'ENOENT') throw new Error('needs git')
  if (r.status !== 0 && !mayFail) throw new Error(`git ${args[0]} in ${dir}: ${r.stderr.trim()}`)
  return r
}

function present(path) {
  try {
    return lstatSync(path)
  } catch {
    return null
  }
}

/** Where the made file is kept. The commands are in the path, so a changed command makes a new file. */
function cachePath(base, project, path, value) {
  const recipe = JSON.stringify(value.run('/out/file', '/project'))
  return inside(base, '.cache', project, createHash('sha256').update(recipe).digest('hex').slice(0, 16), path)
}

function buildMade(base, project, path, value) {
  const cached = cachePath(base, project, path, value)
  if (existsSync(cached)) return cached
  const missing = value.needs.filter((n) => !programPath(n))
  if (missing.length) throw new Error(`needs ${missing.join(' and ')}`)
  // A stopped program can leave half a file, so it works in a folder of its own. The file keeps its
  // name there: a program can choose the format, or the name of its output, by it.
  const work = `${cached}.making`
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  try {
    const out = join(work, basename(cached))
    const list = value.run(out, join(base, project))
    const commands = Array.isArray(list[0]) ? list : [list]
    for (const [program, ...args] of commands) {
      const r = spawnSync(programPath(program) ?? program, args, { encoding: 'utf8', cwd: work, stdio: ['ignore', 'pipe', 'pipe'] })
      if (r.status !== 0) throw new Error(`${program}: ${(r.stderr || String(r.error ?? 'stopped')).trim().split('\n').pop()}`)
    }
    if (!existsSync(out)) throw new Error(`${commands.at(-1)[0]} made no file`)
    renameSync(out, cached)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  return cached
}

/** Whether the file is `line` again and again to its end. Read in parts: such a file can have 251 MB. */
function isFilledWith(file, line) {
  const unit = Buffer.from(line)
  // Whole lines, so that each part starts where a line does
  const want = Buffer.alloc(unit.length * Math.ceil(COMPARE_BYTES / unit.length), unit)
  const got = Buffer.alloc(want.length)
  const fd = openSync(file, 'r')
  try {
    for (let at = 0; ; ) {
      const read = readSync(fd, got, at, got.length - at, null)
      if (read === 0) return true
      if (got.compare(want, at, at + read, at, at + read) !== 0) return false
      at = (at + read) % got.length
    }
  } finally {
    closeSync(fd)
  }
}

function sameContent(file, value, dir, base, project, path) {
  const st = present(file)
  if (!st) return false
  if (is(value, 'link')) return st.isSymbolicLink() && readlinkSync(file) === value.link
  if (!st.isFile()) return false
  if (is(value, 'bytes')) return st.size === value.bytes && isFilledWith(file, value.line)
  if (is(value, 'copyOf')) return existsSync(join(dir, value.copyOf)) && readFileSync(file).equals(readFileSync(join(dir, value.copyOf)))
  if (is(value, 'run')) {
    const cached = cachePath(base, project, path, value)
    return existsSync(cached) && st.size === statSync(cached).size && readFileSync(file).equals(readFileSync(cached))
  }
  const want = Buffer.isBuffer(value) ? value : Buffer.from(value)
  return st.size === want.length && readFileSync(file).equals(want)
}

function put(base, project, path, value) {
  const dir = join(base, project)
  const file = inside(base, project, path)
  if (path.endsWith('/')) return mkdirSync(file, { recursive: true })
  if (sameContent(file, value, dir, base, project, path)) return
  const st = present(file)
  if (st) rmSync(file, { recursive: true, force: true })
  mkdirSync(dirname(file), { recursive: true })
  if (is(value, 'link')) return symlinkSync(value.link, file)
  if (is(value, 'bytes')) {
    const unit = Buffer.from(value.line)
    return writeFileSync(file, Buffer.alloc(value.bytes, unit))
  }
  if (is(value, 'copyOf')) return copyFileSync(join(dir, value.copyOf), file)
  if (is(value, 'run')) return copyFileSync(buildMade(base, project, path, value), file)
  writeFileSync(file, value)
  if (path.endsWith('.sh')) chmodSync(file, 0o755)
}

/** Every file and link of the folder, and every folder that must stay although it is empty. */
function walk(dir, at = '') {
  const out = []
  for (const e of readdirSync(join(dir, at), { withFileTypes: true })) {
    const path = at ? `${at}/${e.name}` : e.name
    if (KEEP.has(path)) continue
    if (e.isDirectory()) {
      out.push(...walk(dir, path), `${path}/`)
    } else out.push(path)
  }
  return out
}

/** A case may take permissions away; a reset must get in again. */
function openAll(dir) {
  if (WIN || !existsSync(dir)) return
  spawnSync('chmod', ['-R', 'u+rwX', dir])
}

/** On macOS a file name comes back from the disk in the form it was written in; compare one form. */
const nfc = (s) => s.normalize('NFC')

/**
 * Brings one project to its first state, in place, so that Erfana can keep it open.
 * Returns the problems: files that could not be made.
 */
export function resetProject(base, p) {
  assertBase(base)
  const dir = inside(base, p.project)
  if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${dir} is a link. Stop: this tool changes only its own folders.`)
  // A `.git` that is a link or a file belongs to another repository, and git would change that one.
  if (present(join(dir, '.git'))?.isDirectory() === false) {
    throw new Error(`${join(dir, '.git')} is a link or a file, not a folder. Stop: it can belong to another repository.`)
  }
  const problems = []
  mkdirSync(dir, { recursive: true })
  openAll(dir)
  const hasBase = p.git && existsSync(join(dir, '.git')) && git(dir, ['rev-parse', '-q', '--verify', `refs/tags/${BASE_TAG}`], { mayFail: true }).status === 0
  if (hasBase) {
    rmSync(join(dir, '.git', 'index.lock'), { force: true })
    // A case can leave a merge half done, and then git refuses to change the branch.
    git(dir, ['merge', '--quit'], { mayFail: true })
    git(dir, ['switch', '-q', '--discard-changes', '-C', BRANCH, BASE_TAG])
    for (const b of git(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']).stdout.split('\n')) {
      if (b && b !== BRANCH) git(dir, ['branch', '-q', '-D', b])
    }
  }
  const wanted = new Set(Object.keys(p.files).map(nfc))
  const parents = new Set()
  for (const f of wanted) {
    for (let d = f.replace(/\/$/, ''); d.includes('/'); ) {
      d = d.slice(0, d.lastIndexOf('/'))
      parents.add(`${d}/`)
    }
  }
  for (const f of walk(dir)) {
    if (!wanted.has(nfc(f)) && !parents.has(nfc(f)) && f !== '.erfana/') rmSync(inside(base, p.project, f), { recursive: true, force: true })
  }
  // A copy needs its source first.
  const order = Object.entries(p.files).sort(([, a], [, b]) => Number(is(a.value, 'copyOf')) - Number(is(b.value, 'copyOf')))
  for (const [path, { value, neededBy }] of order) {
    try {
      put(base, p.project, path, value)
    } catch (e) {
      problems.push({ item: `${p.project}/${path}`, why: e.message, neededBy })
    }
  }
  if (p.git && !hasBase) {
    rmSync(join(dir, '.git'), { recursive: true, force: true })
    git(dir, ['init', '-q', '-b', BRANCH])
    git(dir, ['config', 'user.name', 'Test User'])
    git(dir, ['config', 'user.email', 'test@example.com'])
    git(dir, ['config', 'core.autocrlf', 'false'])
    git(dir, ['config', 'commit.gpgsign', 'false'])
    git(dir, ['config', 'tag.gpgsign', 'false'])
    // Erfana keeps its browser data here; it must not make the project look changed.
    writeFileSync(join(dir, '.git', 'info', 'exclude'), '.erfana/browser/\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-q', '--allow-empty', '-m', 'Test data'])
    git(dir, ['tag', BASE_TAG])
  } else if (p.git && git(dir, ['status', '--porcelain']).stdout.trim()) {
    // The definition of the data changed since the first setup: make a new first commit.
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-q', '-m', 'Test data'])
    git(dir, ['tag', '-f', BASE_TAG])
  }
  for (const [path, { value }] of Object.entries(p.untracked)) put(base, p.project, path, value)
  for (const h of p.history) h((args) => git(dir, args), dir)
  return problems
}

/** Compares one project with its definition, and changes nothing. */
export function checkProject(base, p) {
  const same = (...args) => {
    try {
      return sameContent(...args)
    } catch {
      return false // A case took the read permission away.
    }
  }
  const dir = join(base, p.project)
  const out = []
  if (!existsSync(dir)) return [{ item: `${p.project}/`, why: 'the folder is missing', neededBy: p.neededBy.join('; ') }]
  for (const [path, { value, neededBy }] of Object.entries({ ...p.files, ...p.untracked })) {
    const file = join(dir, path)
    const ok = path.endsWith('/') ? present(file.replace(/[\\/]$/, ''))?.isDirectory() : same(file, value, dir, base, p.project, path)
    if (!ok) out.push({ item: `${p.project}/${path}`, why: present(file) ? 'is changed' : 'is missing', neededBy })
  }
  if (p.git && !p.history.length && !Object.keys(p.untracked).length) {
    const st = git(dir, ['status', '--porcelain'], { mayFail: true })
    if (st.status !== 0 || st.stdout.trim()) out.push({ item: `${p.project}/`, why: 'git status is not clean', neededBy: p.neededBy.join('; ') })
    if (git(dir, ['describe', '--tags', '--exact-match', 'HEAD'], { mayFail: true }).stdout.trim() !== BASE_TAG) {
      out.push({ item: `${p.project}/`, why: 'git is not on the first commit', neededBy: p.neededBy.join('; ') })
    }
  }
  return out
}

export function setup(base, projects) {
  claimBase(base)
  mkdirSync(join(base, 'exports'), { recursive: true })
  mkdirSync(join(base, 'downloads'), { recursive: true })
  return [...projects.values()].flatMap((p) => resetProject(base, p))
}

const IN_USE = new Set(['EPERM', 'EBUSY'])

/** Runs one step of the delete; a file that a program holds becomes `advice`. */
function whileFree(step, advice) {
  try {
    step()
  } catch (e) {
    throw IN_USE.has(e.code) ? new Error(advice) : e
  }
}

/** Removes the base folder. Renames it first, so that a second run never meets a half-deleted one. */
export function removeBase(base, { rename = renameSync, remove = rmSync } = {}) {
  assertBase(base)
  const gone = `${base}.deleting-${process.pid}`
  openAll(base)
  whileFree(() => rename(base, gone), 'Close Erfana and try again.')
  whileFree(
    () => remove(gone, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
    `Close Erfana, then delete the rest by hand: ${gone}`
  )
}
