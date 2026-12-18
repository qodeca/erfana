// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { BrowserCapture, type EntryReader } from './BrowserCapture'
import { chain, entry, facts, hints, moment } from './__test-helpers__/captureFixtures'

function capture(reader: Partial<EntryReader> = {}) {
  const entries = [
    entry('html', { boxInView: { x: 0, y: 0, width: 100, height: 50 } }),
    entry('div', { name: { tagName: 'div', id: 'outer', classAttr: null } }),
    entry('button', { name: { tagName: 'button', id: 'save-button', classAttr: null } }),
    entry('span', { name: { tagName: 'span', id: 'save-label', classAttr: null }, boxInView: { x: 12, y: 13, width: 40.4, height: 18.6 } })
  ]
  const full: EntryReader = {
    facts: vi.fn(async () => facts()),
    hints: vi.fn(async () => hints()),
    notRead: vi.fn(() => ({ ...facts({ outerHtml: '' }), notRead: true as const })),
    ...reader
  }
  return { cap: new BrowserCapture('cid', moment(), chain(entries), full), reader: full }
}

describe('BrowserCapture', () => {
  it('starts at the element first picked and summarises it for the menu header', () => {
    const { cap } = capture()
    expect(cap.index).toBe(3)
    expect(cap.firstIndex).toBe(3)
    expect(cap.summary()).toEqual({
      name: 'span#save-label',
      size: '40 × 19',
      ancestors: ['html', 'div#outer', 'button#save-button', 'span#save-label'],
      box: { x: 12, y: 13, width: 40.4, height: 18.6 },
      atTop: false,
      atStart: true,
      gone: false,
      changedAfterPick: false
    })
    expect(cap.summary(true).changedAfterPick).toBe(true)
  })

  it('adds the element\'s text and confirmed source to the summary once they are read; another entry\'s reads leave it alone', async () => {
    const { cap } = capture({
      facts: vi.fn(async (_e, index: number) => facts({ outerHtml: index === 3 ? '<span>Save <b>draft</b></span>' : '<div>Other</div>' })),
      hints: vi.fn(async (index: number) => hints(index === 3 ? { resolvedSource: { path: 'src/Save.tsx', line: 7 } } : { resolvedSource: { path: 'src/Other.tsx', line: 1 } }))
    })
    expect(cap.summary()).not.toHaveProperty('text')
    await Promise.all([cap.facts(2), cap.hints(2)])
    expect(cap.summary()).not.toHaveProperty('text')
    expect(cap.summary()).not.toHaveProperty('source')
    await Promise.all([cap.facts(), cap.hints()])
    expect(cap.summary()).toMatchObject({ text: 'Save draft', source: 'src/Save.tsx:7' })
  })

  it('#530 slice 13: carries the comment item – none off a project file, greyed out, or what the dialog shows – and never main\'s draft or path record', () => {
    const { cap } = capture()
    expect(cap.summary()).not.toHaveProperty('comment')
    cap.comment = { state: 'unavailable', url: 'http://127.0.0.1:1/t/a.html' }
    expect(cap.summary().comment).toEqual({ state: 'unavailable' })
    const item = { state: 'enabled' as const, draftKey: 'c'.repeat(32), displayPath: 'a.html', filePath: '/p/a.html', target: { tag: 'p', classes: [], line: 3, excerpt: '<p>' } }
    const draft = { realRoot: '/p', realPath: '/p/a.html', offset: 10, fileHash: 'h', anchor: { path: 'html > body > p:nth-of-type(1)' } as never }
    cap.comment = { state: 'enabled', url: 'http://127.0.0.1:1/t/a.html', shownUrl: 'http://127.0.0.1:1/t/a.html', item, draft, view: { w: 1, h: 1, dpr: 1, x: 0, y: 0 } }
    expect(cap.summary().comment).toEqual(item)
    expect(JSON.stringify(cap.summary())).not.toContain('127.0.0.1')
  })

  it('leaves the details out when the facts read fails', async () => {
    const { cap } = capture({ facts: vi.fn(async () => Promise.reject(new Error('gone'))) })
    await cap.facts().catch(() => undefined)
    expect(cap.summary()).not.toHaveProperty('text')
  })

  it('leaves the source out when the hints read fails', async () => {
    const { cap } = capture({ hints: vi.fn(async () => Promise.reject(new Error('gone'))) })
    await cap.hints().catch(() => undefined)
    expect(cap.summary()).not.toHaveProperty('source')
  })

  it('a held capture is never refined (plan D34): it has no move, and stays on the element first picked', () => {
    const { cap } = capture()
    expect('move' in cap).toBe(false)
    expect(cap.index).toBe(cap.firstIndex)
    expect(cap.entry.name.id).toBe('save-label')
  })

  it('says in the summary when the element is gone', () => {
    const { cap } = capture()
    cap.markGone()
    expect(cap.gone).toBe(true)
    expect(cap.summary()).toMatchObject({ gone: true, atTop: true, atStart: true })
  })

  it('reads facts and hints once per entry; a failed facts read is retried at the next ask', async () => {
    let fail = true
    const factsRead = vi.fn(async () => {
      if (fail) throw new Error('page')
      return facts()
    })
    const { cap, reader } = capture({ facts: factsRead })
    await expect(cap.facts()).rejects.toThrow('page')
    fail = false
    await cap.facts()
    await cap.facts()
    expect(factsRead).toHaveBeenCalledTimes(2)
    await cap.hints()
    await cap.hints()
    expect(reader.hints).toHaveBeenCalledTimes(1)
  })

  it('prefetches every entry before a freeze, never rejecting', async () => {
    const factsRead = vi.fn(async (_e: unknown, i: number) => {
      if (i === 1) throw new Error('gone')
      return facts()
    })
    const { cap } = capture({ facts: factsRead })
    await expect(cap.prefetchAll()).resolves.toBeUndefined()
    expect(factsRead.mock.calls.map((c) => c[1])).toEqual([0, 1, 2, 3])
  })

  it('gives the send the element picked, with its snapshot box', async () => {
    const { cap, reader } = capture()
    const el = await cap.element()
    expect(el.tag).toBe('span')
    expect(el.snapshotBox).toEqual({ x: 12, y: 13, width: 40.4, height: 18.6 })
    expect(vi.mocked(reader.facts).mock.calls.map((c) => c[1])).toEqual([3])
    expect(el.facts.outerHtml).toBe('<button>Save</button>')
  })

  it('#499 renders from the device-size image once taken; a failed or empty one keeps the moment as picked', async () => {
    const { cap } = capture()
    await expect(cap.renderMoment()).resolves.toBe(cap.moment)
    const big = { data: new Uint8Array(1170 * 4), width: 1170, height: 1 }
    cap.setDeviceImage(Promise.resolve(big))
    await expect(cap.renderMoment()).resolves.toEqual({ ...cap.moment, image: big })
    cap.setDeviceImage(Promise.reject(new Error('capture failed')))
    await expect(cap.renderMoment()).resolves.toBe(cap.moment)
    cap.setDeviceImage(Promise.resolve({ data: new Uint8Array(0), width: 0, height: 0 }))
    await expect(cap.renderMoment()).resolves.toBe(cap.moment)
    // A zero-height image is empty too, whatever its width.
    cap.setDeviceImage(Promise.resolve({ data: new Uint8Array(0), width: 1170, height: 0 }))
    await expect(cap.renderMoment()).resolves.toBe(cap.moment)
  })

  describe('cutReads (plan D10)', () => {
    it('a facts read that never answers resolves to the not-read facts once the reads are cut', async () => {
      const { cap, reader } = capture({ facts: vi.fn(() => new Promise<never>(() => undefined)) })
      const pending = cap.facts()
      let settled = false
      void pending.then(() => (settled = true))
      await Promise.resolve()
      expect(settled).toBe(false)
      cap.cutReads()
      await expect(pending).resolves.toMatchObject({ notRead: true, outerHtml: '' })
      expect(reader.notRead).toHaveBeenCalledWith(cap.chain.entries[3], 3)
      // The send's element read completes too.
      await expect(cap.element()).resolves.toMatchObject({ facts: { notRead: true } })
    })

    it('keeps facts read before the cut, and answers later reads with the not-read facts', async () => {
      const { cap, reader } = capture()
      const before = await cap.facts()
      cap.cutReads()
      expect(await cap.facts()).toBe(before)
      const parent = await cap.facts(2)
      expect(parent.notRead).toBe(true)
      // No read goes to the page once cut.
      expect(reader.facts).toHaveBeenCalledTimes(1)
    })
  })

  it('records how the page navigated under it: none until told (plan D32)', () => {
    const { cap } = capture()
    expect(cap.afterNavigation).toBeNull()
  })
})
