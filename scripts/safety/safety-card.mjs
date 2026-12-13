// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Plain-words card (operating model v4, M0, finding G88), first version.
 *
 * On a pull request that changes a protected path (contract/protected-paths.yml)
 * CI posts one comment – found again by a hidden marker and edited in place,
 * never posted twice – that says in plain words whether the change tightens or
 * loosens the safety system, lists each protected file, and shows the "Try to
 * break it" evidence and, for a loosening change, the reason, both taken from
 * the PR description. There is no approval box: nothing is signed (decision
 * 46); merging through the queue is the approval (decisions 47 and 52).
 *
 *   node scripts/safety/safety-card.mjs <pr-number>
 *
 * Needs GITHUB_REPOSITORY and a `gh` login. DRY_RUN=1 prints the card and the
 * action it would take without writing. IS_FORK=true (a PR from a fork, whose
 * token cannot write) prints the card to the log and skips the comment.
 */
import { pathToFileURL } from 'node:url'
import { createGitHub } from './github.mjs'
import { classifyPath, loadContract } from './protected-paths.mjs'

export const MARKER = '<!-- erfana:safety-card -->'
/** Only comments by this account count as the card, so nobody can plant one. */
export const CARD_AUTHOR = 'github-actions[bot]'
const MAX_QUOTE = 300

/**
 * RegExp that finds a loosening key on an added line: `allowList:`, `exclude =`,
 * `"skip":`, or a call of exactly `.skip(` / `.skipIf(` – not `.skipWaiting(`.
 */
export function keyPattern(keys) {
  const words = keys.join('|')
  return new RegExp(`(?:^|[^A-Za-z0-9])((?:${words})[A-Za-z0-9_-]*)["']?\\s*[:=]|\\.((?:${words})(?:If)?)\\s*\\(`, 'i')
}

/** Loosening keys set on lines the patch adds (not removes), in order, without repeats. */
export function addedKeys(patch, keys) {
  const re = keyPattern(keys)
  const found = []
  for (const line of patch.split('\n')) {
    if (!line.startsWith('+') || line.startsWith('+++')) continue
    const m = re.exec(line.slice(1))
    const key = m && (m[1] ?? m[2])
    if (key && !found.includes(key)) found.push(key)
  }
  return found
}

/**
 * Label one changed file. Returns null for a file outside the safety system.
 * @returns {{ path: string, label: string, additions: number, deletions: number,
 *   loosens: boolean, why: string } | null}
 */
export function labelFile(contract, file) {
  const now = classifyPath(contract, file.filename)
  const before = file.previousFilename ? classifyPath(contract, file.previousFilename) : null
  if (!now.protected && !before?.protected) return null
  const shown = file.previousFilename ? `${file.previousFilename} → ${file.filename}` : file.filename
  const base = { path: shown, label: (now.protected ? now : before).label, additions: file.additions, deletions: file.deletions }
  const loosens = (why) => ({ ...base, loosens: true, why })
  if (now.loosening ?? before?.loosening) {
    const glob = now.loosening ?? before.loosening
    return loosens(glob.startsWith('.github/workflows/') ? 'workflow file' : `on the loosening list (${glob})`)
  }
  if (file.status === 'removed') return loosens('file removed')
  if (!now.protected) return loosens('moved out of the safety system')
  if (file.patch == null) return loosens('diff too large to scan – check by hand')
  const keys = addedKeys(file.patch, contract.loosening.keys)
  if (keys.length) return loosens(`adds or changes ${keys.join(', ')}`)
  if (file.additions === 0 && file.deletions > 0) return loosens('only removes lines')
  return { ...base, loosens: false, why: 'tightens or neutral' }
}

/** Text after the first "<label>:" line of the PR description, or null. Markdown bullets and bold are ignored. */
export function bodyField(body, label) {
  const want = label.toLowerCase()
  for (const raw of String(body ?? '').split(/\r?\n/)) {
    const line = raw.replace(/^[\s>*_-]+/, '').replace(/[*_]+(?=\s*:)/, '')
    const colon = line.indexOf(':')
    if (colon < 0 || line.slice(0, colon).trim().toLowerCase() !== want) continue
    const value = line.slice(colon + 1).replace(/^[\s*_]+|[\s*_]+$/g, '')
    if (value) return value
  }
  return null
}

/**
 * Show untrusted text (a PR description line, a file name) as inline code: it
 * cannot add headings, links, @-mentions, HTML or a fake marker to the card.
 */
