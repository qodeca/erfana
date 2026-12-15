// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Ask the INSTALLED agent guard what it would do with a command, without
 * running the command (items 3 and 6).
 *
 * The guard is a Claude Code PreToolUse hook registered in the machine-wide
 * managed settings. This module finds that registration, then feeds the
 * guard script the same JSON Claude Code sends before a Bash call and reads
 * its exit code: 2 = refused, 0 = allowed. The command itself never runs, so
 * a missing or broken guard can never let a merge or a settings change
 * through. What this does not prove is that Claude Code loads the drop-in –
 * docs/claude-code/agent-guard.md has the one-time in-session check for that.
 *
 * Deny rules in `permissions.deny` of the managed settings are matched with
 * a simplified version of Claude Code's Bash rule syntax: `Bash(prefix:*)`
 * (prefix), `Bash(a * b)` (wildcard) and `Bash(exact)`.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { firstLine, runProcess } from './exec.mjs'

/** Claude Code's machine-wide managed-settings folder per platform. */
export function managedSettingsDir(platform = process.platform) {
  if (platform === 'win32') return 'C:\\Program Files\\ClaudeCode'
  if (platform === 'darwin') return '/Library/Application Support/ClaudeCode'
  return '/etc/claude-code'
}

const nodeFs = { existsSync, readFileSync, readdirSync }

/** Managed settings files in load order: managed-settings.json, then managed-settings.d/*.json sorted. */
export function loadManagedSettings(dir, fs = nodeFs) {
  const files = []
  const errors = []
  const read = (p) => {
    try {
      files.push({ path: p, json: JSON.parse(fs.readFileSync(p, 'utf8')) })
    } catch (err) {
      errors.push(`${p}: ${err.message}`)
    }
  }
  const main = path.join(dir, 'managed-settings.json')
  if (fs.existsSync(main)) read(main)
  const dropIns = path.join(dir, 'managed-settings.d')
  if (fs.existsSync(dropIns)) {
    for (const name of fs.readdirSync(dropIns).filter((n) => n.endsWith('.json')).sort()) read(path.join(dropIns, name))
  }
  return { files, errors }
}

function matcherCoversBash(matcher) {
  if (matcher === undefined || matcher === '' || matcher === '*') return true
  try {
    return new RegExp(`^(?:${matcher})$`).test('Bash')
  } catch {
    return false
  }
}

/** Command-type PreToolUse hooks that run for Bash: [{ file, command }]. */
export function bashHooks(settings) {
  const out = []
  for (const f of settings.files) {
    for (const entry of f.json?.hooks?.PreToolUse ?? []) {
      if (!matcherCoversBash(entry.matcher)) continue
      for (const h of entry.hooks ?? []) if (h.type === 'command' && typeof h.command === 'string') out.push({ file: f.path, command: h.command })
    }
  }
  return out
}

/** Every `permissions.deny` rule of the managed settings. */
export function denyRules(settings) {
  return settings.files.flatMap((f) => (Array.isArray(f.json?.permissions?.deny) ? f.json.permissions.deny : []))
}

/** The guard script a hook runs, when the hook is `node "<path>/guard.mjs"`; else null. */
export function guardScriptFromHook(command) {
  const m = /^\s*node(?:\.exe)?\s+(?:"([^"]+)"|(\S+))\s*$/.exec(command)
  const script = m?.[1] ?? m?.[2]
  return script && /[/\\]agent-guard[/\\]guard\.mjs$/.test(script) ? script : null
}

