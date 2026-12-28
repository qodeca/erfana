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
//   backup | restore         keep the settings and saved keys of ~/.erfana
//   clean                    stop the servers and delete .local/erfana-manual

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { baseDir, assertBase } from './lib/paths.mjs'
import { checkProject, gitEnv, plan, programPath, removeBase, resetProject, setup } from './lib/build.mjs'
import { SERVERS } from './lib/servers.mjs'
import { start, stop, stopAll, whoIs } from './lib/serve.mjs'
import { backup, backupDir, restore, savedKeys } from './lib/backup.mjs'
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
  console.log(`${savedKeys(ERFANA).length ? 'KEY      this account has a saved API key: do not run SET-S5 and TR-S1 to TR-S3 here' : 'ok       no saved API key on this account'}`)
  console.log(`${existsSync(backupDir(ERFANA)) ? 'ok       the settings have a backup' : 'NOTE     the settings have no backup: run "npm run manual -- backup" with Erfana closed'}`)
  report(problems, 'READY')
}

/** The name of a round is one folder: `.` and `..` would write next to the other rounds or above them. */
export function assertRoundName(id) {
  if (!/^[\w.-]+$/.test(id) || /^\.+$/.test(id)) throw new Error('use letters, digits, points and dashes in the name, and not points only')
}

function round(name) {
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', env: gitEnv(dirname(ROOT)) })
    if (r.error) throw new Error('needs git')
    return r.stdout.trim()
  }
  const commit = git('rev-parse', 'HEAD')
  const id = name ?? `${new Date().toISOString().slice(0, 10)}-${git('rev-parse', '--short', 'HEAD')}-${process.platform}`
  assertRoundName(id)
  const dir = join(ROOT, '.local/manual-test', id)
  if (existsSync(join(dir, 'results.md'))) return console.log(`This round exists. Continue it: read ${join(dir, 'state.md')} first.`)
  mkdirSync(join(dir, 'pictures'), { recursive: true })
  writeFileSync(join(dir, 'results.md'), `# Results ${id}\n\n- Commit: ${commit}\n- System: ${process.platform} ${process.arch}\n- Build: development or installed, version\n- Window and screen size:\n\n| Case | Result | What I saw |\n|---|---|---|\n`)
  writeFileSync(join(dir, 'state.md'), '# State\n\n- Next case:\n- Project that is open:\n- Process number of the Erfana that I started:\n- Servers that run:\n- To undo (setting or permission, old value, command to put it back):\n')
  console.log(`ok       write each result at once in ${join(dir, 'results.md')}\nok       keep ${join(dir, 'state.md')} true at all times\nok       pictures go in ${join(dir, 'pictures')}`)
}

function cases(ids, o) {
  const all = readCases(DOCS)
  checkFilters(all, { ...o, ids })
  if (o.todo !== undefined && !statSync(o.todo, { throwIfNoEntry: false })?.isFile()) throw new Error(`--todo: there is no results file ${o.todo}`)
  const chosen = choose(all, {
    ids: o.smoke ? ['SMK'] : ids, p: o.p && Number(o.p), who: o.who, os: o.os, feature: o.feature,
    done: o.todo ? doneIn(readFileSync(o.todo, 'utf8')) : undefined
  })
  console.log(chosen.length ? print(chosen, (file) => readHead(DOCS, file)) : 'No case fits.')
}

async function main() {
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
