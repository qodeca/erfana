// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The message box as a strip row: what the window is told, the input guard, and
 * the answers it may send back (025-FR-054, 025-FR-058).
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { createManualClock } from '../../../../shared/clock'
import { StripEventSchema, type StripEvent } from '../../../../shared/ipc/browser-tab-schema'
import { STRIP_INPUT_GUARD_MS } from '../permissions/tabStrip'
import { FakeDialogContents } from './__test-helpers__/fakeDialogContents'
import { PageDialogRow, type DialogContents } from './pageDialogRow'

function setup() {
  const contents = new FakeDialogContents()
  const clock = createManualClock(0)
  const events: StripEvent[] = []
  let id = 0
  const row = new PageDialogRow({
    tabId: 'browser-tab-1',
    contents: contents as unknown as DialogContents,
    clock,
    // Parsed as the send does: a field the strict schema refuses would never reach the window.
    emit: (event) => events.push(StripEventSchema.parse(event)),
    requester: () => undefined,
    newId: () => `row${++id}`
  })
  return { contents, clock, events, row }
}

describe('PageDialogRow', () => {
  it('025-AC-075 an alert is a row with one answer, a confirm one with two', () => {
    const { contents, clock, events, row } = setup()
    contents.ask('alert', 'Saved')
    expect(events).toEqual([
      { tabId: 'browser-tab-1', op: 'add', row: { kind: 'pageDialog', text: 'Saved', answers: ['ok'], takesFocus: false, requestId: 'row1', shownAt: 0 } }
    ])
    clock.advance(STRIP_INPUT_GUARD_MS)
    row.answer('row1', 'ok')
    contents.ask('confirm', 'Delete it?')
    expect(events.at(-1)).toMatchObject({ op: 'add', row: { requestId: 'row2', answers: ['cancel', 'ok'] } })
  })

  it.each([
    ['ok', true],
    ['cancel', false]
  ] as const)('%s on a confirm answers the page %s, after the input guard', (answer, accepted) => {
    const { contents, clock, events, row } = setup()
    const callback = contents.ask('confirm', 'Delete it?')
    clock.advance(STRIP_INPUT_GUARD_MS - 1)
    expect(row.answer('row1', answer)).toBe('guarded')
    expect(callback).not.toHaveBeenCalled()
    clock.advance(1)
    expect(row.answer('row1', answer)).toBe('accepted')
    expect(callback).toHaveBeenCalledExactlyOnceWith(accepted, '')
    expect(events.at(-1)).toEqual({ tabId: 'browser-tab-1', op: 'withdraw', requestId: 'row1' })
  })

  it('leaves another row’s answer to its owner, and refuses one the row does not offer', () => {
    const { contents, clock, row } = setup()
    const callback = contents.ask('alert', 'Saved')
    clock.advance(STRIP_INPUT_GUARD_MS)
    expect(row.answer('other', 'ok')).toBeNull()
    expect(row.answer('row1', 'cancel')).toBe('invalid')
    expect(callback).not.toHaveBeenCalled()
  })

  it('the next request is a new row with its own guard, so a double press answers one', () => {
    const { contents, clock, row } = setup()
    contents.ask('confirm', 'one')
    const second = contents.ask('confirm', 'two')
    clock.advance(STRIP_INPUT_GUARD_MS)
    expect(row.answer('row1', 'ok')).toBe('accepted')
    expect(row.answer('row1', 'ok')).toBeNull()
    expect(row.answer('row2', 'ok')).toBe('guarded')
    expect(second).not.toHaveBeenCalled()
  })

  it('OD-8 the third row offers the stop; ticked, no row follows', () => {
    const { contents, clock, events, row } = setup()
    for (let i = 1; i <= 3; i++) {
      contents.ask('alert', `again ${i}`)
      clock.advance(STRIP_INPUT_GUARD_MS)
      expect(row.answer(`row${i}`, 'ok', i === 3 ? { suppressDialogs: true } : undefined)).toBe('accepted')
    }
    const rows = events.flatMap((e) => (e.op === 'add' ? [e.row.offerStop] : []))
    expect(rows).toEqual([undefined, undefined, true])
    expect(contents.ask('alert', 'again 4')).toHaveBeenCalledExactlyOnceWith(false, '')
    expect(events.filter((e) => e.op === 'add')).toHaveLength(3)
  })

  it.each(['startLeaving', 'detach'] as const)('%s takes the row away and answers the page', (how) => {
    const { contents, events, row } = setup()
    const callback = contents.ask('confirm', 'one')
    row[how]()
    expect(callback).toHaveBeenCalledExactlyOnceWith(false, '')
    expect(events.at(-1)).toMatchObject({ op: 'withdraw', requestId: 'row1' })
  })
})