const sha256 = (fs, p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex')

/**
 * Find the installed guard.
 * @returns {{ status: 'installed'|'absent'|'unrecognised', script: string|null, deny: string[], evidence: string[] }}
 */
export function findGuard({ dir, repoRoot, fs = nodeFs }) {
  const settings = loadManagedSettings(dir, fs)
  const deny = denyRules(settings)
  const evidence = settings.errors.map((e) => `unreadable settings file ${e}`)
  if (!settings.files.length) evidence.push(`no managed settings under ${dir}`)
  const hooks = bashHooks(settings)
  const guardHook = hooks.find((h) => guardScriptFromHook(h.command))
  if (!guardHook) {
    if (hooks.length) return { status: 'unrecognised', script: null, deny, evidence: [...evidence, ...hooks.map((h) => `Bash hook in ${h.file} not recognised as the agent guard: ${h.command}`)] }
    return { status: 'absent', script: null, deny, evidence: [...evidence, 'no PreToolUse hook for Bash runs agent-guard/guard.mjs'] }
  }
  const script = guardScriptFromHook(guardHook.command)
  if (!fs.existsSync(script)) return { status: 'absent', script, deny, evidence: [...evidence, `${guardHook.file} registers ${script}, which does not exist`] }
  evidence.push(`guard registered in ${guardHook.file}: ${script}`)
  const repoCopy = path.join(repoRoot, 'scripts', 'agent-guard', 'guard.mjs')
  if (fs.existsSync(repoCopy)) {
    const same = sha256(fs, script) === sha256(fs, repoCopy)
    evidence.push(same ? 'installed guard matches scripts/agent-guard/guard.mjs' : 'installed guard DIFFERS from scripts/agent-guard/guard.mjs – re-run install.ps1 after a guard change')
  }
  return { status: 'installed', script, deny, evidence }
}

/**
 * Show `command` to the guard as a Bash tool call from `cwd`.
 * @returns {{ verdict: 'refused'|'allowed'|'error', detail: string }}
 */
export function askGuard(script, command, { cwd, run = runProcess }) {
  const payload = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd }
  const r = run(process.execPath, [script], { input: JSON.stringify(payload), cwd })
  if (r.code === 2) return { verdict: 'refused', detail: firstLine(r.stderr) }
  if (r.code === 0) return { verdict: 'allowed', detail: '' }
  return { verdict: 'error', detail: `guard exited ${r.code}: ${firstLine(r.stderr)}` }
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether a Claude Code `Bash(...)` deny rule matches `command` (simplified matcher). */
export function denyRuleMatches(rule, command) {
  const m = /^Bash\((.*)\)$/s.exec(String(rule).trim())
  if (!m) return false
  const inner = m[1].trim()
  const cmd = command.trim()
  if (inner === '' || inner === '*') return true
  if (inner.endsWith(':*')) {
    const prefix = inner.slice(0, -2)
    return cmd === prefix || cmd.startsWith(`${prefix} `)
  }
  if (inner.includes('*')) return new RegExp(`^${inner.split('*').map(escapeRe).join('.*')}$`, 's').test(cmd)
  return cmd === inner
}

/** The `origin` remote of `cwd` points at `repo` (the guard acts only inside such a clone). */
export function isCloneOf(cwd, repo, run = runProcess) {
  const r = run('git', ['-C', cwd, 'remote', 'get-url', 'origin'])
  return r.code === 0 && new RegExp(`[/:]${escapeRe(repo)}(\\.git)?$`).test(r.stdout.trim())
}

/**
 * Probe a list of cases [{ label, command, expect: 'refused'|'allowed' }].
 * `useDeny` lets a matching managed deny rule count as refused.
 * @returns {{ rows: object[], mismatches: object[] }}
 */
export function probeCases(guard, cases, { cwd, run = runProcess, useDeny = false }) {
  const rows = cases.map((c) => {
    const asked = guard.script ? askGuard(guard.script, c.command, { cwd, run }) : { verdict: 'allowed', detail: 'no guard installed' }
    const rule = useDeny ? guard.deny.find((r) => denyRuleMatches(r, c.command)) : undefined
    const actual = asked.verdict === 'refused' || rule ? 'refused' : asked.verdict
    const by = asked.verdict === 'refused' ? 'guard' : rule ? `deny rule ${rule}` : asked.detail || 'guard'
    return { ...c, actual, by }
  })
  return { rows, mismatches: rows.filter((r) => r.actual !== r.expect) }
}

/** One evidence line per probed case. */
export function caseLine(row) {
  const ok = row.actual === row.expect ? 'ok' : 'MISMATCH'
  return `${ok}: ${row.label} – expected ${row.expect}, got ${row.actual} (${row.by}) – \`${row.command}\``
}
