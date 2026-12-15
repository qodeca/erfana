// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The trusted zone's own dependency list (operating model v4, appendix A1,
 * finding G74).
 *
 * Trusted checks judge PR code, so they must not load code a PR can change
 * through the app's dependency tree: they run with a bare `node` on a sparse
 * checkout of the base branch, with no `npm ci`. This check proves that for
 * every trusted script (tests excluded – they run under vitest, in the
 * untrusted zone):
 *
 *   - built-ins are imported with the `node:` prefix (`node:fs`, not `fs`),
 *     so a package called `fs` can never be picked up instead;
 *   - a relative import stays inside the trusted folders – never `src/**` or
 *     any other part of the app;
 *   - a package import names a package listed in scripts/proof/package.json
 *     (today: none). A listed package also needs scripts/proof/package-lock.json;
 *   - an `import(...)` or `require(...)` takes a plain string, so the target
 *     can be checked.
 *
 * The manifest itself must be private and declare no `scripts`, because the
 * trusted zone installs with `--ignore-scripts` and nothing may run on install.
 *
 *   node scripts/proof/trusted-imports.mjs [repo-root]
 *
 * Exit 0 = every import allowed; 1 = a problem, listed; 2 = the check could not run.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { builtinModules } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Folders whose scripts run in the trusted zone, repo-relative. */
export const TRUSTED_ROOTS = ['scripts/proof', 'scripts/safety', 'scripts/wip-cap']
export const MANIFEST = 'scripts/proof/package.json'
export const LOCKFILE = 'scripts/proof/package-lock.json'

const SOURCE = /\.(?:mjs|cjs|js)$/
const TEST = /\.test\.(?:mjs|cjs|js)$/
const BUILTINS = new Set(builtinModules.filter((m) => !m.startsWith('_')))

/** Blank out comment-only lines (`//`, ` * `, `/*`), keeping line numbers, so prose about imports is not read as one. */
function codeOnly(source) {
  return source
    .split(/\r?\n/)
    .map((line) => (/^\s*(?:\/\/|\/\*|\*)/.test(line) ? '' : line))
    .join('\n')
}

const lineAt = (text, index) => text.slice(0, index).split('\n').length

/**
 * Every module a source file loads.
 * @returns {{ spec: string|null, line: number, raw: string }[]} `spec` is null
 *   when an `import(...)` / `require(...)` argument is not a plain string.
 */
