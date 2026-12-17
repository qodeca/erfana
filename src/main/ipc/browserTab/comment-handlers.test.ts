// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * `browser-tab:addComment` (#530 slice 13, QG SEC-7): the identity gate, the
 * held capture only, the committed address and project from main's tab – and
 * no path from the request.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { handles, removed, logger } = vi.hoisted(() => ({
  handles: new Map<string, (...args: unknown[]) => unknown>(),
  removed: [] as string[],
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))
vi.mock('electron', () => ({ BrowserWindow: { fromWebContents: vi.fn(() => null) } }))
vi.mock('../../services/LoggingService', () => ({ logger }))
vi.mock('../registry', () => ({
  registerHandle: (c: string, l: (...a: unknown[]) => unknown) => handles.set(c, l),
  unregisterHandle: (c: string) => removed.push(c)
}))

import { ErrorCode } from '../../../shared/errors'
import { registerBrowserTabCommentHandler } from './comment-handlers'

const CHANNEL = 'browser-tab:addComment'
const TAB = 'browser-tab-1'
const CAPTURE = 'a'.repeat(32)
const URL_NOW = 'http://127.0.0.1:4100/tok/page.html'
/** The address a `pushState` moved the tab to; the document is still URL_NOW's. */
const PUSHED = 'http://127.0.0.1:4100/tok/pushed.html'
const REFUSED = { ok: false, code: ErrorCode.COMMENT_KEY_INVALID }

const destroyed = { value: false }
const tab = { id: TAB, projectRoot: '/p', documentAddress: { current: () => URL_NOW }, contents: { isDestroyed: () => destroyed.value, getURL: () => PUSHED } }
const capture = { id: CAPTURE, comment: null, afterNavigation: null }
const pick = { capture: capture as typeof capture | null }
const picks = { forTab: vi.fn(() => pick as unknown) }
const comments = { add: vi.fn(async () => ({ ok: true as const, threadKey: null })) }
const tabOf = vi.fn((w: number, id: string) => (w === 3 && id === TAB ? tab : null))
const event = (trusted = true) => ({ sender: { id: 7 }, trusted })
const call = (e: unknown, arg: unknown) => handles.get(CHANNEL)!(e, arg)
const request = (over: Record<string, unknown> = {}) => ({ tabId: TAB, captureId: CAPTURE, text: 'Make it bold', ...over })

let unregister: () => void

beforeEach(() => {
  handles.clear()
  removed.length = 0
  vi.clearAllMocks()
  destroyed.value = false
  pick.capture = capture
  unregister = registerBrowserTabCommentHandler({
    tabOf: tabOf as never,
    picks: picks as never,
    comments,
    isTrustedSender: (e) => (e as unknown as { trusted: boolean }).trusted,
    resolveWindowId: () => 3
  })
})

describe('browser-tab:addComment', () => {
  it('saves through BrowserComments with main\'s own document and shown addresses and project (QG-7 S4)', async () => {
    const sel = { exact: 'nine', prefix: '', suffix: '' }
    expect(await call(event(), request({ sel }))).toEqual({ ok: true, threadKey: null })
    expect(comments.add).toHaveBeenCalledWith(capture, { documentUrl: URL_NOW, shownUrl: PUSHED }, '/p', { text: 'Make it bold', sel })
  })

  it('refuses an untrusted sender, a bad payload, a path in the payload and another window\'s tab', async () => {
    expect(await call(event(false), request())).toEqual(REFUSED)
    expect(await call(event(), request({ text: '' }))).toEqual(REFUSED)
    expect(await call(event(), request({ filePath: '/etc/passwd' }))).toEqual(REFUSED)
    expect(await call(event(), request({ tabId: 'browser-tab-2' }))).toEqual(REFUSED)
    expect(comments.add).not.toHaveBeenCalled()
  })

  it('refuses a capture that is not the held one, no capture, and a closed page', async () => {
    expect(await call(event(), request({ captureId: 'b'.repeat(32) }))).toEqual(REFUSED)
    pick.capture = null
    expect(await call(event(), request())).toEqual(REFUSED)
    pick.capture = capture
    destroyed.value = true
    expect(await call(event(), request())).toEqual(REFUSED)
    expect(comments.add).not.toHaveBeenCalled()
  })

  it('answers a failed write instead of throwing, and logs no text', async () => {
    comments.add.mockRejectedValueOnce(new Error('disk'))
    expect(await call(event(), request())).toEqual({ ok: false, code: ErrorCode.COMMENT_WRITE_FAILED })
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('Make it bold')
  })

  it('removes its channel', () => {
    unregister()
    expect(removed).toEqual([CHANNEL])
  })
})
