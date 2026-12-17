// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Workflow hygiene (operating model v4, appendix A1, finding F81).
 *
 * Agents edit workflow files directly (decision 45), so the rules that keep a
 * workflow from handing PR code a key are checked on every PR instead of
 * being trusted. Errors fail the check:
 *
 *   - `unpinned`: every `uses:` of an outside action or reusable workflow names
 *     a full 40-character commit SHA (a tag can be moved to other code). Local
 *     `./` paths and `docker://` images pinned by `@sha256:` digest pass.
 *   - `no-permissions`: a workflow sets top-level `permissions:`, so it never
 *     falls back to the repository default.
 *   - `broad-permissions`: no `permissions: write-all` or `read-all`, at any level.
 *   - `pull-request-target`: no `pull_request_target` trigger – it runs with the
 *     base repository's keys while a PR is open.
 *   - `workflow-run-checkout`: a `workflow_run` workflow never checks out or
 *     fetches the triggering run's head (`github.event.workflow_run.head_*`) or
 *     a PR head – that would run PR code in a privileged job.
 *
 * Warnings never fail it: `top-level-write` – a write permission granted to
 * every job instead of to the one job that needs it.
 *
 * It reads YAML line by line – no `npm ci` in the trusted zone – so it only
 * understands the block style the repo uses; workflow-hygiene.test.mjs proves
 * it finds the same `uses:` values as a full YAML parse of the real files.
 *
 *   node scripts/proof/workflow-hygiene.mjs [repo-root]
 *
 * Exit 0 = no errors; 1 = errors, listed; 2 = the check could not run.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const WORKFLOWS_DIR = '.github/workflows'
export const ACTIONS_DIR = '.github/actions'

const YAML_FILE = /\.ya?ml$/
const SHA = /^[0-9a-f]{40}$/
const DIGEST = /@sha256:[0-9a-f]{64}$/
const PR_HEAD = /github\.event\.(?:workflow_run\.head_|pull_request\.head\.)/

/** Remove a `#` comment that is outside quotes and starts a word. */
export function stripComment(line) {
  let quote = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) {
      if (c === quote) quote = null
    } else if (c === "'" || c === '"') {
      quote = c
    } else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i)
    }
  }
  return line
}

/** Lines with their 1-based number, comments removed and blank lines dropped. */
function codeLines(text) {
  return text
    .split(/\r?\n/)
    .map((raw, i) => ({ n: i + 1, text: stripComment(raw).trimEnd() }))
    .filter((l) => l.text.trim() !== '')
}

const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2')
const indentOf = (s) => s.length - s.trimStart().length

/** Every `uses:` value, with its line. */
export function usesValues(text) {
  const out = []
  for (const { n, text: line } of codeLines(text)) {
    const m = /^\s*(?:-\s+)?uses:\s*(.+)$/.exec(line)
    if (m) out.push({ n, value: unquote(m[1]) })
  }
  return out
}

/** Why one `uses:` value is not pinned, or null when it is. */
export function judgeUses(value) {
  if (value.startsWith('./')) return null
  if (value.startsWith('docker://')) {
    return DIGEST.test(value) ? null : `\`${value}\` names a Docker image without an \`@sha256:\` digest`
  }
  const at = value.lastIndexOf('@')
  if (at <= 0) return `\`${value}\` has no \`@<commit-sha>\``
  if (!SHA.test(value.slice(at + 1))) return `\`${value}\` is pinned to \`${value.slice(at + 1)}\`, not a 40-character commit SHA`
  return null
}

/**
 * The lines of one top-level key's block: the key line's inline value and
 * every more-indented line after it.
 * @returns {{ inline: string, lines: {n: number, text: string}[] } | null}
 */
export function topLevelBlock(text, key) {
  const lines = codeLines(text)
  const head = new RegExp(`^(['"]?)${key}\\1:(.*)$`)
  const start = lines.findIndex((l) => indentOf(l.text) === 0 && head.test(l.text))
  if (start < 0) return null
  const inline = head.exec(lines[start].text)[2].trim()
  const block = []
  for (const l of lines.slice(start + 1)) {
    if (indentOf(l.text) === 0) break
    block.push(l)
  }
  return { inline, lines: block, n: lines[start].n }
}

