// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The `pathDraft` job (#530 slice 13): the built-in browser's element, named
 * by its anchor steps, is found in a fresh parse of the file and drafted as
 * the HTML Preview drafts a token's element – or, where a script changed the
 * page, not found (`draft: null`).
 */
import { describe, expect, it } from 'vitest'
import type { AnchorStep } from '../../../../shared/comments/overlayCore/htmlAnchor'
import { createInProcessCommentFileJobs } from './htmlCommentJobs'
import { PATH_DRAFT_ID_MAX_CHARS } from './commentPathDraftCore'

const PAGE = `<!doctype html>
<html>
<head><title>t</title></head>
<body>
<main id="app">
  <p>First</p>
  <p class="x">Second words here</p>
  <button id="go">Go</button>
</main>
</body>
</html>
`

const step = (tag: string, nth = 1, id = ''): AnchorStep => ({ tag, nth, id, classes: [] })
const ROOT = [step('html'), step('body'), step('main', 1, 'app')]
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)

async function draftOf(steps: readonly AnchorStep[], text = PAGE, sel?: { exact: string; prefix: string; suffix: string }) {
  const jobs = createInProcessCommentFileJobs()
  const answer = await jobs.runJob(bytes(text), { kind: 'pathDraft', steps, pick: sel === undefined ? {} : { sel } })
  if (answer.kind !== 'pathDraft') throw new Error(`job failed: ${answer.kind}`)
  return answer.draft
}

describe('runPathDraftJob', () => {
  it('drafts the element the steps name, at its start tag, with its line', async () => {
    const draft = await draftOf([...ROOT, step('p', 2)])
    expect(draft).toMatchObject({ kind: 'draft', ok: true })
    if (draft === null || !draft.ok) throw new Error('no draft')
    expect(PAGE.slice(draft.offset)).toMatch(/^<p class="x">/)
    expect(draft.target).toMatchObject({ tag: 'p', classes: ['x'], line: 7 })
    expect(draft.anchor.path).toBe('html > body > main:nth-of-type(1) > p:nth-of-type(2)')
  })

  it('keeps the selected words when they are in the element once', async () => {
    const draft = await draftOf([...ROOT, step('p', 2)], PAGE, { exact: 'words', prefix: '', suffix: '' })
    if (draft === null || !draft.ok) throw new Error('no draft')
    expect(draft.words?.text).toBe('Second words here')
  })

  it('finds nothing where the page is not the file: a place, a tag or an id the file does not hold', async () => {
    expect(await draftOf([...ROOT, step('p', 3)])).toBeNull()
    expect(await draftOf([...ROOT, step('div', 1)])).toBeNull()
    expect(await draftOf([...ROOT, step('button', 1, 'renamed')])).toBeNull()
    expect(await draftOf([step('html'), step('body'), step('main', 1, ''), step('p', 1)])).toBeNull()
    expect(await draftOf([])).toBeNull()
  })

  it('finds nothing for an element that cannot take a block (the head, an implied body)', async () => {
    expect(await draftOf([step('html'), step('head'), step('title')])).toBeNull()
    expect(await draftOf([step('html'), step('body')], '<p>no body tag</p>')).toBeNull()
  })

  it('compares an id as the browser read cuts it', async () => {
    const long = 'i'.repeat(PATH_DRAFT_ID_MAX_CHARS + 30)
    const draft = await draftOf([step('html'), step('body'), step('p', 1, long.slice(0, PATH_DRAFT_ID_MAX_CHARS))], `<body><p id="${long}">x</p></body>`)
    expect(draft).toMatchObject({ ok: true })
  })
})
