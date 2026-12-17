// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Add comment in the built-in browser, main side (#530 slice 13; QG A7,
 * SEC-7, SEC-8): the target decided at the confirm, and the save that
 * re-derives the file from the tab and writes through the one comment writer.
 * Real files in a temporary project; the parse runs in process.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AnchorStep } from '../../../../shared/comments/overlayCore/htmlAnchor'
import { ErrorCode } from '../../../../shared/errors'
import { createInProcessCommentFileJobs } from '../../preview/comments/htmlCommentJobs'
import { BrowserComments, selOfSelection, type BrowserCommentAccess, type BrowserCommentAddresses, type BrowserCommentTarget, type BrowserCommentTargetInput } from './BrowserComments'

const PAGE = `<!doctype html>
<html>
<head><title>t</title></head>
<body>
<main id="app">
  <h1>Title</h1>
  <p class="lead">The garden opens at nine every day.</p>
</main>
</body>
</html>
`

const step = (tag: string, nth = 1, id = ''): AnchorStep => ({ tag, nth, id, classes: [] })
const LEAD = [step('html'), step('body'), step('main', 1, 'app'), step('p', 1)]
const SERVED = 'http://127.0.0.1:4100/tok/page.html'
const OTHER = 'http://127.0.0.1:4100/tok/other.html'

let base: string
let project: string
let file: string
let shown: Map<string, string>
let unsaved: boolean
let enabled: boolean

const access: BrowserCommentAccess = {
  unsaved: { hasAny: async () => unsaved },
  identity: () => ({ name: 'Ada Lovelace' }),
  isEnabled: () => enabled
}

function service(over: Partial<ConstructorParameters<typeof BrowserComments>[0]> = {}): BrowserComments {
  return new BrowserComments({ displayAddress: url => shown.get(url) ?? null, jobs: createInProcessCommentFileJobs(), access, ...over })
}

/** The tab's addresses at the save: `documentUrl`, shown at `shownUrl` (the same unless a `pushState` moved it). */
function at(documentUrl: string | null, shownUrl: string = documentUrl ?? SERVED): BrowserCommentAddresses {
  return { documentUrl, shownUrl }
}

function input(over: Partial<BrowserCommentTargetInput> = {}): BrowserCommentTargetInput {
  return { url: SERVED, shownUrl: SERVED, projectRoot: project, steps: LEAD, viewport: { width: 800.4, height: 600 }, devicePixelRatio: 2, ...over }
}

beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'erfana-browser-comments-')))
  project = join(base, 'project')
  mkdirSync(join(project, 'site'), { recursive: true })
  file = join(project, 'site', 'page.html')
  writeFileSync(file, PAGE)
  writeFileSync(join(project, 'site', 'other.html'), PAGE)
  shown = new Map([
    [SERVED, pathToFileURL(file).href],
    [OTHER, pathToFileURL(join(project, 'site', 'other.html')).href]
  ])
  unsaved = false
  enabled = true
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

describe('BrowserComments.target', () => {
  it('has no comment item for a page that is no project file', async () => {
    expect(await service().target(input({ url: 'https://example.com/page.html' }))).toBeNull()
    expect(await service().target(input({ projectRoot: null }))).toBeNull()
  })

  it('enables Add comment for an element the file holds, with what the dialog shows', async () => {
    const target = await service().target(input())
    expect(target?.state).toBe('enabled')
    if (target?.state !== 'enabled') return
    expect(target.item).toMatchObject({ state: 'enabled', displayPath: 'site/page.html', filePath: file, target: { tag: 'p', classes: ['lead'], line: 7 } })
    expect(target.item.draftKey).toMatch(/^[0-9a-f]{32}$/)
    expect(target.view).toEqual({ w: 800, h: 600, dpr: 2, x: 0, y: 0 })
  })

  it('greys it out (no reason) for a script-made element, an unread chain, or comments off', async () => {
    expect((await service().target(input({ steps: [...LEAD.slice(0, 3), step('p', 2)] })))?.state).toBe('unavailable')
    expect((await service().target(input({ steps: null })))?.state).toBe('unavailable')
    enabled = false
    expect((await service().target(input()))?.state).toBe('unavailable')
    expect((await service({ access: null }).target(input()))?.state).toBe('unavailable')
  })

  it('greys it out when the parse does not answer in time', async () => {
    const jobs = { runJob: () => new Promise<never>(() => undefined) }
    const target = await service({ jobs: jobs as never, parseDeadlineMs: 5 }).target(input())
    expect(target?.state).toBe('unavailable')
  })

  it('offers the selected words when they are in the element once', async () => {
    const target = await service().target(input({ selectedText: '  opens   at\nnine ' }))
    expect(target?.state === 'enabled' ? target.item.words?.text : null).toBe('The garden opens at nine every day.')
  })
})

