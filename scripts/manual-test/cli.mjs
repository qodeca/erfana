// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// `npm run manual -- <command>` – the test data, servers and case lists of docs/testing/manual/.
//
//   setup [project…]         make the test projects in .local/erfana-manual
//   reset <project…|all>     put projects back to their first state; Erfana can keep them open
//   check [project…]         compare all data, try all servers; with names, only the files of these projects
//   serve start|stop|status [name…|all]
//   cases [ID…] [--smoke] [--p 1] [--who Agent] [--os mac] [--feature TREE-13] [--todo <results file>]
//   lint                     check that the case tables can be read by this tool
//   round [name]             start a results file and a state file in .local/manual-test/
//   categories               the kinds of test to choose from, with their number of cases on this system
//   plan [ID…] [--category smoke] [filters of cases] [--save --wish "…"]   how many cases that is; --save keeps them as the plan
//   status [n]               what the newest round has, needs and does next
//   app start [--installed <program>] [--crash] | stop [--force] | status   an Erfana of its own for the round
//   do <actions…>            the real mouse and keyboard: click "Name" | tap x y | hover x y picture | tip x y picture | hoverclick x y |
//                            drag x y x2 y2 | scroll x y down 5 | type "text" | key mod+s | see "text" | gone "text" |
//                            wait 2 | look picture | screen picture | list "part" | window "title" | size 1400 900.
//                            After a press: +right +middle +double +ctrl +shift +alt +cmd +role=button +nth=2
//   do --file <list.json>    the same words as a JSON list, for texts that a shell would change
//   result <case> <PASS|FAIL|KNOWN|"NOT RUN"> "what I saw" --picture <file> [--disk "…"] [--finding F01] [--person]
//   finding <file.json|-> [F01]                                  keeps a fault, a doubt or a remark about the look
//   second-look next [how many to skip] | save <file.json|->     what a second reader must look at, and the answers
//   gap <part> "what no case shows" --source "…"                 keeps a hole in the test book
//   note "…" | incident "…"  a question, or a press that went to a wrong place
//   pause | go-on            gives the mouse back to the person; lets the test go on
//   report | save-report ["…"]                                   the report; its public copy in docs/testing/reports
//   backup | restore         keep the settings and saved keys of ~/.erfana
//   clean                    stop the servers and delete .local/erfana-manual

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { baseDir, assertBase } from './lib/paths.mjs'
import { askGit, checkProject, plan, programPath, removeBase, resetProject, setup } from './lib/build.mjs'
import { SERVERS } from './lib/servers.mjs'
import { start, stop, stopAll, whoIs } from './lib/serve.mjs'
import { backup, backupDir, restore, savedKeys } from './lib/backup.mjs'
import { roundCommands } from './lib/commands.mjs'
import { assertRoundName, writeMeta } from './lib/record.mjs'
import { checkFilters, choose, doneIn, faults, print, readCases, readHead } from './lib/cases.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const DOCS = join(ROOT, 'docs/testing/manual')
const ERFANA = join(homedir(), '.erfana')
/** One file in the home folder: a case needs a path that starts with `~/`. */
const HOME_FILE = { path: join(homedir(), 'erfana-manual-test.md'), text: 'A file in the home folder, for the manual tests.\n' }

export async function loadProjects() {
  const dir = join(HERE, 'projects')
  const names = readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort()
  return plan((await Promise.all(names.map((n) => import(pathToFileURL(join(dir, n)).href)))).flatMap((m) => m.default))
}

function pick(projects, names) {
  if (!names.length || names.includes('all')) return projects
  const wrong = names.filter((n) => !projects.has(n))
  if (wrong.length) throw new Error(`no project ${wrong.join(', ')}. The projects are: ${[...projects.keys()].join(', ')}`)
  return new Map(names.map((n) => [n, projects.get(n)]))
}

function report(problems, good) {
  for (const p of problems) console.log(`MISSING  ${p.item} – ${p.why} – needed by ${p.neededBy}`)
  if (problems.length) process.exitCode = 1
  else console.log(good)
}

function putHomeFile() {
  if (!existsSync(HOME_FILE.path)) writeFileSync(HOME_FILE.path, HOME_FILE.text)
}

async function check(base, projects, onlyFiles) {
  assertBase(base)
  const problems = [...projects.values()].flatMap((p) => checkProject(base, p))
  if (onlyFiles) return report(problems, 'READY')
  if (!existsSync(HOME_FILE.path)) problems.push({ item: HOME_FILE.path, why: 'is missing', neededBy: 'TERM-S6' })
  for (const [tool, neededBy] of [['git', 'all'], ['ffmpeg', 'images, transcription'], ['soffice', 'IMP-S3'], ['openssl', 'BRW-S13']]) {
    if (!programPath(tool)) problems.push({ item: tool, why: 'the program was not found', neededBy })
  }
  for (const name of Object.keys(SERVERS)) {
    const before = await whoIs(name)
    try {
      await start(base, name)
      if (!before) await stop(base, name)
    } catch (e) {
      problems.push({ item: `server ${name}`, why: e.message, neededBy: SERVERS[name].use })
    }
  }
  console.log(`${savedKeys(ERFANA).length ? 'KEY      this account has a saved API key: in an Erfana without "app start", do not run SET-S5 and TR-S1 to TR-S3' : 'ok       no saved API key on this account'}`)
  console.log(`${existsSync(backupDir(ERFANA)) ? 'ok       the settings have a backup' : 'NOTE     the settings have no backup: run "npm run manual -- backup" with Erfana closed'}`)
  report(problems, 'READY')
}