export function importSpecifiers(source) {
  const text = codeOnly(source)
  const found = []
  const statics = [
    // import x from 'a' / import { a,\n b } from 'a' / import * as a from 'a'
    /^[ \t]*import\s+[\w*{$][^;'"]*?\bfrom\s*(['"])([^'"]+)\1/gm,
    // export * from 'a' / export { a } from 'a'
    /^[ \t]*export\s*[*{][^;'"]*?\bfrom\s*(['"])([^'"]+)\1/gm,
    // import 'a' (side effect only)
    /^[ \t]*import\s*(['"])([^'"]+)\1/gm,
  ]
  for (const re of statics) {
    for (const m of text.matchAll(re)) found.push({ spec: m[2], line: lineAt(text, m.index), raw: m[0].trim() })
  }
  for (const m of text.matchAll(/(?:^|[^\w$.])(import|require)\s*\(\s*([^)]*?)\s*\)/g)) {
    const literal = /^(['"])([^'"]+)\1$/.exec(m[2]) ?? /^`([^`$]+)`$/.exec(m[2])
    const spec = literal ? literal[literal.length - 1] : null
    found.push({ spec, line: lineAt(text, m.index + m[0].indexOf(m[1])), raw: `${m[1]}(${m[2]})` })
  }
  return found.sort((a, b) => a.line - b.line)
}

/** The package name of a bare specifier: `a/b` → `a`, `@s/a/b` → `@s/a`. */
export function packageName(spec) {
  const parts = spec.split('/')
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

/**
 * Why one import is not allowed, or null when it is.
 * @param {{ spec: string|null, raw: string }} imp
 * @param {string} fromFile repo-relative path with `/` separators
 * @param {{ roots: string[], allowed: Set<string> }} rules
 */
export function judgeImport(imp, fromFile, { roots, allowed }) {
  const { spec } = imp
  if (spec === null) return `\`${imp.raw}\` loads a computed name; trusted scripts may load only a plain string`
  if (spec.startsWith('node:')) {
    return BUILTINS.has(spec.slice(5)) ? null : `\`${spec}\` is not a Node.js built-in`
  }
  if (spec.startsWith('.') || spec.startsWith('/')) {
    if (spec.startsWith('/')) return `\`${spec}\` is an absolute path; use a relative one inside the trusted folders`
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec))
    if (roots.some((r) => target === r || target.startsWith(`${r}/`))) return null
    return `\`${spec}\` resolves to ${target}, outside the trusted folders (${roots.join(', ')})`
  }
  if (/^[a-z]+:/i.test(spec)) return `\`${spec}\` uses a URL scheme; only \`node:\` is allowed`
  if (BUILTINS.has(packageName(spec)) || BUILTINS.has(spec)) return `write \`node:${spec}\`: built-ins need the \`node:\` prefix`
  if (allowed.has(packageName(spec))) return null
  return `\`${packageName(spec)}\` is not in ${MANIFEST}; the trusted zone does not load the app's dependencies`
}

/**
 * Validate the manifest text and return the packages it allows.
 * @returns {{ allowed: Set<string>, problems: string[] }}
 */
export function readManifest(text, lockfileExists) {
  const problems = []
  let doc
  try {
    doc = JSON.parse(text)
  } catch (err) {
    return { allowed: new Set(), problems: [`${MANIFEST} is not valid JSON (${err.message})`] }
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return { allowed: new Set(), problems: [`${MANIFEST} must hold a JSON object`] }
  }
  if (doc.private !== true) problems.push(`${MANIFEST} must set "private": true`)
  if (Object.hasOwn(doc, 'scripts')) problems.push(`${MANIFEST} must not declare "scripts": nothing may run on install`)
  for (const key of ['devDependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies']) {
    if (Object.hasOwn(doc, key)) problems.push(`${MANIFEST} must list packages under "dependencies" only, not "${key}"`)
  }
  const deps = doc.dependencies ?? {}
  if (deps === null || typeof deps !== 'object' || Array.isArray(deps)) {
    problems.push(`${MANIFEST} "dependencies" must be an object`)
    return { allowed: new Set(), problems }
  }
  const allowed = new Set(Object.keys(deps))
  if (allowed.size > 0 && !lockfileExists) problems.push(`${MANIFEST} lists packages, so ${LOCKFILE} must exist`)
  return { allowed, problems }
}

/** Trusted script files under `roots`, repo-relative with `/`, sorted. Tests are excluded. */
export function trustedFiles(repoRoot, roots = TRUSTED_ROOTS) {
  const out = []
  const walk = (rel) => {
    const abs = path.join(repoRoot, rel)
    if (!existsSync(abs)) return
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(child)
      } else if (SOURCE.test(entry.name) && !TEST.test(entry.name)) {
        out.push(child)
      }
    }
  }
  roots.forEach(walk)
  return out.sort()
}

/**
 * Check every trusted script under `repoRoot`.
 * @returns {{ files: string[], problems: { file: string, line: number|null, reason: string }[] }}
 */
export function checkTrustedImports(repoRoot, roots = TRUSTED_ROOTS) {
  const manifestPath = path.join(repoRoot, MANIFEST)
  if (!existsSync(manifestPath)) {
    return { files: [], problems: [{ file: MANIFEST, line: null, reason: `${MANIFEST} is missing` }] }
  }
  const manifest = readManifest(readFileSync(manifestPath, 'utf8'), existsSync(path.join(repoRoot, LOCKFILE)))
  const problems = manifest.problems.map((reason) => ({ file: MANIFEST, line: null, reason }))
  const files = trustedFiles(repoRoot, roots)
  for (const file of files) {
    for (const imp of importSpecifiers(readFileSync(path.join(repoRoot, file), 'utf8'))) {
      const reason = judgeImport(imp, file, { roots, allowed: manifest.allowed })
      if (reason) problems.push({ file, line: imp.line, reason })
    }
  }
  return { files, problems }
}

/** Run the check; returns the exit code. `log` receives each output line. */
export function run({ repoRoot, log = console.log }) {
  const { files, problems } = checkTrustedImports(repoRoot)
  if (problems.length === 0) {
    log(`Trusted imports: ${files.length} trusted script(s) load only node: built-ins, each other and ${MANIFEST}.`)
    return 0
  }
  for (const p of problems) {
    const where = p.line ? `file=${p.file},line=${p.line}` : `file=${p.file}`
    log(`::error ${where}::${p.reason}`)
  }
  log(`Trusted imports: ${problems.length} problem(s) in ${files.length} trusted script(s).`)
  return 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const repoRoot = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'))
    process.exitCode = run({ repoRoot })
  } catch (err) {
    console.error(`::error::Trusted-imports check could not run: ${err.message}`)
    process.exitCode = 2
  }
}