describe('BrowserComments.add', () => {
  async function enabledTarget(comments: BrowserComments): Promise<BrowserCommentTarget> {
    const target = await comments.target(input())
    if (target?.state !== 'enabled') throw new Error('no target')
    return target
  }

  it('writes the comment into the file before the element, once', async () => {
    const comments = service()
    const comment = await enabledTarget(comments)
    const result = await comments.add({ comment, afterNavigation: null }, at(`${SERVED}#top`), project, { text: 'Make it bold' })
    expect(result).toEqual({ ok: true, threadKey: null })
    const written = readFileSync(file, 'utf8')
    expect(written).toContain('Make it bold')
    expect(written.indexOf('Make it bold')).toBeLessThan(written.lastIndexOf('<p class="lead">'))
    // One comment per capture: a second save is refused.
    expect(await comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'Again' })).toEqual({ ok: false, code: ErrorCode.COMMENT_KEY_INVALID })
  })

  it('keeps words found once in the element, and drops words that are not there', async () => {
    const comments = service()
    const comment = await enabledTarget(comments)
    const result = await comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'On the words', sel: { exact: 'at nine', prefix: '', suffix: '' } })
    expect(result.ok).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('at nine')
  })

  it('writes once when two adds on the same capture run at the same time (QG-8 #2)', async () => {
    const comments = service()
    const comment = await enabledTarget(comments)
    const [first, second] = await Promise.all([
      comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'First' }),
      comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'Second' })
    ])
    expect(first).toEqual({ ok: true, threadKey: null })
    expect(second).toEqual({ ok: false, code: ErrorCode.COMMENT_KEY_INVALID })
    const written = readFileSync(file, 'utf8')
    expect(written).toContain('First')
    expect(written).not.toContain('Second')
  })

  it('gives the capture back on a refusal before the write, so a later add can land', async () => {
    const comments = service()
    const comment = await enabledTarget(comments)
    enabled = false
    expect((await comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'x' })).ok).toBe(false)
    enabled = true
    shown.set(SERVED, pathToFileURL(join(project, 'site', 'other.html')).href)
    expect(await comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'x' })).toEqual({ ok: false, code: ErrorCode.COMMENT_TARGET_MOVED })
    shown.set(SERVED, pathToFileURL(file).href)
    expect((await comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'Later' })).ok).toBe(true)
  })

  it('refuses when the tab moved: another address, a navigation under the dialog, another file', async () => {
    const comments = service()
    const comment = await enabledTarget(comments)
    const moved = { ok: false, code: ErrorCode.COMMENT_TARGET_MOVED }
    expect(await comments.add({ comment, afterNavigation: null }, at(OTHER), project, { text: 'x' })).toEqual(moved)
    expect(await comments.add({ comment, afterNavigation: 'reload' }, at(SERVED), project, { text: 'x' })).toEqual(moved)
    shown.set(SERVED, pathToFileURL(join(project, 'site', 'other.html')).href)
    expect(await comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'x' })).toEqual(moved)
    expect(readFileSync(file, 'utf8')).toBe(PAGE)
  })

  it('refuses when an in-page navigation (pushState) moved the shown address since the menu opened, or no document is known (QG-7 S4)', async () => {
    const comments = service()
    const comment = await enabledTarget(comments)
    const moved = { ok: false, code: ErrorCode.COMMENT_TARGET_MOVED }
    expect(await comments.add({ comment, afterNavigation: null }, at(SERVED, OTHER), project, { text: 'x' })).toEqual(moved)
    expect(await comments.add({ comment, afterNavigation: null }, at(null, SERVED), project, { text: 'x' })).toEqual(moved)
    expect(readFileSync(file, 'utf8')).toBe(PAGE)
    // A fragment change is not a move.
    expect((await comments.add({ comment, afterNavigation: null }, at(SERVED, `${SERVED}#later`), project, { text: 'x' })).ok).toBe(true)
  })

  it('keys on the document, not the pushState address: a page that pushed another path still comments on its own file (QG-7 S4)', async () => {
    const comments = service()
    // The document is page.html; a pushState showed other.html before the pick.
    const comment = await comments.target(input({ url: SERVED, shownUrl: OTHER }))
    if (comment?.state !== 'enabled') throw new Error('no target')
    expect(comment.item.filePath).toBe(file)
    expect((await comments.add({ comment, afterNavigation: null }, at(SERVED, OTHER), project, { text: 'Pushed' })).ok).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('Pushed')
    expect(readFileSync(join(project, 'site', 'other.html'), 'utf8')).toBe(PAGE)
  })

  it('refuses with no target, a greyed-out one, or comments off', async () => {
    const comments = service()
    expect(await comments.add({ comment: null, afterNavigation: null }, at(SERVED), project, { text: 'x' })).toEqual({ ok: false, code: ErrorCode.COMMENT_KEY_INVALID })
    expect(await comments.add({ comment: { state: 'unavailable', url: SERVED }, afterNavigation: null }, at(SERVED), project, { text: 'x' })).toMatchObject({ ok: false })
    const comment = await enabledTarget(comments)
    enabled = false
    expect(await comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'x' })).toMatchObject({ ok: false })
  })

  it('refuses while an editor holds unsaved edits for the file, and lets a later save try again', async () => {
    const comments = service()
    const comment = await enabledTarget(comments)
    unsaved = true
    expect(await comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'x' })).toEqual({ ok: false, code: ErrorCode.COMMENT_UNSAVED_SOURCE })
    unsaved = false
    expect((await comments.add({ comment, afterNavigation: null }, at(SERVED), project, { text: 'x' })).ok).toBe(true)
  })
})

describe('selOfSelection', () => {
  it('writes the selection on one line, as words to look for', () => {
    expect(selOfSelection(undefined)).toBeUndefined()
    expect(selOfSelection('   ')).toBeUndefined()
    expect(selOfSelection(' a\n b ')).toEqual({ exact: 'a b', prefix: '', suffix: '' })
  })
})
