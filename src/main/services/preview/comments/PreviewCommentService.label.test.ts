// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Select mode label's forms the window sends, in main (#530 QG F14, M7;
 * `preview:commentCommand` `label`, `commentLabel.ts`): `setLabel` puts the
 * window's forms on every frame state the view sends from then on, `null`
 * hands the wording back to the page, and leaving the mode forgets them. With
 * comments switched off for the view it refuses and sends nothing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PreviewCommentPageChannels } from '../../../../shared/ipc/preview-comment-channels'
import { BASE_PAGE } from './__test-helpers__/commentedPages'
import { COMMENTS_OFF } from './commentServiceTypes'
import { commentServiceFixture, type CommentServiceFixture } from './__test-helpers__/commentServiceFixture'

vi.mock('../../LoggingService', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }
}))

const FORMS = ['Select mode · click the preview to continue · Esc to leave', 'Select mode · Esc to leave']

let f: CommentServiceFixture | undefined

afterEach(async () => {
  await f?.dispose()
  f = undefined
})

/** The states the top frame was sent, newest last. */
const states = (fixture: CommentServiceFixture): Array<Record<string, unknown>> =>
  fixture.top.send.mock.calls.filter(([channel]) => channel === PreviewCommentPageChannels.STATE).map(([, state]) => state as Record<string, unknown>)

describe('PreviewCommentService setLabel', () => {
  it('#530 F14 in Select mode the window\'s forms ride on the next frame state, and null gives the wording back to the page', async () => {
    f = await commentServiceFixture(BASE_PAGE)
    await f.loadPage()
    await f.service.setMode(true, true)
    expect(states(f).at(-1)).not.toHaveProperty('labelShortenings')

    await expect(f.service.setLabel(FORMS)).resolves.toEqual({ ok: true })
    expect(states(f).at(-1)).toMatchObject({ mode: true, labelShortenings: FORMS })

    await expect(f.service.setLabel(null)).resolves.toEqual({ ok: true })
    expect(states(f).at(-1)).toMatchObject({ mode: true })
    expect(states(f).at(-1)).not.toHaveProperty('labelShortenings')
  })

  it('#530 the forms are copied: a later change to the caller\'s array does not reach the page', async () => {
    f = await commentServiceFixture(BASE_PAGE)
    await f.loadPage()
    await f.service.setMode(true, true)
    const forms = [...FORMS]
    await f.service.setLabel(forms)
    forms.push('Changed after the call')
    await f.service.setMode(true, false)
    expect(states(f).at(-1)).toMatchObject({ labelShortenings: FORMS })
  })

  it('#530 leaving Select mode forgets the window\'s forms: the next session words its own label', async () => {
    f = await commentServiceFixture(BASE_PAGE)
    await f.loadPage()
    await f.service.setMode(true, true)
    await f.service.setLabel(FORMS)
    await f.service.setMode(false, true)
    await f.service.setMode(true, true)
    expect(states(f).at(-1)).toMatchObject({ mode: true })
    expect(states(f).at(-1)).not.toHaveProperty('labelShortenings')
  })

  it('#530 with comments switched off it refuses and sends the page nothing', async () => {
    f = await commentServiceFixture(BASE_PAGE)
    await f.loadPage()
    await f.service.setMode(true, true)
    f.setEnabled(false)
    const before = states(f).length
    await expect(f.service.setLabel(FORMS)).resolves.toEqual(COMMENTS_OFF)
    expect(states(f)).toHaveLength(before)
    f.setEnabled(true)
    // The refused forms were never taken: the next state still carries none.
    await f.service.setMode(true, false)
    expect(states(f).at(-1)).not.toHaveProperty('labelShortenings')
  })
})
