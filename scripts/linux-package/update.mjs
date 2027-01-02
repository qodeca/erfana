// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.
/**
 * Checks that a package update keeps what the user had. Run it two times with the same `--home`, and install the
 * newer package in between (`verify-packages.sh` does):
 *
 *   node scripts/linux-package/update.mjs --phase before --app /opt/Erfana/erfana --home <folder> --out <folder>
 *   node scripts/linux-package/update.mjs --phase after  --app /opt/Erfana/erfana --home <folder> --out <folder>
 *
 * `before`, in the old version: change two settings away from their defaults, and open a project.
 * `after`, in the new version: both settings are as the user left them, the project is still in the list of recent
 * projects, its files are the same byte for byte, and it opens.
 *
 * Exit code: 0 when everything was kept, else 1.
 */
/* global window */ // used only inside page.evaluate()
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { PackagedApp, STEP_MS } from './packaged-app.mjs'

const FILES = { 'readme.md': '# My project\n\nWritten before the update.\n', 'notes/plan.md': '# Plan\n\n- keep this\n' }
/** Not the defaults (`info` and `false`), so a reset shows. */
const SETTINGS = { logging: { level: 'warn' }, editor: { preserveLineBreaks: true } }

const { values: options } = parseArgs({
  options: { phase: { type: 'string' }, app: { type: 'string' }, home: { type: 'string' }, out: { type: 'string' } }
})
if (!['before', 'after'].includes(options.phase) || !options.app || !options.home || !options.out) {
  console.error('Usage: update.mjs --phase before|after --app <binary> --home <folder> --out <folder>')
  process.exit(2)
}

const home = resolve(options.home)
const project = join(home, 'my-project')
const record = join(home, 'before-update.json')
const out = resolve(options.out)
mkdirSync(out, { recursive: true })
mkdirSync(home, { recursive: true })
// The app chooses its own data folder: a version that moves it would lose the recent projects, and must fail here.
const app = new PackagedApp({ binary: options.app, home, log: join(out, `update-${options.phase}.log`) })

const sums = () => Object.fromEntries(Object.keys(FILES).map((name) => [name, createHash('sha256').update(readFileSync(join(project, name))).digest('hex')]))
const readSettings = async (page) => {
  const answer = await page.evaluate(() => window.api.globalSettings.get())
  if (!answer.success) throw new Error(`the settings cannot be read: ${answer.error}`)
  return answer.settings
}
const version = async (page) => /v(\d+\.\d+\.\d+\S*)/.exec(await page.title())?.[1] ?? null

async function openProject(page) {
  await page.evaluate((projectPath) => window.api.file.openProjectByPath({ projectPath }), project)
  await page.getByText('readme.md').first().waitFor({ state: 'visible', timeout: STEP_MS })
}

function expectSettings(settings, when) {
  for (const [group, values] of Object.entries(SETTINGS)) {
    for (const [key, value] of Object.entries(values)) {
      if (settings[group]?.[key] !== value) throw new Error(`${when}, ${group}.${key} is ${settings[group]?.[key]}, not ${value}`)
    }
  }
}

async function before(page) {
  mkdirSync(join(project, 'notes'), { recursive: true })
  for (const [name, text] of Object.entries(FILES)) writeFileSync(join(project, name), text)
  for (const [key, value] of Object.entries(SETTINGS)) {
    const answer = await page.evaluate(([name, next]) => window.api.globalSettings.set(name, next), [key, value])
    if (!answer.success) throw new Error(`the setting ${key} was not saved: ${answer.error}`)
  }
  expectSettings(await readSettings(page), 'before the update')
  const from = await version(page)
  await openProject(page)
  writeFileSync(record, JSON.stringify({ version: from, sums: sums() }))
  return `${from}: two settings changed, a project opened`
}

async function after(page) {
  const old = JSON.parse(readFileSync(record, 'utf8'))
  const now = await version(page)
  if (now === null || now === old.version) throw new Error(`the app still says version ${now}`)
  expectSettings(await readSettings(page), 'after the update')
  const recent = JSON.stringify(await page.evaluate(() => window.api.settings.getRecentProjects()))
  if (!recent.includes(JSON.stringify(project))) throw new Error(`the project is not in the recent projects: ${recent}`)
  await openProject(page)
  if (JSON.stringify(sums()) !== JSON.stringify(old.sums)) throw new Error('a file of the project changed')
  return `${old.version} -> ${now}: settings, recent project and files kept, the project opens`
}

let status = 0
try {
  const page = await app.start()
  console.log(`PASS update, ${options.phase} – ${await (options.phase === 'before' ? before : after)(page)}`)
} catch (error) {
  console.log(`FAIL update, ${options.phase} – ${error.message}`)
  status = 1
} finally {
  await app.stop()
}
process.exit(status)
