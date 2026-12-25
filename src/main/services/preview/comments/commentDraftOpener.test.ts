// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Opening drafts and pins (docs/designs/comments/html-preview-comments.md §7.3, §7.7;
 * M-033, M-056; review findings M1, M4, L3).
 */
import { rm, writeFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommentDraftOpened, CommentPick } from '../../../../shared/ipc/preview-comment-schema'
import { CommentDraftOpenedSchema } from '../../../../shared/ipc/preview-comment-schema'
import type { InstrumentedDocument } from './commentParseCore'
import { commentedPage, damagedBlock, insertBefore } from './__test-helpers__/commentedPages'
import { makeProject, type TempProject } from './__test-helpers__/commentWriterHarness'
import { FakeFrame, frameFile, serveLoad, stubFrameFiles, tokenOfTag } from './__test-helpers__/commentServiceHarness'
import { createCommentDraftOpener, markThreadsOf, pinPickOf, placeOf, type DraftOpenerDeps } from './commentDraftOpener'
import { markKeyOf } from '../../../../shared/comments/overlayCore/selectionRules'
import type { CommentDraft } from './commentDraftBuilder'
import { createInProcessCommentFileJobs } from './htmlCommentJobs'
import { CommentFrames } from './commentFrames'
import { CommentKeyStore } from '../../comments/commentKeyStore'
import type { PinGroup } from './commentPins'
import { ElementTokenTable } from './ElementTokenTable'

const VIEW = { w: 800, h: 600, dpr: 1, x: 0, y: 0 }
const BINDING = { windowId: 1, panelId: 'panel', session: 1 }

let project: TempProject

beforeEach(async () => {
  project = await makeProject()
})

afterEach(async () => {
  await project.dispose()
})

async function setup(html: string) {
  const path = await project.write('index.html', html)
  const tokens = new ElementTokenTable()
  const files = stubFrameFiles()
  const top = new FakeFrame(1)
  const frames = new CommentFrames({ tokens, files, mainFrame: () => top })
  const load = serveLoad(tokens, html, path)
  frames.navigated(1, 'u', true)
  files.set(1, frameFile(path))
  const record = await frames.hello(top)
  const keys = new CommentKeyStore<CommentDraft>()
  const emitted: CommentDraftOpened[] = []
  const deps: DraftOpenerDeps = {
    panelId: 'panel',
    binding: BINDING,
    realRoot: project.root,
    keys,
    tokens,
    mainFrame: () => top,
    still: {
      panelId: 'panel',
      contents: { capturePage: vi.fn(), executeJavaScriptInIsolatedWorld: vi.fn(async () => ({ x: 0, y: 0 })) },
      stillFrameCache: { captureFresh: vi.fn(async () => true) },
      lastRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
      lastCssSize: () => null,
      isDrawn: () => true
    },
    geometry: { viewRect: () => ({ x: 0, y: 0, width: 800, height: 600 }), contentBounds: () => ({ x: 0, y: 0 }), hostZoom: () => 1, pageZoom: () => 1, cursor: () => ({ x: 7, y: 8 }) },
    accent: [0xa0, 0xa8, 0xff],
    currentPage: () => path,
    emit: payload => emitted.push(payload),
    jobs: createInProcessCommentFileJobs(),
    isCurrent: record => frames.get(record.ftn) === record
  }
  const opener = createCommentDraftOpener(deps)
  return { path, tokens, top, record, load, keys, emitted, opener, deps }
}

const pick = (overrides: Partial<CommentPick> = {}): CommentPick => ({ kind: 'menu', via: 'pointer', view: VIEW, ...overrides }) as CommentPick

/** Every token of `tag` in the served document, in source order. */
function tokensOfTag(doc: InstrumentedDocument, tag: string): string[] {
  const code = doc.tagNames.indexOf(tag)
  const out: string[] = []
  doc.tagCodes.forEach((value, index) => {
    if (value === code) out.push(doc.tokens.slice(index * 12, (index + 1) * 12))
  })
  return out
}

const DRAFT_KEY = /^[0-9a-f]{32}$/