/** The trigger names under `on:` (block, list or inline flow form). */
export function triggers(text) {
  const on = topLevelBlock(text, 'on')
  if (!on) return []
  const names = new Set()
  if (on.inline) {
    for (const w of on.inline.replace(/^\[|\]$/g, '').split(',')) if (unquote(w)) names.add(unquote(w).replace(/:$/, ''))
  }
  const minIndent = Math.min(...on.lines.map((l) => indentOf(l.text)))
  for (const l of on.lines) {
    if (indentOf(l.text) !== minIndent) continue
    const m = /^\s*(?:-\s*)?(['"]?)([A-Za-z_]+)\1\s*(?::|$)/.exec(l.text)
    if (m) names.add(m[2])
  }
  return [...names]
}

/**
 * Check one file's text.
 * @param {'workflow'|'action'} kind
 * @returns {{ rule: string, line: number|null, message: string, level: 'error'|'warning' }[]}
 */
export function checkText(text, kind) {
  const found = []
  const add = (level, rule, line, message) => found.push({ rule, line, message, level })
  for (const { n, value } of usesValues(text)) {
    const why = judgeUses(value)
    if (why) add('error', 'unpinned', n, why)
  }
  if (kind !== 'workflow') return found
  const perms = topLevelBlock(text, 'permissions')
  if (!perms) {
    add('error', 'no-permissions', null, 'no top-level `permissions:`; set the least each job needs (`{}` or `contents: read`)')
  } else if (perms.lines.some((l) => /:\s*write\s*$/.test(l.text))) {
    add('warning', 'top-level-write', perms.n, 'top-level `permissions:` grants write to every job; grant it on the job that needs it')
  }
  for (const { n, text: line } of codeLines(text)) {
    if (/^\s*permissions:\s*['"]?(?:write-all|read-all)['"]?\s*$/.test(line)) {
      add('error', 'broad-permissions', n, '`write-all` / `read-all` grants every scope; list the scopes the job needs')
    }
  }
  const on = triggers(text)
  if (on.includes('pull_request_target')) {
    add('error', 'pull-request-target', topLevelBlock(text, 'on').n, '`pull_request_target` runs PR-time code with the base repository\'s keys')
  }
  if (on.includes('workflow_run')) {
    for (const { n, text: line } of codeLines(text)) {
      const checksOut = /^\s*(?:-\s+)?ref:/.test(line) || /\b(?:git\s+(?:checkout|fetch|switch)|gh\s+pr\s+checkout)\b/.test(line)
      if (checksOut && PR_HEAD.test(line)) {
        add('error', 'workflow-run-checkout', n, 'a `workflow_run` job checks out the triggering run\'s head – PR code in a privileged job')
      }
    }
  }
  return found
}

/** The workflow and composite-action files under `repoRoot`, repo-relative, sorted. */
export function hygieneFiles(repoRoot) {
  const out = []
  const wf = path.join(repoRoot, WORKFLOWS_DIR)
  if (existsSync(wf)) {
    for (const name of readdirSync(wf)) if (YAML_FILE.test(name)) out.push({ file: `${WORKFLOWS_DIR}/${name}`, kind: 'workflow' })
  }
  const walk = (rel) => {
    for (const entry of readdirSync(path.join(repoRoot, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`
      if (entry.isDirectory()) walk(child)
      else if (/^action\.ya?ml$/.test(entry.name)) out.push({ file: child, kind: 'action' })
    }
  }
  if (existsSync(path.join(repoRoot, ACTIONS_DIR))) walk(ACTIONS_DIR)
  return out.sort((a, b) => a.file.localeCompare(b.file))
}

/** Check every workflow and composite action under `repoRoot`. */
export function checkRepo(repoRoot) {
  const files = hygieneFiles(repoRoot)
  const findings = files.flatMap(({ file, kind }) =>
    checkText(readFileSync(path.join(repoRoot, file), 'utf8'), kind).map((f) => ({ file, ...f })),
  )
  return { files: files.map((f) => f.file), findings }
}

/** Run the check; returns the exit code. `log` receives each output line. */
export function run({ repoRoot, log = console.log }) {
  const { files, findings } = checkRepo(repoRoot)
  if (files.length === 0) throw new Error(`no workflow files under ${path.join(repoRoot, WORKFLOWS_DIR)}`)
  for (const f of findings) {
    const where = f.line ? `file=${f.file},line=${f.line}` : `file=${f.file}`
    log(`::${f.level} ${where}::${f.rule}: ${f.message}`)
  }
  const errors = findings.filter((f) => f.level === 'error').length
  const warnings = findings.length - errors
  log(`Workflow hygiene: ${files.length} file(s), ${errors} error(s), ${warnings} warning(s).`)
  return errors ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const repoRoot = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'))
    process.exitCode = run({ repoRoot })
  } catch (err) {
    console.error(`::error::Workflow-hygiene check could not run: ${err.message}`)
    process.exitCode = 2
  }
}
