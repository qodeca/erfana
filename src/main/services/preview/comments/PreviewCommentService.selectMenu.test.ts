// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The second Cmd/Ctrl+E in the HTML Preview's Select mode, in main (#507
 * "Keys", plan D16, QG-4b M24): `preview:commentCommand` `select-menu` puts a
 * one-shot `selectMenu` on this view's next frame states and buys the one
 * keyboard pick the page then sends (L-1).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PreviewCommentPageChannels } from '../../../../shared/ipc/preview-comment-channels'
import { BASE_PAGE } from './__test-helpers__/commentedPages'
import { COMMENTS_OFF } from './commentServiceTypes'
import { commentServiceFixture, type CommentServiceFixture } from './__test-helpers__/commentServiceFixture'
import { tokenOfTag } from './__test-helpers__/commentServiceHarness'

vi.mock('../../LoggingService', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }
}))

const VIEW = { w: 800, h: 600, dpr: 1, x: 0, y: 0 }

let f: CommentServiceFixture | undefined

afterEach(async () => {
  await f?.dispose()
  f = undefined
})

/** The states the top frame was sent, newest last. */
const states = (fixture: CommentServiceFixture): Array<Record<string, unknown>> =>
  fixture.top.send.mock.calls.filter(([channel]) => channel === PreviewCommentPageChannels.STATE).map(([, state]) => state as Record<string, unknown>)

describe('PreviewCommentService selectMenu', () => {
  it('507-2 with the mode off it sends nothing and buys nothing', async () => {
    f = await commentServiceFixture(BASE_PAGE)
    await f.loadPage()
    const before = states(f).length
    expect(f.service.selectMenu()).toEqual({ ok: true })
    expect(states(f)).toHaveLength(before)
  })

  it('507-2 with comments switched off it refuses, sends nothing and buys no keyboard pick, even in Select mode', async () => {
    f = await commentServiceFixture(BASE_PAGE)
    const load = await f.loadPage()
    await f.service.setMode(true, true)
    f.setEnabled(false)
    const before = states(f).length
    expect(f.service.selectMenu()).toEqual(COMMENTS_OFF)
    expect(states(f)).toHaveLength(before)
    f.setEnabled(true)
    // The refused request bought nothing: the keyboard pick that follows is still dropped (L-1).
    await f.forgedPick(f.top, { kind: 'menu', via: 'keyboard', token: tokenOfTag(load.doc, 'button'), tag: 'button', point: { x: 4, y: 4 }, view: VIEW })
    expect(f.emit.draftOpened).not.toHaveBeenCalled()
  })

  it('507-2 in Select mode the page is sent a one-shot selectMenu, and the keyboard menu pick that follows opens the menu', async () => {
    f = await commentServiceFixture(BASE_PAGE)
    const load = await f.loadPage()
    await f.service.setMode(true, true)
    const token = tokenOfTag(load.doc, 'button')
    const keyPick = { kind: 'menu', via: 'keyboard', token, tag: 'button', point: { x: 4, y: 4 }, view: VIEW }
    // With no real key press behind it, a keyboard pick is dropped (L-1).
    await f.forgedPick(f.top, keyPick)
    expect(f.emit.draftOpened).not.toHaveBeenCalled()

    expect(f.service.selectMenu()).toEqual({ ok: true })
    expect(states(f).at(-1)).toMatchObject({ mode: true, selectMenu: true })
    await f.forgedPick(f.top, keyPick)
    expect(f.emit.draftOpened).toHaveBeenCalledTimes(1)
    expect(f.emit.draftOpened.mock.calls[0][1]).toMatchObject({ kind: 'menu' })
    // One request, one pick.
    await f.forgedPick(f.top, keyPick)
    expect(f.emit.draftOpened).toHaveBeenCalledTimes(1)
  })
})