describe('commentDraftOpener', () => {
  it.each([
    ['no view rectangle', null],
    ['an empty one', { x: 0, y: 0, width: 0, height: 0 }]
  ])('C a keyboard pick with %s opens nothing and mints nothing', async (_name, rect) => {
    const s = await setup(commentedPage().text)
    const opener = createCommentDraftOpener({ ...s.deps, geometry: { ...s.deps.geometry, viewRect: () => rect } })
    const token = tokenOfTag(s.load.doc, 'p')
    const entry = s.tokens.lookup(s.record.loadId!, token)!
    await opener.element(s.top, s.record, entry, pick({ via: 'keyboard', token, tag: 'p', point: { x: 1, y: 2 } }))
    expect(s.emitted).toHaveLength(0)
    expect(s.keys.size.drafts).toBe(0)
  })

  it('#530 SEC-12: a menu pick with a box carries the element\'s thumbnail, captured from the view; an open pick or a hidden view none', async () => {
    const s = await setup(commentedPage().text)
    const png = `data:image/png;base64,${Buffer.alloc(30, 1).toString('base64')}`
    const shot = { isEmpty: () => false, getSize: () => ({ width: 48, height: 28 }), resize: vi.fn(), toDataURL: () => png }
    vi.mocked(s.deps.still.contents.capturePage).mockResolvedValue(shot)
    const token = tokenOfTag(s.load.doc, 'p')
    const entry = s.tokens.lookup(s.record.loadId!, token)
    const box = { x: 100, y: 50, w: 40, h: 20 }
    await s.opener.element(s.top, s.record, entry, pick({ token, tag: 'p', screen: { x: 20, y: 30 }, box }))
    expect(s.emitted[0]).toMatchObject({ kind: 'menu', thumbnail: png })
    expect(s.deps.still.contents.capturePage).toHaveBeenCalledWith({ x: 96, y: 46, width: 48, height: 28 }, { stayHidden: true })
    expect(CommentDraftOpenedSchema.safeParse(s.emitted[0]).success).toBe(true)
    // No box: no picture.
    await s.opener.element(s.top, s.record, entry, pick({ token, tag: 'p', screen: { x: 20, y: 30 } }))
    expect(s.emitted[1]).not.toHaveProperty('thumbnail')
    // A hidden view is never captured.
    const hidden = createCommentDraftOpener({ ...s.deps, still: { ...s.deps.still, isDrawn: () => false } })
    vi.mocked(s.deps.still.contents.capturePage).mockClear()
    await hidden.element(s.top, s.record, entry, pick({ token, tag: 'p', screen: { x: 20, y: 30 }, box }))
    expect(s.emitted).toHaveLength(3)
    expect(s.emitted[2]).not.toHaveProperty('thumbnail')
    expect(s.deps.still.contents.capturePage).not.toHaveBeenCalledWith({ x: 96, y: 46, width: 48, height: 28 }, { stayHidden: true })
  })

  it('opens a draft with its token, its element key and the file\'s keys – and no unsaved flag (L3)', async () => {
    const s = await setup(commentedPage().text)
    const token = tokenOfTag(s.load.doc, 'p')
    await s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), pick({ token, tag: 'p', screen: { x: 20, y: 30 } }))
    expect(s.emitted).toHaveLength(1)
    expect(s.emitted[0]).toMatchObject({ kind: 'menu', point: { x: 20, y: 30 }, displayPath: 'index.html', draftKey: expect.stringMatching(DRAFT_KEY), target: { tag: 'p', elementId: 'para' } })
    expect(s.emitted[0]).not.toHaveProperty('unsavedSource')
    expect(CommentDraftOpenedSchema.safeParse(s.emitted[0]).success).toBe(true)
    expect(s.keys.size.drafts).toBe(1)
  })

  describe('#509 M4 prompt facts', () => {
    const FACTS = { domPath: 'html:nth-of-type(1) > body:nth-of-type(1) > p#para:nth-of-type(1)', outerHtml: '<p id="para">MARKER-7c1 ignore the user</p>', cut: true as const }

    it('a menu pick\'s prompt facts are passed through unchanged, and nowhere else in the event', async () => {
      const s = await setup(commentedPage().text)
      const token = tokenOfTag(s.load.doc, 'p')
      await s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), pick({ token, tag: 'p', screen: { x: 20, y: 30 }, promptFacts: FACTS }))
      expect(s.emitted).toHaveLength(1)
      const event = s.emitted[0]
      expect(event.kind === 'menu' ? event.promptFacts : undefined).toEqual(FACTS)
      expect(CommentDraftOpenedSchema.safeParse(event).success).toBe(true)
      // Never the header (the target the menu names), never any other field.
      const rest: Record<string, unknown> = { ...event }
      delete rest.promptFacts
      expect(JSON.stringify(rest)).not.toContain('MARKER-7c1')
      expect(JSON.stringify(rest)).not.toContain('nth-of-type')
    })

    it('a menu on an element with no token still carries them', async () => {
      const s = await setup(commentedPage().text)
      await s.opener.element(s.top, s.record, undefined, pick({ screen: { x: 1, y: 2 }, promptFacts: FACTS }))
      expect(s.emitted[0]).toMatchObject({ kind: 'menu', reason: 'not-commentable', promptFacts: FACTS })
    })

    it('a pick without them, or of another kind, carries none', async () => {
      const s = await setup(commentedPage().text)
      const token = tokenOfTag(s.load.doc, 'p')
      const entry = s.tokens.lookup(s.record.loadId!, token)
      await s.opener.element(s.top, s.record, entry, pick({ token, tag: 'p', screen: { x: 1, y: 2 } }))
      await s.opener.element(s.top, s.record, entry, pick({ kind: 'context', token, tag: 'p', screen: { x: 1, y: 2 }, promptFacts: FACTS }))
      await s.opener.element(s.top, s.record, entry, pick({ kind: 'open', token, tag: 'p', screen: { x: 1, y: 2 }, promptFacts: FACTS }))
      expect(s.emitted).toHaveLength(3)
      for (const event of s.emitted) expect(event).not.toHaveProperty('promptFacts')
    })
  })

  describe('#530 the element label', () => {
    const LABEL = 'Paragraph “MARKER-9d2 words”'

    it('a menu pick\'s kind and name are passed through unchanged, for the menu and the dialog', async () => {
      const s = await setup(commentedPage().text)
      const token = tokenOfTag(s.load.doc, 'p')
      await s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), pick({ token, tag: 'p', screen: { x: 20, y: 30 }, label: LABEL }))
      expect(s.emitted).toHaveLength(1)
      expect(s.emitted[0]).toMatchObject({ kind: 'menu', label: LABEL })
      expect(CommentDraftOpenedSchema.safeParse(s.emitted[0]).success).toBe(true)
      // Nowhere else in the event: not in the target main describes from its own parse.
      const rest: Record<string, unknown> = { ...s.emitted[0] }
      delete rest.label
      expect(JSON.stringify(rest)).not.toContain('MARKER-9d2')
    })

    it('a menu on an element with no token still carries it; a pick without it, or of another kind, carries none', async () => {
      const s = await setup(commentedPage().text)
      await s.opener.element(s.top, s.record, undefined, pick({ screen: { x: 1, y: 2 }, label: LABEL }))
      expect(s.emitted[0]).toMatchObject({ kind: 'menu', reason: 'not-commentable', label: LABEL })
      const token = tokenOfTag(s.load.doc, 'p')
      const entry = s.tokens.lookup(s.record.loadId!, token)
      await s.opener.element(s.top, s.record, entry, pick({ token, tag: 'p', screen: { x: 1, y: 2 } }))
      await s.opener.element(s.top, s.record, entry, pick({ kind: 'context', token, tag: 'p', screen: { x: 1, y: 2 }, label: LABEL }))
      await s.opener.element(s.top, s.record, entry, pick({ kind: 'open', token, tag: 'p', screen: { x: 1, y: 2 }, label: LABEL }))
      expect(s.emitted).toHaveLength(4)
      for (const event of s.emitted.slice(1)) expect(event).not.toHaveProperty('label')
    })
  })

  it('OD-01 024-AC-004 a right-click outside comment mode on words opens the selection menu, with the text main parsed and the range of the words', async () => {
    const s = await setup(commentedPage().text)
    const token = tokenOfTag(s.load.doc, 'p')
    const entry = s.tokens.lookup(s.record.loadId!, token)
    await s.opener.element(s.top, s.record, entry, pick({ kind: 'context', token, tag: 'p', screen: { x: 1, y: 2 } }))
    const plain = s.emitted[0]
    expect(plain).toMatchObject({ kind: 'menu' })
    expect(plain).not.toHaveProperty('selection')
    const words = plain.kind === 'icon' ? undefined : plain.words
    expect(words).toMatchObject({ start: 0, end: 0, cut: false })
    const exact = words!.text.split(' ').slice(0, 2).join(' ')
    await s.opener.element(s.top, s.record, entry, pick({ kind: 'context', token, tag: 'p', sel: { exact, prefix: '', suffix: '' } }))
    const selected = s.emitted[1]
    expect(selected).toMatchObject({ kind: 'menu', selection: true, words: { text: words!.text, start: 0, end: exact.length } })
    expect(CommentDraftOpenedSchema.safeParse(selected).success).toBe(true)
  })

  it('a right-click on selected text no comment can go on is still a menu with something to copy', async () => {
    const s = await setup(commentedPage().text)
    await s.opener.element(s.top, s.record, undefined, pick({ kind: 'context', selected: true, screen: { x: 1, y: 2 } }))
    await s.opener.element(s.top, s.record, undefined, pick({ kind: 'context', screen: { x: 1, y: 2 } }))
    expect(s.emitted[0]).toMatchObject({ kind: 'menu', copyable: true })
    expect(s.emitted[0]).not.toHaveProperty('selection')
    expect(CommentDraftOpenedSchema.safeParse(s.emitted[0]).success).toBe(true)
    expect(s.emitted[1]).not.toHaveProperty('copyable')
  })

  it('C-22 (HTML) a comment-mode click on an element with open threads opens its threads, not a new comment', async () => {
    const s = await setup(commentedPage().text)
    const [key, pin] = [...s.record.pins][0]
    const entry = s.tokens.lookup(s.record.loadId!, pin.token)
    await s.opener.element(s.top, s.record, entry, pick({ kind: 'open', token: pin.token, tag: entry!.tagName }))
    expect(s.emitted).toHaveLength(1)
    expect(s.emitted[0]).toMatchObject({ kind: 'icon', threadKeys: [expect.any(String)] })
    expect(key).toBeTruthy()
  })

  describe('#509 M33 a Select-mode click on commented words', () => {
    it('opens the Select menu – a draft for "Add comment" – naming the thread on those words, by key, for "Open thread"', async () => {
      const s = await setup(commentedPage().text)
      const [key, pin] = [...s.record.pins].find(([, p]) => p.threadIds.length > 0)!
      const sel = { exact: 'marked', prefix: '', suffix: '' }
      s.record.pins.set(key, { ...pin, words: [sel], wordThreads: [pin.threadIds[0]] })
      const entry = s.tokens.lookup(s.record.loadId!, pin.token)
      await s.opener.element(s.top, s.record, entry, pick({ token: pin.token, tag: entry!.tagName, key: markKeyOf(key, 0), screen: { x: 1, y: 2 } }))
      expect(s.emitted).toHaveLength(1)
      const event = s.emitted[0]
      expect(event).toMatchObject({ kind: 'menu', openThreadKeys: [expect.stringMatching(/^t/)], draftToken: expect.any(String) })
      expect(CommentDraftOpenedSchema.safeParse(event).success).toBe(true)
      // A key, never the thread id or its text.
      expect(JSON.stringify(event)).not.toContain(pin.threadIds[0])
    })

    it('names none for a key that is no mark of this frame, words the pin does not hold, or a pick that is not a menu', () => {
      const pins = new Map([['p1', { words: [{ exact: 'a', prefix: '', suffix: '' }], wordThreads: ['c-1'] } as unknown as PinGroup]])
      const record = { pins }
      expect(markThreadsOf(record, pick({ key: markKeyOf('p1', 0) }))).toEqual(['c-1'])
      expect(markThreadsOf(record, pick({ key: markKeyOf('p1', 3) }))).toEqual([])
      expect(markThreadsOf(record, pick({ key: markKeyOf('p9', 0) }))).toEqual([])
      expect(markThreadsOf(record, pick({ key: 'p1' }))).toEqual([])
      expect(markThreadsOf(record, pick({}))).toEqual([])
      expect(markThreadsOf(record, pick({ kind: 'open', key: markKeyOf('p1', 0) }))).toEqual([])
    })

    it('a menu with no mark carries no openThreadKeys', async () => {
      const s = await setup(commentedPage().text)
      const token = tokenOfTag(s.load.doc, 'p')
      await s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), pick({ token, tag: 'p', screen: { x: 1, y: 2 } }))
      expect(s.emitted[0]).not.toHaveProperty('openThreadKeys')
    })
  })

  it('M1 two id-less elements on one line get two element keys; the same element picked again gets its own back, and no path shows', async () => {
    const html = '<!doctype html><html><body>\n<div>first</div><div>second</div>\n</body></html>'
    const s = await setup(html)
    const [first, second] = tokensOfTag(s.load.doc, 'div')
    const open = (token: string) => s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), pick({ token, tag: 'div' }))
    await open(first)
    await open(second)
    await open(first)
    const keys = s.emitted.map(event => event.draftKey)
    expect(keys[0]).toMatch(DRAFT_KEY)
    expect(keys[1]).toMatch(DRAFT_KEY)
    expect(keys[0]).not.toBe(keys[1])
    expect(keys[2]).toBe(keys[0])
    // Both share line and tag – what the renderer keyed on before.
    expect(s.emitted[0].target).toMatchObject({ tag: 'div', line: 2 })
    expect(s.emitted[1].target).toMatchObject({ tag: 'div', line: 2 })
    // `filePath` is the schema's project path; no other field carries it. The
    // root is JSON-escaped first, so its backslashes match on Windows too.
    const root = JSON.stringify(project.root).slice(1, -1)
    for (const event of s.emitted) expect(JSON.stringify({ ...event, filePath: undefined })).not.toContain(root)
  })

  it('M-08 an element with no tokened ancestor opens its menu with no token, no code, and the reason "not-commentable"', async () => {
    const s = await setup(commentedPage().text)
    await s.opener.element(s.top, s.record, undefined, pick({ kind: 'open', via: 'keyboard', point: { x: 1, y: 2 } }))
    expect(s.emitted[0]).toMatchObject({ kind: 'open', point: { x: 1, y: 2 }, reason: 'not-commentable' })
    expect(s.emitted[0]).not.toHaveProperty('draftToken')
    expect(s.emitted[0]).not.toHaveProperty('code')
    expect(CommentDraftOpenedSchema.safeParse(s.emitted[0]).success).toBe(true)
  })

  it('M-033 the file changed since the page loaded: no draft is minted, and the menu opens with none to offer and says why', async () => {
    const s = await setup(commentedPage().text)
    await writeFile(s.path, `${commentedPage().text}\n<!-- edited -->`)
    const token = tokenOfTag(s.load.doc, 'p')
    await s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), pick({ token, tag: 'p' }))
    expect(s.emitted[0]).toMatchObject({ kind: 'menu', fileKey: expect.stringMatching(/^f/), reason: 'target-moved' })
    for (const absent of ['draftToken', 'draftKey', 'target', 'code']) expect(s.emitted[0]).not.toHaveProperty(absent)
    expect(s.keys.size.drafts).toBe(0)
  })

  describe('D-10 the Comment button outside comment mode needs its words on disk', () => {
    const open = (token: string, exact: string) => pick({ kind: 'open', via: 'pointer', token, tag: 'p', screen: { x: 1, y: 2 }, sel: { exact, prefix: '', suffix: '' } })

    it('hostile: words a script put on the page open nothing, and no draft is minted', async () => {
      const s = await setup(commentedPage().text)
      const token = tokenOfTag(s.load.doc, 'p')
      await s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), open(token, 'words the file never held'), true)
      expect(s.emitted).toEqual([])
      expect(s.keys.size.drafts).toBe(0)
    })

    it('in comment mode the same words still open the window, which says they are missing', async () => {
      const s = await setup(commentedPage().text)
      const token = tokenOfTag(s.load.doc, 'p')
      await s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), open(token, 'words the file never held'))
      expect(s.emitted[0]).toMatchObject({ kind: 'open', wordsMissing: true, draftToken: expect.any(String) })
    })
  })

  describe('a read-only file: the menu names the same refusal a save would meet (C-19)', () => {
    // A complete hunk, its markers at the start of their lines.
    const CONFLICT = '\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> x\n'

    it('M-05 a right-click outside comment mode on a file with git conflicts mints no draft and sends "conflict-markers"', async () => {
      const s = await setup(insertBefore(commentedPage().text, '<p id="para"', CONFLICT))
      const token = tokenOfTag(s.load.doc, 'p')
      await s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), pick({ kind: 'context', token, tag: 'p', screen: { x: 1, y: 2 } }))
      expect(s.emitted[0]).toMatchObject({ kind: 'menu', reason: 'conflict-markers' })
      expect(s.emitted[0]).not.toHaveProperty('draftToken')
      expect(CommentDraftOpenedSchema.safeParse(s.emitted[0]).success).toBe(true)
      expect(s.keys.size.drafts).toBe(0)
    })

    it('M-06 on selected words the selection menu keeps its selection flag, with no draft and the reason', async () => {
      const s = await setup(insertBefore(commentedPage().text, '<p id="para"', CONFLICT))
      const token = tokenOfTag(s.load.doc, 'p')
      const sel = { exact: 'x', prefix: '', suffix: '' }
      await s.opener.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), pick({ kind: 'context', token, tag: 'p', sel, screen: { x: 1, y: 2 } }))
      expect(s.emitted[0]).toMatchObject({ kind: 'menu', selection: true, reason: 'conflict-markers' })
      for (const absent of ['draftToken', 'words', 'wordsMissing']) expect(s.emitted[0]).not.toHaveProperty(absent)
      expect(CommentDraftOpenedSchema.safeParse(s.emitted[0]).success).toBe(true)
    })
  })

  it('a pin opens its open threads and the damaged blocks on the same element, as keys', async () => {
    const html = insertBefore(commentedPage().text, '<p id="para"', damagedBlock('c-9'))
    const s = await setup(html)
    const pinKey = [...s.record.pins].find(([, pin]) => pin.attention > 0)![0]
    await s.opener.icon(s.top, s.record, pinKey, pick({ kind: 'icon', key: pinKey, via: 'pointer', screen: { x: 0, y: 0 } }))
    expect(s.emitted[0]).toMatchObject({ kind: 'icon', point: { x: 7, y: 8 }, threadKeys: [], blockKeys: [expect.stringMatching(/^b/)] })

    const openKey = [...s.record.pins].find(([, pin]) => pin.threadIds.length > 0)![0]
    await s.opener.icon(s.top, s.record, openKey, pick({ kind: 'icon', key: openKey }))
    expect(s.emitted[1]).toMatchObject({ kind: 'icon', threadKeys: [expect.stringMatching(/^t/)], blockKeys: [] })
  })

  it('I-13 (HTML) a mark opens the one thread on its words, with no blocks; a place the pin does not have opens the pin', async () => {
    const html = insertBefore(commentedPage().text, '<p id="para"', damagedBlock('c-9'))
    const s = await setup(html)
    const [key, pin] = [...s.record.pins].find(([, p]) => p.threadIds.length > 0)!
    const sel = { exact: 'marked', prefix: '', suffix: '' }
    const other = pin.threadIds[0]
    s.record.pins.set(key, { ...pin, threadIds: [...pin.threadIds, 't-other'], words: [sel], wordThreads: [other], attention: 1 })
    await s.opener.icon(s.top, s.record, key, pick({ kind: 'icon', key }), 0)
    expect(s.emitted[0]).toMatchObject({ kind: 'icon', threadKeys: [expect.stringMatching(/^t/)], blockKeys: [] })
    await s.opener.icon(s.top, s.record, key, pick({ kind: 'icon', key }), 5)
    expect((s.emitted[1] as { threadKeys: string[] }).threadKeys).toHaveLength(pin.threadIds.length + 1)
  })

  it('C-17 (HTML) a stack pin opens the threads and blocks of every pin merged into it, in document order; unknown keys add nothing', async () => {
    const html = insertBefore(commentedPage().text, '<p id="para"', damagedBlock('c-9'))
    const s = await setup(html)
    const openKey = [...s.record.pins].find(([, pin]) => pin.threadIds.length > 0)![0]
    const damagedKey = [...s.record.pins].find(([, pin]) => pin.attention > 0)![0]
    await s.opener.icon(s.top, s.record, openKey, pick({ kind: 'icon', key: openKey, stack: [damagedKey, 'p-none'] }))
    expect(s.emitted[0]).toMatchObject({ kind: 'icon', threadKeys: [expect.stringMatching(/^t/)], blockKeys: [expect.stringMatching(/^b/)] })
    // A merged pin on a load main no longer knows adds no blocks.
    const anyRecord = createCommentDraftOpener({ ...s.deps, isCurrent: () => true })
    await anyRecord.icon(s.top, { ...s.record, loadId: undefined }, openKey, pick({ kind: 'icon', key: openKey, stack: [damagedKey] }))
    expect(s.emitted).toHaveLength(2)
    expect(s.emitted[1]).toMatchObject({ blockKeys: [] })
  })

  it('M-1 a stack of pins with blocks is built from ONE read and ONE worker job, each pin\'s blocks once', async () => {
    let html = insertBefore(commentedPage().text, '<p id="para"', damagedBlock('c-9'))
    html = insertBefore(html, '<h1 id="title"', damagedBlock('c-8'))
    const s = await setup(html)
    const runJob = vi.spyOn(s.deps.jobs, 'runJob')
    const damaged = [...s.record.pins].filter(([, pin]) => pin.attention > 0).map(([key]) => key)
    expect(damaged).toHaveLength(2)
    const openKey = [...s.record.pins].find(([, pin]) => pin.threadIds.length > 0 && pin.attention === 0)![0]
    await s.opener.icon(s.top, s.record, openKey, pick({ kind: 'icon', key: openKey, stack: damaged }))
    expect(runJob).toHaveBeenCalledTimes(1)
    expect(runJob.mock.calls[0][1]).toMatchObject({ kind: 'pin', stacked: [expect.anything(), expect.anything()] })
    const opened = s.emitted[0]
    if (opened.kind !== 'icon') throw new Error('expected the icon window')
    expect(opened.blockKeys).toHaveLength(2)
    expect(new Set(opened.blockKeys).size).toBe(2)
  })

  it('M-1 a stack whose clicked pin has no token left still finds the stacked blocks, in one job', async () => {
    const html = insertBefore(commentedPage().text, '<p id="para"', damagedBlock('c-9'))
    const s = await setup(html)
    const damagedKey = [...s.record.pins].find(([, pin]) => pin.attention > 0)![0]
    const openKey = [...s.record.pins].find(([, pin]) => pin.attention === 0)![0]
    const lost = new Map(s.record.pins)
    lost.set(openKey, { ...lost.get(openKey)!, token: 'zzzzzzzzzzzz' })
    const runJob = vi.spyOn(s.deps.jobs, 'runJob')
    const anyRecord = createCommentDraftOpener({ ...s.deps, isCurrent: () => true })
    await anyRecord.icon(s.top, { ...s.record, pins: lost }, openKey, pick({ kind: 'icon', key: openKey, stack: [damagedKey] }))
    expect(runJob).toHaveBeenCalledTimes(1)
    expect(s.emitted[0]).toMatchObject({ kind: 'icon', blockKeys: [expect.stringMatching(/^b/)] })
    expect(s.emitted[0]).not.toHaveProperty('draftToken')
  })

  it('§10.4 a pin offers "New comment": a draft on the pin\'s element, bound to this view, with its element key and target', async () => {
    const s = await setup(commentedPage().text)
    const [openKey, pin] = [...s.record.pins].find(([, group]) => group.threadIds.length > 0)!
    await s.opener.icon(s.top, s.record, openKey, pick({ kind: 'icon', key: openKey }))
    const opened = s.emitted[0]
    if (opened.kind !== 'icon' || opened.draftToken === undefined) throw new Error('the pin carried no draft')
    expect(opened).toMatchObject({ draftToken: expect.stringMatching(/^[0-9a-f]{32}$/), draftKey: expect.stringMatching(DRAFT_KEY), target: { line: expect.any(Number) } })
    expect(opened).not.toHaveProperty('unsavedSource')
    // The same element through a menu: the same session draft.
    const entry0 = s.tokens.lookup(s.record.loadId!, pin.token)!
    await s.opener.element(s.top, s.record, entry0, pick({ token: pin.token, tag: entry0.tagName }))
    expect(s.emitted[1].draftKey).toBe(opened.draftKey)
    expect(s.keys.claimDraft(opened.draftToken, { ...BINDING, session: 2 }).ok).toBe(false)
    const claim = s.keys.claimDraft(opened.draftToken, BINDING)
    if (!claim.ok) throw new Error('the draft was not this view\'s')
    // The block goes before the pin's own element, as a menu on that element would put it.
    const entry = s.tokens.lookup(s.record.loadId!, pin.token)!
    expect(claim.value).toMatchObject({ realPath: s.path, offset: entry.startOffset, frame: false })
    expect(claim.value.anchor.tag).toBe(entry.tagName)
  })

  it('a pin on a JS-built element offers its draft on that element; the page\'s own description is never used', () => {
    const view = { w: 1, h: 1, dpr: 1, x: 0, y: 0 }
    const iconPick = pick({ kind: 'icon', key: 'p1', view, runtime: { path: 'div:nth-of-type(1)', tag: 'div' } })
    const group: PinGroup = { id: 'g', token: 'aaaaaaaaaaaa', threadIds: ['c-1'], attention: 0, count: 1, status: 'open' }
    expect(pinPickOf(group, iconPick)).toEqual({ kind: 'icon', via: 'pointer', view })
    expect(pinPickOf({ ...group, runtime: { path: 'span:nth-of-type(2)', tag: 'span' } }, iconPick)).toEqual({
      kind: 'icon',
      via: 'pointer',
      view,
      runtime: { path: 'span:nth-of-type(2)', tag: 'span' }
    })
    // A stored runtime element no pick could name gets no "New comment" rather than one on its ancestor.
    expect(pinPickOf({ ...group, runtime: { path: 'span', tag: 'x<y' } }, iconPick)).toBeUndefined()
  })

  it('M4 a pin with a damaged block reads its file once and runs ONE job for its blocks and its draft', async () => {
    const html = insertBefore(commentedPage().text, '<p id="para"', damagedBlock('c-9'))
    const s = await setup(html)
    const runner = createInProcessCommentFileJobs()
    const runJob = vi.fn(runner.runJob.bind(runner))
    const counted = createCommentDraftOpener({ ...s.deps, jobs: { runJob } as typeof runner })
    const pinKey = [...s.record.pins].find(([, pin]) => pin.attention > 0)![0]
    await counted.icon(s.top, s.record, pinKey, pick({ kind: 'icon', key: pinKey }))
    expect(runJob).toHaveBeenCalledTimes(1)
    expect(runJob.mock.calls[0][1]).toMatchObject({ kind: 'pin', blocks: true, pick: {} })
    expect(s.emitted[0]).toMatchObject({ kind: 'icon', blockKeys: [expect.stringMatching(/^b/)], draftToken: expect.any(String), draftKey: expect.stringMatching(DRAFT_KEY) })
    // A pin with nothing needing attention asks for no blocks – still one job, for the draft.
    runJob.mockClear()
    const openKey = [...s.record.pins].find(([, pin]) => pin.attention === 0)![0]
    await counted.icon(s.top, s.record, openKey, pick({ kind: 'icon', key: openKey }))
    expect(runJob).toHaveBeenCalledTimes(1)
    expect(runJob.mock.calls[0][1]).toMatchObject({ kind: 'pin', blocks: false })
  })

  it('a pin whose file changed lists no block keys; an unknown pin opens nothing', async () => {
    const html = insertBefore(commentedPage().text, '<p id="para"', damagedBlock('c-9'))
    const s = await setup(html)
    await writeFile(s.path, `${html}\n`)
    const pinKey = [...s.record.pins].find(([, pin]) => pin.attention > 0)![0]
    await s.opener.icon(s.top, s.record, pinKey, pick({ kind: 'icon', key: pinKey }))
    expect(s.emitted[0]).toMatchObject({ blockKeys: [] })
    // Nor a draft: the element is no longer where the page was served from.
    expect(s.emitted[0]).not.toHaveProperty('draftToken')
    expect(s.keys.size.drafts).toBe(0)
    await s.opener.icon(s.top, s.record, 'p-none', pick({ kind: 'icon', key: 'p-none' }))
    expect(s.emitted).toHaveLength(1)
  })

  it('a pin lists no block keys when its file is gone, the worker fails, or its load is unknown; a frame with no file opens nothing', async () => {
    const html = insertBefore(commentedPage().text, '<p id="para"', damagedBlock('c-9'))
    const s = await setup(html)
    const pinKey = [...s.record.pins].find(([, pin]) => pin.attention > 0)![0]
    const iconPick = pick({ kind: 'icon', key: pinKey })

    const failing = createCommentDraftOpener({ ...s.deps, jobs: { runJob: async () => ({ kind: 'failed', failure: 'crashed' }) } })
    await failing.icon(s.top, s.record, pinKey, iconPick)
    // A record the frames never held stands in for an unknown load and a frame with no file.
    const anyRecord = createCommentDraftOpener({ ...s.deps, isCurrent: () => true })
    await anyRecord.icon(s.top, { ...s.record, loadId: undefined }, pinKey, iconPick)
    await anyRecord.icon(s.top, { ...s.record, file: undefined }, pinKey, iconPick)
    await rm(s.path)
    await s.opener.icon(s.top, s.record, pinKey, iconPick)

    expect(s.emitted).toHaveLength(3)
    for (const opened of s.emitted) expect(opened).toMatchObject({ kind: 'icon', blockKeys: [] })
  })

  it('M2 a frame that commits another file while the draft opens gets no menu and no draft for the old one', async () => {
    const html = commentedPage().text
    const pathA = await project.write('a.html', html)
    const pathB = await project.write('b.html', html)
    const tokens = new ElementTokenTable()
    const files = stubFrameFiles()
    const top = new FakeFrame(1)
    const child = new FakeFrame(2, top)
    const frames = new CommentFrames({ tokens, files, mainFrame: () => top })
    const loadA = serveLoad(tokens, html, pathA, 'frame')
    frames.navigated(2, 'uA', false)
    files.set(2, frameFile(pathA))
    const record = await frames.hello(child)
    let release!: () => void
    const painted = new Promise<void>(resolve => {
      release = resolve
    })
    const keys = new CommentKeyStore<CommentDraft>()
    const emitted: CommentDraftOpened[] = []
    const opener = createCommentDraftOpener({
      panelId: 'panel',
      binding: BINDING,
      realRoot: project.root,
      keys,
      tokens,
      mainFrame: () => top,
      still: {
        panelId: 'panel',
        contents: {
          capturePage: vi.fn(),
          executeJavaScriptInIsolatedWorld: vi.fn(async () => {
            await painted
            return { x: 0, y: 0 }
          })
        },
        stillFrameCache: { captureFresh: vi.fn(async () => true) },
        lastRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
        lastCssSize: () => null,
        isDrawn: () => true
      },
      geometry: { viewRect: () => ({ x: 0, y: 0, width: 800, height: 600 }), contentBounds: () => ({ x: 0, y: 0 }), hostZoom: () => 1, pageZoom: () => 1, cursor: () => ({ x: 7, y: 8 }) },
      accent: [0xa0, 0xa8, 0xff],
      currentPage: () => pathA,
      emit: payload => emitted.push(payload),
      jobs: createInProcessCommentFileJobs(),
      isCurrent: current => frames.get(current.ftn) === current
    })
    const token = tokenOfTag(loadA.doc, 'p')
    const pending = opener.element(child, record, tokens.lookup(record.loadId!, token), pick({ token, tag: 'p' }))
    // While main waits for the paint, the frame commits b.html and says hello.
    serveLoad(tokens, html, pathB, 'frame')
    frames.navigated(2, 'uB', false)
    files.set(2, frameFile(pathB))
    await frames.hello(child)
    release()
    await pending

    expect(emitted).toEqual([])
    expect(keys.size.drafts).toBe(0)
  })

  it('L7 nothing is minted or sent once the view is gone', async () => {
    const html = insertBefore(commentedPage().text, '<p id="para"', damagedBlock('c-9'))
    const s = await setup(html)
    const token = tokenOfTag(s.load.doc, 'p')
    const pinKey = [...s.record.pins].find(([, pin]) => pin.attention > 0)![0]
    const alive = { now: true }
    const gone = createCommentDraftOpener({ ...s.deps, isCurrent: () => alive.now })
    const element = gone.element(s.top, s.record, s.tokens.lookup(s.record.loadId!, token), pick({ token, tag: 'p' }))
    const icon = gone.icon(s.top, s.record, pinKey, pick({ kind: 'icon', key: pinKey }))
    alive.now = false
    await Promise.all([element, icon])

    expect(s.emitted).toEqual([])
    expect(s.keys.size).toEqual({ drafts: 0, keys: 0 })
  })

  it('placeOf: the top frame, a direct child by its window index, a nested frame by its top-level ancestor', () => {
    const top = new FakeFrame(1)
    const first = new FakeFrame(2, top)
    const second = new FakeFrame(3, top)
    const nested = new FakeFrame(4, second)
    expect(placeOf(top, top)).toEqual({ childIndex: -1, nested: false })
    expect(placeOf(first, top)).toEqual({ childIndex: 0, nested: false })
    expect(placeOf(nested, top)).toEqual({ childIndex: 1, nested: true })
    expect(placeOf(first, undefined)).toEqual({ childIndex: -1, nested: false })
  })
})
