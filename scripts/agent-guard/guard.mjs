// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Erfana agent guard – a Claude Code hook that runs before each shell command. It refuses a few commands, asks the
 * owner about a few others, and says nothing about the rest. The lists and their reasons: docs/claude-code/agent-guard.md.
 *
 * It stops accidents and is not a wall: agents work with the owner's GitHub account. The walls are the branch and tag
 * rules on GitHub. It judges a command only when it runs in a clone of qodeca/erfana, read from the `origin` address.
 *
 * Protocol: the tool call comes as JSON on stdin. Exit 2 refuses, and stderr goes to the agent. Exit 0 with a
 * `permissionDecision` of `ask` on stdout asks the owner. Exit 0 with nothing lets the command run.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { hasPassed } from '../lib/check-record.mjs'
import { judgeGh } from './judge-gh.mjs'
import { commandsOf, fromPowerShell } from './shell-words.mjs'
import { PROTECTED_BRANCHES, ask, isVersionTag, refuse } from './verdicts.mjs'

/** Options of git itself that take the next word as their value. */
const GIT_VALUE_OPTIONS = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env'])
/** Options of `git push` that take the next word as their value. */
const PUSH_VALUE_OPTIONS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec'])
/** What changes the commit that a later push in the same line sends. */
const MOVES = new Set(['commit', 'merge', 'pull', 'rebase', 'cherry-pick', 'revert', 'am', 'reset', 'checkout', 'switch'])
/** The spellings of "the branch I am on" that agents use. */
const CURRENT_BRANCH = /^(?:HEAD|@|(?:\$\(|`)git (?:branch --show-current|rev-parse --abbrev-ref HEAD|symbolic-ref --short HEAD)(?:\)|`))$/

/**
 * The folder after `cd to` in the folder `from`. A name the guard cannot read, such as `$DIR` or `-`, gives the folder
 * of the session: a command is let through as "not Erfana" only when its folder is known.
 */
function into(from, to) {
  if (to === undefined || to === '-' || /[$`]/.test(to)) return '.'
  const dir = to.replace(/^~(?=\/|$)/, os.homedir())
  return path.isAbsolute(dir) ? dir : path.join(from, dir)
}

/** `git -c a=b -C dir push x` → the folder, `push` and `['x']`. */
export function gitCall(words, from = '.') {
  let dir = from
  let i = 1
  for (; i < words.length && words[i].startsWith('-'); i++) {
    if (words[i].startsWith('--git-dir=')) dir = into(dir, words[i].slice('--git-dir='.length))
    if (!GIT_VALUE_OPTIONS.has(words[i])) continue
    if (words[i] === '-C' || words[i] === '--git-dir') dir = into(dir, words[i + 1])
    i++
  }
  return { dir, sub: words[i], args: words.slice(i + 1) }
}

/** Options and other words apart; `takesValue` are the options whose value is the next word. */
function split(args, takesValue) {
  const options = []
  const rest = []
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('-')) rest.push(args[i])
    else {
      options.push(args[i])
      if (takesValue.has(args[i])) i++
    }
  }
  /** Git also takes the start of a long option, such as `--forc`. */
  const has = (long, short) =>
    options.some((option) => {
      const name = option.replace(/=.*$/, '')
      return (name.length >= 4 && long.startsWith(name)) || (short !== undefined && new RegExp(`^-[a-zA-Z]*${short}`).test(option))
    })
  return { rest, has }
}

/** What a word like `+HEAD:refs/heads/main` sends (`HEAD`) and where to (`main`). */
function readRef(ref, branch) {
  const [source, target = source] = ref.replace(/^\+/, '').split(/:(?![^(]*\))/)
  const name = CURRENT_BRANCH.test(target) ? branch : target.replace(/^refs\/(?:heads|tags)\//, '')
  return { source: CURRENT_BRANCH.test(source) ? 'HEAD' : source, target: name, deletes: ref.startsWith(':') }
}

function judgePush({ dir, args }, state) {
  const { rest, has } = split(args, PUSH_VALUE_OPTIONS)
  const words = rest.slice(1)
  if (['--force', '--force-with-lease', '--force-if-includes'].some((option) => has(option)) || has('--force', 'f') || words.some((word) => word.startsWith('+'))) {
    return refuse('a force push can lose work')
  }
  if (['--all', '--branches', '--mirror', '--tags'].some((option) => has(option))) return refuse('git push --all, --mirror or --tags publishes more than was meant')
  const branch = state.branch(dir)
  const refs = words.length > 0 ? words.map((word) => readRef(word, branch)) : [{ source: 'HEAD', target: branch, deletes: false }]
  const deletes = has('--delete', 'd') || refs.every((ref) => ref.deletes)
  const guarded = refs.map(({ target }) => target).filter((target) => PROTECTED_BRANCHES.includes(target))
  if (guarded.length > 0 && (deletes || refs.some((ref) => ref.deletes && guarded.includes(ref.target)))) return refuse(`this deletes ${guarded.join(', ')}`)
  if (state.moved && !deletes && !refs.every(({ target }) => isVersionTag(target))) return refuse('the line changes the branch before it pushes, so the guard cannot see what goes out. Push in a command of its own')
  if (guarded.length > 0) return ask(`this pushes to ${guarded.join(', ')}, which only a release does`)
  if (refs.some(({ target }) => isVersionTag(target))) return ask('this publishes or removes a version tag, which only a release does')
  if (has('--follow-tags')) return ask('--follow-tags also publishes tags')
  if (refs.some(({ target }) => /[$`]/.test(target))) return ask('the guard cannot read the name of the branch or tag. Write it out')
  if (deletes || has('--dry-run', 'n') || refs.every((ref) => state.checked(dir, ref.source))) return null
  const loose = state.clean(dir) ? '' : ' The folder also holds changes that are not in the commit: commit them or move them away first.'
  return refuse(`npm run check has not passed on exactly this code. Run it, then push (SDLC.md § The checks).${loose}`)
}

