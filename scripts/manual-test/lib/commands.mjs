// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// The commands of `npm run manual` that belong to one round: the app under test, the mouse, results and the report.

import { mkdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { askGit } from './build.mjs'
import { buildMark, programMark, runs, screenNotes, start, started, stop } from './app.mjs'
import { checkFilters, choose, readCases } from './cases.mjs'
import { casesOf, printCategories } from './categories.mjs'
import { openDriver } from './driver.mjs'
import { PAUSED, makeHands, parseChain } from './hands.mjs'
import {
  add, chainLog, checkFinding, checkResult, checkRulings, currentRound, goOn, isPaused, nextFinding, nextLook, oneAtATime, pause,
  readJournal, readMeta, summary, takeMouse, waiting, writeMeta, writeResults
} from './record.mjs'
import { WHOLE_DISPLAY, makeReport, saveReport, writeFiles } from './report.mjs'

const text = { type: 'string' }
const yes = { type: 'boolean' }
const many = { type: 'string', multiple: true }

/** `-` reads the standard input, so a text needs no quotes of a shell. */
const readInput = (file) => JSON.parse(readFileSync(!file || file === '-' ? 0 : file, 'utf8'))
const one = (words, what) => {
  if (!words[0]) throw new Error(`name ${what}`)
  return words[0]
}

export function roundCommands(root, docs) {
  const rounds = join(root, '.local/manual-test')
  const here = (dir = currentRound(rounds)) => {
    const journal = readJournal(dir)
    return { dir, journal, state: summary(journal), meta: readMeta(dir) }
  }
  /** `work` gets the round that is locked, so it cannot write in another one. */
  const alone = (work, dir = currentRound(rounds)) => oneAtATime(dir, () => work(dir))
  const openCases = ({ meta, state }) => (meta.cases ?? []).filter((id) => !state.results.has(id))

  /** A second plan adds to the first. */
  function savePlan(dir, newWish, groups, ids) {
    const meta = readMeta(dir)
    const wish = [meta.wish, newWish].filter((w, i, l) => w && l.indexOf(w) === i).join('; ')
    const categories = { ...meta.categories }
    for (const [name, list] of Object.entries(groups)) categories[name] = [...new Set([...(categories[name] ?? []), ...list])]
    writeMeta(dir, { ...meta, wish, categories, cases: [...new Set([...(meta.cases ?? []), ...ids])] })
    return dir
  }

  return {
    /** The agreed plan: the words of the person, and the cases, chosen as `cases` does it. */
    plan(words) {
      const { values: o, positionals: ids } = parseArgs({ args: words, allowPositionals: true, options: { wish: text, smoke: yes, p: text, who: text, os: text, feature: text, category: many, save: yes } })
      const all = readCases(docs)
      checkFilters(all, { ...o, ids })
      const groups = Object.fromEntries((o.category ?? []).map((name) => [name, casesOf(name, all, { os: o.os, p: o.p && Number(o.p) })]))
      // IDs and filters narrow a category, as they narrow each other.
      const named = new Set(choose(all, { ids: o.smoke ? ['SMK', ...ids] : ids, p: o.p && Number(o.p), who: o.who, os: o.os, feature: o.feature }).filter((c) => !c.onlyForState).map((c) => c.id))
      for (const [name, list] of Object.entries(groups)) {
        groups[name] = list.filter((id) => id.startsWith('X-') || named.has(id))
        if (!groups[name].length) console.log(`NOTE     nothing of the category ${name} fits`)
      }
      const extra = new Set(Object.values(groups).flat())
      const sessions = [...extra].filter((id) => id.startsWith('X-'))
      const chosen = all.filter((c) => (o.category ? extra : named).has(c.id))
      if (!chosen.length && !sessions.length) throw new Error('no case fits')
      const scenarios = Map.groupBy(chosen, (c) => c.scenario.id)
      console.log(`${chosen.length} case(s) in ${scenarios.size} scenario(s), ${chosen.filter((c) => c.who === 'Person').length} of them need a person: ${[...scenarios].map(([id, l]) => `${id} (${l.length})`).join(', ')}`)
      if (sessions.length) console.log(`${sessions.length} session(s) without written steps: ${sessions.join(', ')}`)
      if (!o.save) return console.log('NOTE     nothing was saved. Add --save after the yes of the person; a second --save adds to the plan')
      if (!o.wish) throw new Error('--wish: the words of the person')
      const dir = alone((d) => savePlan(d, o.wish, groups, [...chosen.map((c) => c.id), ...sessions]))
      console.log(`ok       the plan is in ${join(dir, 'round.json')}`)
    },

    /** What a person can choose for a round, with the number of cases on this system. */
    categories(words) {
      const { values: o } = parseArgs({ args: words, options: { os: text } })
      const all = readCases(docs)
      checkFilters(all, o)
      console.log(printCategories(all, o))
    },

    /** Something that no written case shows. It is no fault of Erfana, but a hole in the test book. */
    gap(words) {
      const { values: o, positionals: [part, ...rest] } = parseArgs({ args: words, allowPositionals: true, options: { source: text } })
      if (!readCases(docs).some((c) => c.id.startsWith(`${part}-`))) throw new Error(`begin with the part, such as TREE or TERM. "${part ?? ''}" is none`)
      if (!rest.length || !o.source) throw new Error('gap TREE "what no case shows" --source "<the page, the menu or the issue that says it>"')
      add(here().dir, { kind: 'gap', part, text: rest.join(' '), source: o.source })
      console.log('ok       the gap is in the report')
    },

    status(words) {
      const r = here()
      const { results, findings } = r.state
      const pid = runs(r.dir)
      const open = openCases(r)
      const count = Map.groupBy(results.values(), (e) => e.result)
      console.log([
        `Round:       ${r.dir}`, `Asked for:   ${r.meta.wish ?? 'no plan yet'}`, `Erfana:      ${pid ? `runs, process ${pid}, build ${started(r.dir).build}` : 'does not run'}`,
        `Mouse:       ${isPaused(rounds) ? 'PAUSED by a person' : 'free for the test'}`,
        `Results:     ${[...count].map(([k, l]) => `${k} ${l.length}`).join(', ') || 'none'}`, `Findings:    ${findings.size}`,
        ...r.journal.flatMap((e, i) => e.kind === 'broken' ? [`NOTE         line ${i + 1} of journal.jsonl was cut, so one entry is lost. Look if it was saved again`] : []),
        `Second look: ${waiting(r.state).length} wait`, `Open cases:  ${open.length}${open.length ? ` – next: ${open.slice(0, Number(words[0] ?? 10)).join(', ')}` : ''}`
      ].join('\n'))
    },

    async app(words) {
      const { values: o, positionals: [action] } = parseArgs({ args: words, allowPositionals: true, options: { installed: text, crash: yes, force: yes } })
      const { dir, meta, state } = here()
      if (action === 'start') {
        const mark = o.installed ? programMark(o.installed) : buildMark(root)
        const used = state.results.size + state.findings.size > 0
        if (meta.mark && meta.mark !== mark && used) throw new Error('this is another build than the one of the results in this round. Start a new round: npm run manual -- round <name>')
        // The round can be older than the build. With results the build is the same one, so its commit stays.
        const code = used && meta.mark ? { commit: meta.commit, changed: meta.changed } : { commit: askGit(root, 'rev-parse', 'HEAD'), changed: !o.installed && askGit(root, 'status', '--porcelain', '--', 'src', 'package.json') !== '' }
        const { pid, home } = start(root, dir, o)
        // Read again: a plan can be saved while Erfana starts.
        alone(() => writeMeta(dir, { ...readMeta(dir), ...code, mark, installed: Boolean(o.installed), build: o.installed ? `installed, ${basename(o.installed)}` : 'out/, not installed' }), dir)
        add(dir, { kind: 'app', text: `started, process ${pid}` })
        console.log([`ok       Erfana runs, process ${pid}. Its "~" is ${home}`, ...screenNotes()].join('\n'))
      } else if (action === 'stop') console.log(await stop(dir, o))
      else if (action === 'status') console.log(runs(dir) ? `runs     process ${runs(dir)}` : 'stopped')
      else throw new Error('app start [--installed <program>] [--crash] | stop [--force] | status')
    },

    /** `do click "Settings" look settings`, or `do --file chain.json` with the same words as a list. */
    async do(words) {
      const actions = parseChain(words[0] === '--file' ? readInput(one(words.slice(1), 'the file')) : words)
      if (isPaused(rounds)) throw new Error(PAUSED)
      const { dir, journal } = here()
      const pid = runs(dir)
      if (!pid) throw new Error('the Erfana of this round does not run. Start it: npm run manual -- app start')
      const release = takeMouse(rounds)
      let driver
      try {
        driver = await openDriver(root)
        const { picture, log } = chainLog(dir, journal)
        const remote = /^rdp/i.test(process.env.SESSIONNAME ?? '')
        const others = await makeHands(driver, { pid, remote, picture, paused: () => isPaused(rounds), log: (e) => console.log(log(e)) })(actions)
        if (others.length) console.log(`NOTE     another window of Erfana is open: ${others.map((t) => `"${t}"`).join(', ')}. To work in it, begin with: window "<part of its title>"`)
      } finally {
        await driver?.close()
        release()
      }
    },

    result(words) {
      const { values: o, positionals: [id, result, ...rest] } = parseArgs({ args: words, allowPositionals: true, options: { picture: many, disk: text, finding: text, person: yes } })
      const entry = { kind: 'result', case: id, result, saw: rest.join(' '), pictures: o.picture ?? [], ...(o.disk && { disk: o.disk }), ...(o.finding && { finding: o.finding }), ...(o.person && { person: true }) }
      alone((dir) => {
        const { state } = here(dir)
        checkResult(entry, readCases(docs), state)
        add(dir, entry)
        writeResults(dir, summary(readJournal(dir)).results)
      })
      console.log(`ok       ${id} ${result}`)
    },

    finding(words) {
      const f = readInput(words[0])
      const { state, id } = alone((dir) => {
        const { state } = here(dir)
        const id = words[1] ?? nextFinding(state.findings)
        if (words[1] && !state.findings.has(id)) throw new Error(`there is no finding ${id}`)
        checkFinding(f, readCases(docs), state)
        add(dir, { ...f, kind: 'finding', id })
        return { state, id }
      })
      const passed = f.about === 'look' ? [] : f.cases.filter((c) => state.results.get(c)?.result === 'PASS')
      console.log(`ok       ${id} ${f.title}`)
      if (passed.length) console.log(`LOOK     ${passed.join(', ')} still say PASS. Save them again as FAIL with --finding ${id}`)
      if (f.pictures.some((p) => WHOLE_DISPLAY.has(state.pictures.get(p)?.from))) console.log('NOTE     a picture of the whole display stays out of the public report. Add one from look, and say in words what the other one shows')
    },

    'second-look'(words) {
      if (words[0] === 'next') {
        const { dir, state } = here()
        const list = nextLook(state, readCases(docs), join(dir, 'pictures'), Number(words[1] ?? 0))
        return console.log(list.length ? JSON.stringify(list, null, 2) : 'ok       nothing waits for a second look')
      }
      if (words[0] !== 'save') throw new Error('second-look next [how many to skip] | save <file>')
      const list = readInput(words[1])
      const fresh = alone((dir) => {
        const { state } = here(dir)
        const good = checkRulings(list, state)
        for (const { item, ruling, why, also } of good) add(dir, { kind: 'ruling', item, ruling, why, also: also || '' })
        return good
      })
      for (const { item } of list.filter((r) => !fresh.includes(r))) console.log(`LOOK     ${item} was saved again after the agent got it. This answer does not count: give the agent the new one`)
      for (const { item, ruling, why, also } of fresh) {
        if (also) console.log(`LOOK     ${item}: ${also}`)
        if (ruling === 'not confirmed') console.log(`DOUBT    ${item}: ${why}`)
      }
      console.log(`ok       ${fresh.length} saved, ${waiting(here().state).length} wait`)
    },

    note: (words) => void add(here().dir, { kind: 'note', text: one([words.join(' ')], 'what you want to keep') }),
    incident: (words) => void add(here().dir, { kind: 'incident', text: one([words.join(' ')], 'what happened') }),

    pause() {
      mkdirSync(rounds, { recursive: true })
      pause(rounds)
      console.log('ok       the test stops before its next action. Take the mouse. To go on: npm run manual -- go-on')
    },
    'go-on'() {
      goOn(rounds)
      console.log('ok       the test may use the mouse again')
    },

    report() {
      const r = here()
      const to = join(r.dir, 'report')
      const made = makeReport(r.meta, r.state, r.journal, { cases: readCases(docs), open: openCases(r) })
      writeFiles(to, made)
      console.log(`ok       ${join(to, 'README.md')} is the dashboard; ${made.files.size - 1} chapter(s) stand beside it`)
    },
    'save-report'(words) {
      const r = here()
      const made = makeReport(r.meta, r.state, r.journal, { cases: readCases(docs), open: openCases(r), isPublic: true, about: words.join(' ') })
      const to = saveReport(r.dir, resolve(root, 'docs/testing/reports'), r.meta, made)
      console.log(`ok       ${to}\nLOOK     open each picture in it: no tool finds a private thing in a picture`)
    }
  }
}
