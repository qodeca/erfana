// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Which test files can a change break? Reads the imports of every source file and walks them backwards
 * from the changed files. Used by `npm run check:fast` (the nearest tests) and by `npm run check` (whether
 * a speed-budget suite covers the change).
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export const TEST_FILE = /\.test\.(?:[cm]?[jt]s|tsx)$/
export const PERF_FILE = /\.perf\.test\./
const CODE = /\.(?:[cm]?[jt]s|tsx|css)$/
const EXTENSIONS = ['', '.ts', '.tsx', '.mjs', '.js', '.cjs', '.mts', '.d.ts', '/index.ts', '/index.tsx', '/index.js', '/index.mjs']
export const ALIASES = { '@main/': 'src/main/', '@shared/': 'src/shared/', '@preload/': 'src/preload/', '@renderer/': 'src/renderer/src/' }
/** Every quoted string that can name a file. A path a test reads as text counts as much as an import. */
const QUOTED = /(['"`])((?:\.{1,2}\/|@(?:main|shared|preload|renderer)\/|(?:src|scripts|docs|contract|\.github)\/)[^'"`\n$]+)\1/g

const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 })
const lines = (text) => text.split('\0').filter(Boolean)

/** The files that differ from the merge base with `base`: committed, not committed, and new. */
export function changedFiles(root, base) {
  const from = git(root, 'merge-base', base, 'HEAD').trim()
  return [...new Set([...lines(git(root, 'diff', '--name-only', '--no-renames', '-z', from)), ...lines(git(root, 'ls-files', '--others', '--exclude-standard', '-z'))])].sort()
}

/** Every file Git knows or would add. */
export const projectFiles = (root) => lines(git(root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'))

/** The project files one source file names, as an import or as a path. */
export function namedFiles(file, text, known) {
  const found = new Set()
  for (const [, , raw] of text.matchAll(QUOTED)) {
    const spec = raw.replace(/\?.*$/, '')
    const alias = Object.keys(ALIASES).find((prefix) => spec.startsWith(prefix))
    const candidates = spec.startsWith('.') ? [path.posix.join(path.posix.dirname(file), spec), path.posix.normalize(spec)] : [alias ? ALIASES[alias] + spec.slice(alias.length) : spec]
    for (const candidate of candidates) {
      const hit = EXTENSIONS.map((extension) => candidate + extension).find((name) => known.has(name))
      if (hit && hit !== file) found.add(hit)
    }
  }
  return found
}

/** file -> the files that name it. */
export function readersOf(root, files) {
  const known = new Set(files)
  const readers = new Map()
  for (const file of files) {
    if (!CODE.test(file) || !/^(?:src|scripts|tests|e2e)\//.test(file) || !fs.existsSync(path.join(root, file))) continue
    for (const target of namedFiles(file, fs.readFileSync(path.join(root, file), 'utf8'), known)) {
      if (!readers.has(target)) readers.set(target, new Set())
      readers.get(target).add(file)
    }
  }
  return readers
}

/** A quoted path into the documents, or the bare folder name that `path.join` gets. */
const NAMES_DOCUMENTS = /['"`](?:\.{1,2}\/)*(?:docs|specs)(?:['"`]|\/)/

/** The tests under `src/` that read documents, also through a helper: a change of documents only can break them. */
export function documentTests(root, files, readers) {
  const reading = files.filter((file) => file.startsWith('src/') && CODE.test(file) && fs.existsSync(path.join(root, file))).filter((file) => {
    const text = fs.readFileSync(path.join(root, file), 'utf8')
    return NAMES_DOCUMENTS.test(text) && /readFile|\?raw/.test(text)
  })
  return [...testDistances(reading, readers)].filter(([file, distance]) => distance <= 1 && !PERF_FILE.test(file)).map(([file]) => file).sort()
}

/** test file -> how many imports it is away from the nearest changed file (0: the test itself changed). */
export function testDistances(changed, readers) {
  const distance = new Map(changed.map((file) => [file, 0]))
  for (let queue = [...changed]; queue.length > 0; ) {
    const next = []
    for (const file of queue) {
      for (const reader of readers.get(file) ?? []) {
        if (distance.has(reader)) continue
        distance.set(reader, distance.get(file) + 1)
        // Nothing imports a test, so the walk ends there.
        if (!TEST_FILE.test(reader)) next.push(reader)
      }
    }
    queue = next
  }
  return new Map([...distance].filter(([file]) => TEST_FILE.test(file)))
}

/** At most this many test files, so the fast check stays fast. The nearest ones come first. */
export const MAX_TESTS = 60
const NEAR = 2

const nameWords = (file) => new Set(path.posix.basename(file).replace(/\..*$/, '').split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/).filter(Boolean).map((word) => word.toLowerCase()))
/** How much a test looks like one of the changed files: shared words in the name, then shared folders. */
function likeness(test, changed) {
  const words = nameWords(test)
  const folders = path.posix.dirname(test).split('/')
  return Math.max(...changed.map((file) => {
    const same = [...nameWords(file)].filter((word) => words.has(word)).length
    const other = path.posix.dirname(file).split('/')
    const depth = folders.findIndex((folder, index) => folder !== other[index])
    return same * 100 + (depth < 0 ? folders.length : depth)
  }))
}

/** The tests worth running at once: changed tests, then those one or two imports away, nearest first. */
export function selectTests(changed, readers, limit = MAX_TESTS) {
  const near = [...testDistances(changed, readers)].filter(([, distance]) => distance <= NEAR)
  const ranked = near.map(([file, distance]) => ({ file, distance, like: likeness(file, changed) }))
  ranked.sort((a, b) => a.distance - b.distance || b.like - a.like || a.file.localeCompare(b.file))
  const selected = ranked.filter(({ distance }, index) => distance === 0 || index < limit).map(({ file }) => file)
  return { selected, left: near.length - selected.length }
}

/** The speed-budget suites that cover a change. A changed tool or dependency can slow down all of them. */
export function perfTestsFor(changed, readers) {
  if (changed.some((file) => /^(?:package(?:-lock)?\.json|electron-engine\.lock\.json|\.npmrc|tsconfig|electron\.vite|vitest\.|patches\/|tests\/setup\/)/.test(file))) return 'all'
  return [...testDistances(changed, readers)].filter(([file, distance]) => PERF_FILE.test(file) && distance <= NEAR + 1).map(([file]) => file).sort()
}