function judgeTag(args) {
  const { rest, has } = split(args, new Set(['-m', '--message', '-F', '--file', '-u', '--local-user', '--cleanup']))
  const reads = has('--list', 'l') || has('--contains') || has('--points-at') || has('--merged') || has('--verify', 'v') || args.some((arg) => /^-n\d*$/.test(arg))
  return !reads && rest.some((name) => isVersionTag(name) || /[$`]/.test(name)) ? ask('this makes or removes a version tag, which only a release does') : null
}

function judgeNpm(words) {
  const { rest, has } = split(words.slice(1), new Set())
  if (!['install', 'i', 'in', 'ins', 'inst', 'isntall', 'add'].includes(rest[0]) || rest.length > 1) return null
  if (has('--package-lock-only') || has('--no-package-lock') || has('--no-save') || has('--global', 'g')) return null
  return refuse('a bare npm install rewrites the lock file. Use npm ci, or npm install <package>')
}

/** Commands that stop processes by name, and so also those of other agents. */
function judgeStop([program, ...args]) {
  const byName =
    (program === 'pkill' && !args.some((arg) => /^-(?:P|-parent)/.test(arg))) ||
    program === 'killall' ||
    (/^taskkill$/i.test(program) && args.some((arg) => /^(?:\/{1,2}|-)im$/i.test(arg))) ||
    (/^(?:stop-process|spps)$/i.test(program) && args.some((arg) => /^-(?:n|name|processname)$/i.test(arg))) ||
    (program === 'kill' && args.some((arg) => /\b(?:pgrep|pidof)\b(?!.*\s-P)/.test(arg)))
  return byName ? refuse('this stops processes by name, also those of other agents. Stop the process id you started') : null
}

/** The verdict on one simple command, or null when it may run. `state`: see {@link stateOf}. */
export function judge(words, state) {
  if (words[0] === 'git') {
    const call = gitCall(words, state.at)
    if (!state.ours(call.dir)) return null
    if (call.sub === 'push') return judgePush(call, state)
    return call.sub === 'tag' ? judgeTag(call.args) : null
  }
  if (words[0] === 'gh') return state.ours(state.at) || /qodeca\/erfana(?![\w-])/i.test(words.join(' ')) ? judgeGh(words) : null
  if (words[0] === 'npm') return state.ours(state.at) ? judgeNpm(words) : null
  return judgeStop(words)
}

/** For a test, or for a line without its folder: an Erfana clone where everything passed. */
const NOTHING_KNOWN = { ours: () => true, branch: () => '', checked: () => true, clean: () => true }

const CHANGES_FOLDER = /^(?:cd|pushd|set-location|sl)$/i
const LISTS_PROCESSES = /^(?:pgrep|pidof|ps|get-process|gps)$/i
const STOPS_PROCESSES = /^(?:kill|stop-process|spps)$/i

/** The verdict on a whole shell line: the first refusal, else the first question, else null. */
export function judgeLine(line, known = NOTHING_KNOWN) {
  const verdicts = []
  let at = '.'
  let moved = false
  const commands = commandsOf(line)
  for (const words of commands) {
    if (CHANGES_FOLDER.test(words[0])) at = into(at, words[1])
    verdicts.push(judge(words, { ...known, at, moved }))
    if (words[0] === 'git' && MOVES.has(gitCall(words).sub)) moved = true
  }
  // `pgrep x | xargs kill`: the kill has no process id of its own.
  if (commands.some(([program, ...args]) => LISTS_PROCESSES.test(program) && !args.includes('-P')) && commands.some(([program, ...args]) => STOPS_PROCESSES.test(program) && args.every((arg) => arg.startsWith('-')))) {
    verdicts.push(judgeStop(['killall']))
  }
  const found = verdicts.filter(Boolean)
  return found.find((verdict) => verdict.decision === 'refuse') ?? found[0] ?? null
}

function git(dir, ...args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim()
  } catch {
    return ''
  }
}

export const isErfanaClone = (dir) => /[/:]qodeca\/erfana(?:\.git)?\/?$/i.test(git(dir, 'remote', 'get-url', 'origin'))

/**
 * What only the folder knows, for a folder as the command names it: is it an Erfana clone, which branch is checked out,
 * has the full check passed on the code of `ref`, and are all changes committed.
 */
export function stateOf(cwd) {
  const at = (dir) => {
    const folder = path.resolve(cwd, dir)
    return existsSync(folder) ? folder : cwd
  }
  return {
    ours: (dir) => isErfanaClone(at(dir)),
    branch: (dir) => git(at(dir), 'rev-parse', '--abbrev-ref', 'HEAD'),
    checked: (dir, ref) => hasPassed(git(at(dir), 'rev-parse', '--show-toplevel'), git(at(dir), 'rev-parse', '--verify', '--quiet', `${ref}^{tree}`)),
    clean: (dir) => git(at(dir), 'status', '--porcelain') === ''
  }
}

const refusal = (reason) => {
  process.stderr.write(`Erfana agent guard refused this command: ${reason}.\nDo not look for another way. Do the work that does not need it, then tell the owner (docs/claude-code/agent-guard.md).\n`)
  process.exitCode = 2
}

/** The shell line of a tool call, or null when the call is not one. */
function lineOf(raw) {
  try {
    const { tool_name: tool, tool_input: input, cwd } = JSON.parse(raw)
    if (typeof input?.command !== 'string' || (tool !== 'Bash' && tool !== 'PowerShell')) return null
    return { line: tool === 'PowerShell' ? fromPowerShell(input.command) : input.command, cwd: cwd || process.cwd() }
  } catch {
    return null
  }
}

async function main() {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  const call = lineOf(raw)
  if (call === null) return
  try {
    const verdict = judgeLine(call.line, stateOf(call.cwd))
    if (verdict?.decision === 'refuse') refusal(verdict.reason)
    if (verdict?.decision === 'ask') process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: `Erfana agent guard: ${verdict.reason}.` } }))
  } catch (error) {
    // A fault of the guard must not open the door for the commands it is here for, and must not stop all other work.
    if (/\b(?:push|gh|tag|npm|p?kill)\b/.test(call.line)) refusal(`the guard itself failed (${error.message})`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
