// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The verdicts of the agent guard on `gh` commands. */
import { PROTECTED_BRANCHES, ask, refuse } from './verdicts.mjs'

/** `gh <group> <action>` that only the owner does. */
const OWNER_ACTS = {
  secret: ['set', 'delete', 'remove'],
  variable: ['set', 'delete', 'remove'],
  ruleset: ['create', 'edit', 'delete'],
  workflow: ['enable', 'disable'],
  repo: ['edit', 'delete', 'rename', 'archive', 'unarchive', 'deploy-key']
}
const RELEASE_ACTS = ['create', 'edit', 'upload', 'delete', 'delete-asset']
const SETTINGS_PATH =
  /(rulesets|\/protection\b|\/environments\b|\/secrets\b|\/variables\b|\/actions\/permissions|\/actions\/runner|\/hooks\b|\/installations?\b|\/collaborators\b|\/keys\b|\/pages\b|\/immutable-releases|\/autolinks|\/teams\b|\/members\b|\/memberships\b)/
const GRAPHQL_CHANGE = /BranchProtectionRule\b|Ruleset|updateRepository|(?:create|update|delete)Environment|mergePullRequest/
const BRANCH = `(?:${PROTECTED_BRANCHES.join('|')})`
/** Routes of the GitHub API whose change is refused, with the reason. */
const REFUSED_ROUTES = [
  [SETTINGS_PATH, 'changes settings, secrets or access'],
  [/^repos\/[^/]+\/[^/]+\/?$/, 'changes the repository settings'],
  [/\/actions\/workflows\/[^/]+\/(?:enable|disable)\b/, 'changes which checks run'],
  [/\/pulls\/\d+\/merge\b/, 'merges without the checks'],
  [new RegExp(`/git/refs/heads/${BRANCH}\\b`), 'moves a protected branch']
]
/** Routes where a name in a variable changes nothing that matters. */
const HARMLESS = /\/(?:issues|pulls|comments|labels|check-runs|actions\/runs|actions\/caches)\b/

function optionValue(args, long, short) {
  const at = args.findIndex((arg) => arg === long || arg.startsWith(`${long}=`) || arg.startsWith(short))
  if (at === -1) return ''
  return args[at] === long || args[at] === short ? (args[at + 1] ?? '') : args[at].replace(/^(?:--[a-z-]+=|-[A-Za-z]=?)/, '')
}

/** A merge or a new file version through the API goes past the pull request. */
function writesToProtected(route, body) {
  if (/\/merges$/.test(route)) return new RegExp(`\\bbase=${BRANCH}(?:\\s|$)`).test(body)
  // Without `branch=` GitHub takes the default branch, develop.
  return /\/contents\//.test(route) && (!/\bbranch=/.test(body) || new RegExp(`\\bbranch=${BRANCH}(?:\\s|$)`).test(body))
}

function judgeApi(args) {
  const method = optionValue(args, '--method', '-X').toUpperCase()
  const hasBody = args.some((arg) => /^(?:--field|--raw-field|--input)(?:=|$)|^-[fF]/.test(arg))
  if (method === 'GET' || (method === '' && !hasBody)) return null
  const body = args.join(' ')
  const route = args.map((arg) => arg.replace(/^https:\/\/api\.github\.com/i, '').replace(/^\//, '')).find((arg) => /^(?:repos|orgs|user|enterprises|app|graphql|markdown|gists)\b/.test(arg))
  const what = `gh api ${method || 'POST'} ${route ?? ''}`.trim()
  if (route === undefined) return ask(`the guard cannot read what ${what} changes`)
  if (route.startsWith('graphql')) return /mutation/.test(body) && GRAPHQL_CHANGE.test(body) ? refuse('this changes settings or rules, or merges without the checks') : null
  const refused = REFUSED_ROUTES.find(([pattern]) => pattern.test(route))
  if (refused) return refuse(`${what} ${refused[1]}`)
  if (writesToProtected(route, body)) return refuse(`${what} writes to a protected branch without a pull request`)
  if (/\/git\/refs\/tags\/v[\d$]/.test(route) || (/\/git\/refs$/.test(route) && /refs\/tags\/v[\d$]/.test(body))) return ask(`${what} makes or moves a version tag`)
  if (/\/releases\b/.test(route)) return ask(`${what} changes a release`)
  if (/\/workflows\/release\.yml\/dispatches/.test(route)) return ask(`${what} can start a release`)
  return /[$`]/.test(route) && !HARMLESS.test(route) ? ask(`the guard cannot read the address in ${what}`) : null
}

export function judgeGh(words) {
  // `gh -R owner/name pr merge` and `gh pr -R … merge`: the option may stand anywhere.
  const args = words.slice(1).filter((word, i, all) => !/^(?:-R|--repo)$/.test(word) && !/^(?:-R|--repo)$/.test(all[i - 1] ?? '') && !/^--repo=/.test(word))
  const [group, action] = args
  if (group === 'api') return judgeApi(args.slice(1))
  if (group === 'pr' && action === 'merge' && args.some((arg) => /^--admin(?:=true)?$/.test(arg))) return refuse('gh pr merge --admin skips the required checks')
  if (OWNER_ACTS[group]?.includes(action)) return refuse(`gh ${group} ${action} is the owner's act`)
  if (group === 'release' && RELEASE_ACTS.includes(action)) return ask(`gh release ${action} publishes or changes a release`)
  if (group === 'workflow' && action === 'run' && args.some((arg) => /^release(?:\.yml)?$/i.test(arg)) && args.some((arg) => /dry-run=false/.test(arg))) return ask('this starts a real release')
  return null
}
