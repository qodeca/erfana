// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import type { StripEvent } from '../../../../shared/ipc/browser-tab-schema'
import { StripEventSchema } from '../../../../shared/ipc/browser-tab-schema'
import { PageWaits, type PageWaitLink } from './pageWaits'

const PRIVATE = 'http://127.0.0.1:8125/private'

function attach(waits: PageWaits, n: number, projectRoot = '/a'): { link: PageWaitLink; events: StripEvent[]; setLoading: ReturnType<typeof vi.fn> } {
  const events: StripEvent[] = []
  const setLoading = vi.fn()
  const link = waits.attachTab({ tabId: `browser-tab-${n}`, projectRoot, emit: (e) => events.push(StripEventSchema.parse(e)), setLoading })
  return { link, events, setLoading }
}

describe('PageWaits', () => {
  it('tells the second tab that it waits, whichever tab came first, until the question ends', () => {
    const waits = new PageWaits()
    const first = attach(waits, 1)
    const second = attach(waits, 2)
    first.link.loading(PRIVATE)
    second.link.loading(`${PRIVATE}#top`)
    expect(second.events).toEqual([])
    first.link.asking(PRIVATE)
    expect(second.events).toMatchObject([{ op: 'add', row: { kind: 'signInWait', answers: [] } }])
    first.link.asking(null)
    expect(second.events[1]).toMatchObject({ op: 'withdraw' })
    expect(first.events).toEqual([])
  })

  it('takes the row away when the waiting tab asks itself, stops, or the asking tab closes', () => {
    const waits = new PageWaits()
    const first = attach(waits, 1)
    const second = attach(waits, 2)
    first.link.loading(PRIVATE)
    first.link.asking(PRIVATE)
    second.link.loading(PRIVATE)
    second.link.asking(PRIVATE)
    expect(second.events.map((e) => e.op)).toEqual(['add', 'withdraw'])
    second.link.asking(null)
    second.link.settled()
    expect(second.events.map((e) => e.op)).toEqual(['add', 'withdraw', 'add', 'withdraw'])
    second.link.loading(PRIVATE)
    first.link.detach()
    expect(second.events.at(-1)?.op).toBe('withdraw')
  })

  it('never matches another address or another project', () => {
    const waits = new PageWaits()
    const first = attach(waits, 1)
    const otherPage = attach(waits, 2)
    const otherProject = attach(waits, 3, '/b')
    first.link.asking(PRIVATE)
    otherPage.link.loading('http://127.0.0.1:8125/other')
    otherProject.link.loading(PRIVATE)
    expect([...otherPage.events, ...otherProject.events]).toEqual([])
  })

  it('pauses the hang probe only while the response is awaited', () => {
    const { link, setLoading } = attach(new PageWaits(), 1)
    link.loading(PRIVATE)
    link.settled()
    expect(setLoading.mock.calls).toEqual([[true], [false]])
  })
})
