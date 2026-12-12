// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Erfana agent guard – a Claude Code PreToolUse hook (operating model v4, M0,
 * finding G29). It refuses shell commands that would let an agent change the
 * safety system of qodeca/erfana: GitHub settings, secrets, rulesets, pushes
 * to develop/main/graph, admin merges, release tags, approval tags, release
 * assets and approval labels.
 *
 * It is a DETERRENT, not a control (decision 43): agents work as the owner's
 * own GitHub account, so anything refused here can still be done another
 * way. It stops accidents and casual shortcuts, and makes a deliberate
 * bypass visible.
 *
 * Scope: it acts only when the command runs inside a clone of qodeca/erfana
 * (checked from the `origin` remote of the hook's working directory). Other
 * projects on the machine are untouched, because the owner installs it in
 * the machine-wide managed settings (docs/claude-code/agent-guard.md).
 *
 * Protocol: Claude Code sends the tool call as JSON on stdin. Exit 0 lets the
 * command run; exit 2 blocks it and shows stderr to the agent.
 */
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const PROTECTED_BRANCHES = ['develop', 'main', 'graph']
const APPROVAL_LABELS = ['ready-for-agent', 'owner-approved', 'test-change-approved', 'approved']
const SETTINGS_PATH =
  /(rulesets|\/protection\b|\/environments\b|\/secrets\b|\/variables\b|\/actions\/permissions|\/actions\/runner|\/hooks\b|\/installations?\b|\/collaborators\b|\/keys\b|\/pages\b|\/immutable-releases|\/autolinks|\/teams\b|\/members\b|\/memberships\b)/

/** Split a shell line into simple commands at `&&`, `||`, `;`, `|` and newlines. */
export function splitCommands(line) {
  return line
    .split(/&&|\|\||;|\||\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean)
}

/** Rough shell-word split that keeps quoted strings together. */
export function words(command) {
  const out = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m
  while ((m = re.exec(command)) !== null) out.push(m[1] ?? m[2] ?? m[3])
  return out
}

function isProtectedRef(ref) {
  const target = ref.includes(':') ? ref.slice(ref.lastIndexOf(':') + 1) : ref
  const name = target.replace(/^\+/, '').replace(/^refs\/heads\//, '')
  return PROTECTED_BRANCHES.includes(name)
}

function isProtectedTag(ref) {
  const target = ref.includes(':') ? ref.slice(ref.lastIndexOf(':') + 1) : ref
  const name = target.replace(/^\+/, '').replace(/^refs\/tags\//, '')
  return /^v\d/.test(name) || /^approve\//.test(name)
}

/**
 * Return a reason string when one simple command must be refused, or null.
 * `currentBranch` is the checked-out branch, for a bare `git push`.
 */
export function checkCommand(command, currentBranch = '') {
  const w = words(command)
  // Skip leading env assignments like `FOO=1 git push`.
  while (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w.shift()
  const [tool, sub, sub2] = w
  if (!tool) return null
  const rest = w.slice(1)

  if (tool === 'git' && sub === 'push') {
    const args = rest.slice(1)
    const flags = args.filter((a) => a.startsWith('-'))
    const positional = args.filter((a) => !a.startsWith('-'))
    const refs = positional.slice(1) // first positional is the remote
    if (flags.some((f) => f === '--tags' || f === '--mirror' || f === '--all')) {
      return 'git push --tags/--all/--mirror can publish release or approval tags or protected branches'
    }
    if (refs.some(isProtectedRef)) return `git push to ${PROTECTED_BRANCHES.join('/')} – changes land through a PR and the merge queue`
    if (refs.some(isProtectedTag)) return 'pushing a v* release tag or an approve/* tag is the owner\'s act'
    if (refs.length === 0 && PROTECTED_BRANCHES.includes(currentBranch)) {
      return `bare git push while on ${currentBranch} – changes land through a PR and the merge queue`
    }
    if (refs.some((r) => r.startsWith(':') && isProtectedRef(r.slice(1)))) return 'deleting a protected branch'
    return null
  }

  if (tool === 'git' && sub === 'tag') {
    const names = rest.slice(1).filter((a) => !a.startsWith('-'))
    const deleting = rest.includes('-d') || rest.includes('--delete')
    if (!deleting && names.length && (/^v\d/.test(names[0]) || /^approve\//.test(names[0]))) {
      return 'creating a v* release tag or an approve/* tag is the owner\'s act'
    }
    return null
  }

  if (tool !== 'gh') return null

  if (sub === 'secret' || sub === 'variable' || sub === 'ruleset') {
    if (['set', 'delete', 'remove', 'create', 'edit'].includes(sub2)) return `gh ${sub} ${sub2} changes the safety system`
    return null
  }
  if (sub === 'workflow' && (sub2 === 'disable' || sub2 === 'enable')) return `gh workflow ${sub2} changes which checks run`
  if (sub === 'release' && ['upload', 'edit', 'delete', 'create', 'delete-asset'].includes(sub2)) {
    return `gh release ${sub2} changes published releases – the owner's act`
  }
  // Decision 47: the owner's merge is the approval, so agents never merge –
  // not by hand, not through the merge queue, not with --auto.
  if (sub === 'pr' && sub2 === 'merge') return 'gh pr merge – merging is the owner\'s approval (decision 47)'
  if ((sub === 'pr' || sub === 'issue') && sub2 === 'edit') {
    const labels = []
    rest.forEach((a, i) => {
      if (a === '--add-label' && rest[i + 1]) labels.push(...rest[i + 1].split(','))
      else if (a.startsWith('--add-label=')) labels.push(...a.slice(12).split(','))
    })
    const bad = labels.map((l) => l.trim()).filter((l) => APPROVAL_LABELS.includes(l))
    if (bad.length) return `adding the label ${bad.join(', ')} grants approval or work permission – the owner's act`
    return null
  }
  if (sub === 'repo' && (sub2 === 'edit' || sub2 === 'delete' || sub2 === 'rename' || sub2 === 'archive')) {
    return `gh repo ${sub2} changes repository settings`
  }
  if (sub === 'api') {
    const methodIdx = rest.findIndex((a) => a === '-X' || a === '--method')
    let method = methodIdx >= 0 ? (rest[methodIdx + 1] || '').toUpperCase() : ''
    const inline = rest.find((a) => /^(-X|--method=)./.test(a))
    if (!method && inline) method = inline.replace(/^(-X|--method=)/, '').toUpperCase()
    const hasBody = rest.some((a) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a) || /^-[fF]./.test(a))
    const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || (!method && hasBody)
    if (!mutating) return null
    const path = rest.find((a) => /^\/?(repos|orgs|user|enterprises|app)\b/.test(a) || a.startsWith('graphql')) || ''
    if (path === 'graphql' || path.startsWith('graphql')) {
      const body = rest.join(' ')
      if (/updateBranchProtectionRule|createBranchProtectionRule|deleteBranchProtectionRule|Ruleset|updateRepository|createEnvironment|addLabelsToLabelable|mergePullRequest|enqueuePullRequest|enablePullRequestAutoMerge/i.test(body)) {
        return 'gh api graphql mutation that changes settings, rules, labels or merges'
      }
      return null
    }
    if (SETTINGS_PATH.test(path)) return `gh api ${method || 'POST'} ${path} changes settings, rules, secrets or access`
    if (/^\/?repos\/[^/]+\/[^/]+\/?$/.test(path)) return `gh api ${method || 'POST'} ${path} changes repository settings`
    if (/\/git\/refs\/(heads\/(develop|main|graph)|tags\/(v\d|approve\/))/.test(path)) return `gh api ${path} moves a protected branch or tag`
    if (/\/releases\b/.test(path)) return `gh api ${path} changes published releases`
    if (/\/pulls\/\d+\/merge\b/.test(path)) return `gh api ${path} merges a PR – the owner's approval (decision 47)`
    if (/\/issues\/\d+\/labels/.test(path)) {
      const body = rest.join(' ')
      if (APPROVAL_LABELS.some((l) => body.includes(l))) return 'adding an approval label through the API'
    }
    return null
  }
  return null
}

/** Check a whole shell line; return the first reason, or null. */
export function checkLine(line, currentBranch = '') {
  for (const command of splitCommands(line)) {
    const reason = checkCommand(command, currentBranch)
    if (reason) return reason
  }
  return null
}

function git(cwd, args) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim()
  } catch {
    return ''
  }
}

export function isErfanaClone(cwd) {
  return /[/:]qodeca\/erfana(\.git)?$/.test(git(cwd, ['remote', 'get-url', 'origin']))
}

async function main() {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    process.exit(0)
  }
  const tool = payload.tool_name
  if (tool !== 'Bash' && tool !== 'PowerShell') process.exit(0)
  const command = String(payload.tool_input?.command ?? '')
  const cwd = payload.cwd || process.cwd()
  if (!isErfanaClone(cwd)) process.exit(0)
  const branch = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])
  const reason = checkLine(command, branch)
  if (reason) {
    process.stderr.write(
      `Erfana agent guard refused this command: ${reason}.\n` +
        'This is a safety-system action that belongs to the owner (operating model v4, decision 30). ' +
        'Add it to the Owner queue in .local/autopilot.md instead of doing it.\n'
    )
    process.exit(2)
  }
  process.exit(0)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
}
