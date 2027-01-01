// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// The kinds of manual test that a person can choose for a round. Four groups of four, because a question of Claude Code
// has at most four answers and a message at most four questions. How to run each one:
// .claude/skills/manual-test/references/categories.md.

const here = process.platform === 'darwin' ? ['mac'] : process.platform === 'linux' ? ['linux'] : process.arch === 'arm64' ? ['win', 'win-arm64'] : ['win']

/**
 * ids, p, own - the written cases that belong to it (`own`: only the rows for this system)
 * session     - it also has work without written steps; then the plan gets an entry such as X-POKE-AROUND, so that a
 *               category that nobody ran stands as open in the report
 */
export const CATEGORIES = {
  smoke: { group: 'Known cases', label: 'Smoke', ids: ['SMK'] },
  regression: { group: 'Known cases', label: 'Regression', p: 1 },
  stories: { group: 'Known cases', label: 'User stories', ids: ['STORY'] },
  changes: { group: 'Known cases', label: 'New features and fixes', session: true },
  'poke-around': { group: 'Unknown faults', label: 'Poke around', session: true },
  'break-it': { group: 'Unknown faults', label: 'Break it', ids: ['SYS-S3', 'SYS-S7', 'SYS-S8'], session: true },
  'long-use': { group: 'Unknown faults', label: 'Long use and speed', ids: ['SYS-S10', 'TREE-S11'], session: true },
  gaps: { group: 'Unknown faults', label: 'Gaps in the test book', session: true },
  'look-and-feel': { group: 'The user', label: 'Look and feel', ids: ['UX'], session: true },
  'first-time': { group: 'The user', label: 'First-time user', ids: ['APP-S1'], session: true },
  access: { group: 'The user', label: 'Keyboard and access', ids: ['KEY', 'TREE-S8', 'HP-S11', 'BRW-S17', 'PV-S12', 'SYS-S12'], session: true },
  guide: { group: 'The user', label: 'User guide', session: true },
  'data-safety': { group: 'Risk and system', label: 'Nothing gets lost', ids: ['APP-S2', 'APP-S6', 'ED-S7', 'ED-S8', 'SYS-S2', 'SYS-S9', 'SYS-S11'] },
  security: { group: 'Risk and system', label: 'Security and privacy', ids: ['HP-S4', 'HP-S5', 'HP-S13', 'TERM-S6', 'PT-S2', 'BRW-S11', 'BRW-S13', 'BRW-S15', 'BRW-S16', 'SYS-S13'], session: true },
  installed: { group: 'Risk and system', label: 'Installed app', ids: ['SYS-S1', 'APP-S5', 'MENU-S1'] },
  system: { group: 'Risk and system', label: 'This system', ids: ['SYS-S4', 'SYS-S5', 'SYS-S6'], own: true }
}

/** Whether a row can run on `os`, or on this computer. */
export const fitsHere = (c, os) => c.os === 'any' || (os ? [os] : here).includes(c.os)

/** The IDs of one category: its written cases for this system, then its session. `p` of the command wins. */
export function casesOf(name, all, { os, p } = {}) {
  const c = CATEGORIES[name]
  if (!Object.hasOwn(CATEGORIES, name)) throw new Error(`there is no category "${name}". The categories are: ${Object.keys(CATEGORIES).join(', ')}`)
  const most = p ?? c.p ?? 3
  const isNamed = (x) => (c.ids ? c.ids.some((id) => x.id.startsWith(`${id}-`) || x.id.startsWith(`${id}.`)) : Boolean(c.p))
  const isOwn = (x) => Boolean(c.own) && x.os !== 'any'
  return [
    ...all.filter((x) => (isNamed(x) || isOwn(x)) && x.p <= most && fitsHere(x, os)).map((x) => x.id),
    ...(c.session ? [`X-${name.toUpperCase()}`] : [])
  ]
}

/** With X-GAPS also X-GAPS-2 and so on, when they have a result. */
export const withMore = (ids, results) => [...ids, ...[...results.keys()].filter((id) => !ids.includes(id) && ids.some((x) => x.startsWith('X-') && id.startsWith(`${x}-`) && /^\d+$/.test(id.slice(x.length + 1))))]

/** The list for a person, and for the question that a round begins with. */
export function printCategories(all, o) {
  const groups = Map.groupBy(Object.entries(CATEGORIES), ([, c]) => c.group)
  return [...groups].flatMap(([group, list]) => [
    group,
    ...list.map(([name, c]) => {
      const ids = casesOf(name, all, o)
      const cases = ids.filter((id) => !id.startsWith('X-'))
      const person = all.filter((x) => x.who === 'Person' && cases.includes(x.id)).length
      return `  ${name.padEnd(14)} ${c.label}: ${cases.length} case(s)${person ? `, ${person} need a person` : ''}${c.session ? `${cases.length ? ' and' : ','} a session without written steps` : ''}`
    })
  ]).join('\n')
}