function round(name) {
  const commit = askGit(ROOT, 'rev-parse', 'HEAD')
  const id = name ?? `${new Date().toISOString().slice(0, 10)}-${askGit(ROOT, 'rev-parse', '--short', 'HEAD')}-${process.platform}`
  assertRoundName(id)
  const dir = join(ROOT, '.local/manual-test', id)
  if (['round.json', 'results.md'].some((f) => existsSync(join(dir, f)))) throw new Error(`the round ${id} exists, and no new one was made. Go on with it: read ${join(dir, 'state.md')} first. Or give a new one a name: npm run manual -- round ${id}-2`)
  mkdirSync(join(dir, 'pictures'), { recursive: true })
  writeMeta(dir, { id, commit, system: `${process.platform} ${process.arch}`, started: new Date().toISOString() })
  writeFileSync(join(dir, 'results.md'), `# Results ${id}\n\n- Commit: in round.json\n- System: ${process.platform} ${process.arch}\n- Build: development or installed, version\n- Window and screen size:\n\n| Case | Result | What I saw |\n|---|---|---|\n`)
  writeFileSync(join(dir, 'state.md'), '# State\n\n- Next case:\n- Project that is open:\n- Process number of the Erfana that I started:\n- Servers that run:\n- To undo (setting or permission, old value, command to put it back):\n')
  console.log(`ok       write each result at once in ${join(dir, 'results.md')}\nok       keep ${join(dir, 'state.md')} true at all times\nok       pictures go in ${join(dir, 'pictures')}`)
}

function cases(ids, o) {
  const all = readCases(DOCS)
  checkFilters(all, { ...o, ids })
  if (o.todo !== undefined && !statSync(o.todo, { throwIfNoEntry: false })?.isFile()) throw new Error(`--todo: there is no results file ${o.todo}`)
  const chosen = choose(all, {
    ids: o.smoke ? ['SMK', ...ids] : ids, p: o.p && Number(o.p), who: o.who, os: o.os, feature: o.feature,
    done: o.todo ? doneIn(readFileSync(o.todo, 'utf8')) : undefined
  })
  console.log(chosen.length ? print(chosen, (file) => readHead(DOCS, file)) : 'No case fits.')
}

async function main() {
  // Their words are free text, so they read their own options.
  const own = roundCommands(ROOT, DOCS)
  const [first, ...rest] = process.argv.slice(2)
  if (first && Object.hasOwn(own, first)) return own[first](rest)
  const { values: o, positionals: [command, ...names] } = parseArgs({
    allowPositionals: true,
    options: { smoke: { type: 'boolean' }, p: { type: 'string' }, who: { type: 'string' }, os: { type: 'string' }, feature: { type: 'string' }, todo: { type: 'string' } }
  })
  const base = baseDir()
  switch (command) {
    case 'setup': {
      const chosen = pick(await loadProjects(), names)
      putHomeFile()
      return report(setup(base, chosen), `ok       the test data is in ${base}`)
    }
    case 'reset':
      if (!names.length) throw new Error('name the project, or "all"')
      return report([...pick(await loadProjects(), names).values()].flatMap((p) => resetProject(base, p)), `CLEAN    ${names.join(', ')}`)
    case 'check':
      return check(base, pick(await loadProjects(), names), names.length > 0)
    case 'serve': {
      const [action, ...which] = names
      const list = !which.length || which.includes('all') ? Object.keys(SERVERS) : which
      const wrong = list.filter((n) => !(n in SERVERS))
      if (wrong.length || !['start', 'stop', 'status'].includes(action)) throw new Error(`serve start|stop|status, with: ${Object.keys(SERVERS).join(', ')}`)
      if (action === 'start') assertBase(base)
      for (const n of list) {
        if (action === 'start') console.log(await start(base, n))
        else if (action === 'stop') console.log(await stop(base, n))
        else {
          const who = await whoIs(n)
          console.log(`${who ? (who.name === n ? 'runs    ' : 'BUSY    ') : 'stopped '} ${n} – port ${SERVERS[n].port} – ${SERVERS[n].use}`)
        }
      }
      return
    }
    case 'cases':
      return cases(names, o)
    case 'lint': {
      const list = faults(readCases(DOCS))
      list.forEach((f) => console.log(f))
      if (list.length) process.exitCode = 1
      else console.log('ok       the case tables are correct')
      return
    }
    case 'round':
      return round(names[0])
    case 'backup':
      return backup(ERFANA).forEach((l) => console.log(l))
    case 'restore':
      return restore(ERFANA).forEach((l) => console.log(l))
    case 'clean': {
      assertBase(base)
      for (const line of await stopAll(base)) console.log(line)
      removeBase(base)
      if (existsSync(HOME_FILE.path) && readFileSync(HOME_FILE.path, 'utf8') === HOME_FILE.text) rmSync(HOME_FILE.path)
      return console.log(`ok       ${base} is deleted`)
    }
    default:
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('// ')).slice(2).map((l) => l.slice(3)).join('\n'))
      if (command) process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`STOP     ${e.message}`)
    process.exitCode = 1
  })
}