export function quote(text, max = MAX_QUOTE) {
  let s = String(text).replace(/\s+/g, ' ').replace(/`/g, "'").trim()
  if (s.length > max) s = `${s.slice(0, max - 1)}…`
  return `\`${s.replace(/\|/g, '\\|')}\``
}

/**
 * Build the card's Markdown, or null when the PR changes no protected path.
 * @param p.files the PR's changed files (see github.mjs pullFiles)
 * @param p.body the PR description
 * @param p.headSha the commit the card describes
 */
export function buildCard({ contract, files, body, headSha }) {
  const rows = files.map((f) => labelFile(contract, f)).filter(Boolean)
  if (rows.length === 0) return null
  const loosens = rows.some((r) => r.loosens)
  const others = files.length - rows.length
  const lines = [MARKER]
  lines.push(loosens ? '**Loosens** – read the reason line before merging.' : '**Tightens or neutral** – read the list.')
  lines.push('')
  lines.push(
    `This pull request changes ${rows.length} file${rows.length === 1 ? '' : 's'} of the safety system` +
      (others ? ` (and ${others} other file${others === 1 ? '' : 's'})` : '') +
      '. Merging it through the queue is the approval; there is nothing to sign (decisions 46, 47 and 52).',
  )
  lines.push('', '| File | Part of the safety system | Lines | Label |', '|---|---|---|---|')
  for (const r of rows) {
    lines.push(`| ${quote(r.path)} | ${r.label} | +${r.additions} −${r.deletions} | ${r.loosens ? 'loosens' : 'tightens or neutral'}${r.loosens ? ` – ${r.why}` : ''} |`)
  }
  const tryIt = bodyField(body, 'Try to break it')
  lines.push('')
  lines.push(
    `**Try to break it:** expected – the attack worked before this change and is blocked after it (G89). ` +
      `Given: ${tryIt ? quote(tryIt) : 'missing'}.`,
  )
  if (loosens) {
    const reason = bodyField(body, 'Reason')
    lines.push('', `**Reason:** ${reason ? quote(reason) : 'missing – ask why?'}`)
  }
  lines.push('', `<sub>For commit ${quote(String(headSha ?? 'unknown').slice(0, 12))}. Written by CI from the base branch's scripts/safety/safety-card.mjs; edited in place on every push.</sub>`)
  return lines.join('\n')
}

/** The text that replaces a card when a later push leaves no protected path. */
export function clearedCard(headSha) {
  return [MARKER, '**No longer a safety-system change** – this pull request changes no protected path any more.', '', `<sub>For commit ${quote(String(headSha ?? 'unknown').slice(0, 12))}.</sub>`].join('\n')
}

/** Existing cards on the PR: comments by CARD_AUTHOR whose body starts with MARKER, oldest first. */
export function findCards(comments) {
  return comments.filter((c) => c.author === CARD_AUTHOR && String(c.body ?? '').startsWith(MARKER))
}

/**
 * Decide what to do: { action: 'create'|'update'|'none', id?, body?, extra }.
 * `extra` counts surplus cards (left alone; only the oldest is edited).
 */
export function planComment(card, comments, headSha) {
  const cards = findCards(comments)
  const extra = Math.max(cards.length - 1, 0)
  if (card === null) {
    return cards.length ? { action: 'update', id: cards[0].id, body: clearedCard(headSha), extra } : { action: 'none', extra }
  }
  if (cards.length === 0) return { action: 'create', body: card, extra }
  if (cards[0].body === card) return { action: 'none', id: cards[0].id, extra }
  return { action: 'update', id: cards[0].id, body: card, extra }
}

/** Run the card step; returns the exit code. */
export function run({ number, gh, contract, dryRun = false, isFork = false, log = console.log }) {
  const pr = gh.pull(number)
  const card = buildCard({ contract, files: gh.pullFiles(number), body: pr.body, headSha: pr.headSha })
  if (card === null) log(`#${number} changes no protected path.`)
  else log(`Plain-words card for #${number}:\n${card}`)
  if (isFork) {
    log('This pull request comes from a fork, so the token cannot comment; the card is in this log only.')
    return 0
  }
  const plan = planComment(card, gh.comments(number), pr.headSha)
  if (plan.extra) log(`::warning::#${number} has ${plan.extra} extra card comment(s); only the oldest is updated.`)
  const target = plan.id ? ` comment ${plan.id}` : ''
  if (plan.action === 'none') {
    log(`Nothing to post${target ? ` – the card${target} is current` : ''}.`)
    return 0
  }
  if (dryRun) {
    log(`DRY_RUN: would ${plan.action}${target} on #${number}.`)
    return 0
  }
  if (plan.action === 'create') gh.createComment(number, plan.body)
  else gh.updateComment(plan.id, plan.body)
  log(`Card ${plan.action === 'create' ? 'posted' : `updated (${target.trim()})`} on #${number}.`)
  return 0
}

function main() {
  const number = Number(process.argv[2])
  if (!Number.isInteger(number) || number <= 0) {
    console.error('usage: node scripts/safety/safety-card.mjs <pr-number>  (needs GITHUB_REPOSITORY; DRY_RUN=1 to only print)')
    return 2
  }
  return run({
    number,
    gh: createGitHub(process.env.GITHUB_REPOSITORY),
    contract: loadContract(),
    dryRun: ['1', 'true'].includes(process.env.DRY_RUN ?? ''),
    isFork: process.env.IS_FORK === 'true',
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main()
  } catch (err) {
    console.error(`::error::Plain-words card could not run: ${err.message}`)
    process.exitCode = 2
  }
}
