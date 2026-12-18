// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The pick-and-send channels (spec 025 § 8, commits 14–15): trust and payload
 * checks, the tab from the sender's window, the terminal checked against the
 * sender, and answers that never throw.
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

import { BrowserWindow } from 'electron'
import { BROWSER_TAB_PICK_CHANNELS, registerBrowserTabPickHandlers } from './pick-handlers'

const TAB = 'browser-tab-1'
const CAPTURE = 'a'.repeat(32)
const SENDER = 77

let pickState = false
const input = {
  state: vi.fn(() => ({ pick: pickState })),
  dispatch: vi.fn(() => {
    pickState = !pickState
    return []
  })
}
const stillImage = { toBitmap: () => Buffer.alloc(16, 255), getSize: () => ({ width: 2, height: 2 }) }
const pageFocused = { value: false }
const tab = { id: TAB, contents: { isDestroyed: () => false, isFocused: () => pageFocused.value, capturePage: vi.fn(async () => stillImage) } }
const pick = { capture: { id: CAPTURE } as { id: string } | null, close: vi.fn(() => true) }
const tabs = { tabOf: vi.fn((w: number, id: string) => (w === 3 && id === TAB ? tab : null)), inputFor: vi.fn(() => input as unknown) }
const picks = {
  forTab: vi.fn(() => pick as unknown),
  writeCapture: vi.fn(async () => ({ paths: { context: 'a.md', screenshot: 'a.png', crop: 'a-crop.png' } })),
  discardCaptureFiles: vi.fn(async () => true),
  targetStatus: vi.fn(() => ({ kind: 'agent' as const, process: null, fresh: true }))
}

const senderFocus = vi.fn()
const event = (trusted = true) => ({ sender: { id: SENDER, isDestroyed: () => false, focus: senderFocus }, trusted })
const call = (channel: string, e: unknown, arg: unknown) => handles.get(channel)!(e, arg)

beforeEach(() => {
  handles.clear()
  removed.length = 0
  vi.clearAllMocks()
  pickState = false
  pageFocused.value = false
  pick.capture = { id: CAPTURE }
  registerBrowserTabPickHandlers({
    tabs: tabs as never,
    picks: picks as never,
    isTrustedSender: (e) => (e as unknown as { trusted: boolean }).trusted,
    resolveWindowId: () => 3
  })
})

describe('registerBrowserTabPickHandlers', () => {
  it('registers every pick channel and removes them all', () => {
    expect([...handles.keys()].sort()).toEqual([...BROWSER_TAB_PICK_CHANNELS].sort())
    registerBrowserTabPickHandlers({ tabs: tabs as never, picks: picks as never })()
    expect(removed.sort()).toEqual([...BROWSER_TAB_PICK_CHANNELS].sort())
  })

  it('pickMode toggles through the routing only when the state differs', () => {
    expect(call('browser-tab:pickMode', event(), { tabId: TAB, on: true })).toEqual({ ok: true })
    expect(input.dispatch).toHaveBeenCalledWith({ type: 'pickButton' })
    expect(call('browser-tab:pickMode', event(), { tabId: TAB, on: true })).toEqual({ ok: true })
    expect(input.dispatch).toHaveBeenCalledTimes(1)
  })

  it('pickMode refuses an untrusted sender, a bad payload, another window\'s tab, a tab without pick or routing', () => {
    expect(call('browser-tab:pickMode', event(false), { tabId: TAB, on: true })).toEqual({ ok: false })
    expect(logger.warn).toHaveBeenCalledWith('Rejected a browser tab request from an untrusted sender', { channel: 'browser-tab:pickMode' })
    expect(call('browser-tab:pickMode', event(), { tabId: TAB, on: 'yes' })).toEqual({ ok: false })
    expect(call('browser-tab:pickMode', event(), { tabId: 'browser-tab-2', on: true })).toEqual({ ok: false })
    picks.forTab.mockReturnValueOnce(null)
    expect(call('browser-tab:pickMode', event(), { tabId: TAB, on: true })).toEqual({ ok: false })
    tabs.inputFor.mockReturnValueOnce(null)
    expect(call('browser-tab:pickMode', event(), { tabId: TAB, on: true })).toEqual({ ok: false })
    expect(input.dispatch).not.toHaveBeenCalled()
  })

  it('pickMode never throws: a failure is logged and refused', () => {
    input.dispatch.mockImplementationOnce(() => {
      throw new Error('boom')
    })
    expect(call('browser-tab:pickMode', event(), { tabId: TAB, on: true })).toEqual({ ok: false })
    expect(logger.error).toHaveBeenCalledWith('Browser tab request failed', expect.anything(), { channel: 'browser-tab:pickMode' })
  })

  it('M25: registers no refine channel – a held capture is never refined (plan D34)', () => {
    expect(BROWSER_TAB_PICK_CHANNELS).not.toContain('browser-tab:refine')
    expect(handles.has('browser-tab:refine')).toBe(false)
  })

  it('closePick passes the reason, sent included', () => {
    expect(call('browser-tab:closePick', event(), { tabId: TAB, captureId: CAPTURE, reason: 'sent' })).toEqual({ ok: true })
    expect(pick.close).toHaveBeenCalledWith(CAPTURE, 'sent')
    expect(call('browser-tab:closePick', event(), { tabId: TAB, captureId: CAPTURE, reason: 'later' })).toEqual({ ok: false })
  })

  it('writeCapture checks the terminal against the sender\'s own webContents, never the payload', async () => {
    const request = { tabId: TAB, captureId: CAPTURE, terminalId: 'terminal-1' }
    expect(await call('browser-tab:writeCapture', event(), request)).toEqual({ paths: { context: 'a.md', screenshot: 'a.png', crop: 'a-crop.png' } })
    expect(picks.writeCapture).toHaveBeenCalledWith(tab, pick, SENDER, request)
    // Strict: the retired Send anyway field is refused, whatever its value (#530 N2)
    expect(await call('browser-tab:writeCapture', event(), { ...request, sendAnyway: false })).toEqual({ error: 'Request refused' })
    expect(await call('browser-tab:writeCapture', event(), { ...request, sendAnyway: true })).toEqual({ error: 'Request refused' })
    expect(await call('browser-tab:writeCapture', event(false), request)).toEqual({ error: 'Request refused' })
    picks.writeCapture.mockRejectedValueOnce(new Error('disk'))
    expect(await call('browser-tab:writeCapture', event(), request)).toEqual({ error: 'The capture could not be saved' })
  })

  it('discardCaptureFiles answers whether files were discarded, never throwing', async () => {
    expect(await call('browser-tab:discardCaptureFiles', event(), { tabId: TAB, captureId: CAPTURE })).toEqual({ ok: true })
    expect(await call('browser-tab:discardCaptureFiles', event(), { tabId: TAB })).toEqual({ ok: false })
    picks.discardCaptureFiles.mockRejectedValueOnce(new Error('disk'))
    expect(await call('browser-tab:discardCaptureFiles', event(), { tabId: TAB, captureId: CAPTURE })).toEqual({ ok: false })
  })

  it('targetStatus asks for the sender\'s terminal; a refusal or failure reads unknown and not fresh', async () => {
    expect(await call('browser-tab:targetStatus', event(), { terminalId: 'terminal-1' })).toEqual({ kind: 'agent', process: null, fresh: true })
    expect(picks.targetStatus).toHaveBeenCalledWith(SENDER, 'terminal-1')
    const unknown = { kind: 'unknown', process: null, fresh: false }
    expect(await call('browser-tab:targetStatus', event(), { terminalId: 'bash' })).toEqual(unknown)
    picks.targetStatus.mockImplementationOnce(() => {
      throw new Error('boom')
    })
    expect(await call('browser-tab:targetStatus', event(), { terminalId: 'terminal-1' })).toEqual(unknown)
  })

  it('targetStatus refuses the retired atSend flag: a send reads the foreground main-side', async () => {
    expect(await call('browser-tab:targetStatus', event(), { terminalId: 'terminal-1', atSend: true })).toEqual({ kind: 'unknown', process: null, fresh: false })
    expect(picks.targetStatus).not.toHaveBeenCalled()
  })

  it('resolves the window from the sender by default, and refuses a sender with no window', () => {
    handles.clear()
    registerBrowserTabPickHandlers({ tabs: tabs as never, picks: picks as never, isTrustedSender: () => true })
    expect(call('browser-tab:pickMode', event(), { tabId: TAB, on: true })).toEqual({ ok: false })
    vi.mocked(BrowserWindow.fromWebContents).mockReturnValueOnce({ id: 3, isDestroyed: () => false } as never)
    expect(call('browser-tab:pickMode', event(), { tabId: TAB, on: true })).toEqual({ ok: true })
  })

  it('pickSurface moves the held capture from the Select menu to the dialog only, and refuses a stale capture', () => {
    expect(call('browser-tab:pickSurface', event(), { tabId: TAB, captureId: CAPTURE, surface: 'dialog' })).toEqual({ ok: true })
    expect(input.dispatch).toHaveBeenLastCalledWith({ type: 'dialogOpen' })
    input.dispatch.mockClear()
    // No way back to the menu (#509, ← Actions removed): `menu` is refused and dispatches nothing.
    expect(call('browser-tab:pickSurface', event(), { tabId: TAB, captureId: CAPTURE, surface: 'menu' })).toEqual({ ok: false })
    expect(call('browser-tab:pickSurface', event(), { tabId: TAB, captureId: 'b'.repeat(32), surface: 'dialog' })).toEqual({ ok: false })
    expect(call('browser-tab:pickSurface', event(), { tabId: TAB, captureId: CAPTURE, surface: 'sheet' })).toEqual({ ok: false })
    expect(input.dispatch).not.toHaveBeenCalled()
    tabs.inputFor.mockReturnValueOnce(null)
    expect(call('browser-tab:pickSurface', event(), { tabId: TAB, captureId: CAPTURE, surface: 'dialog' })).toEqual({ ok: false })
  })

  it('#530 QG A9: pickSurface hands the window\'s own contents the keyboard back while the page holds it, before the reply', () => {
    // The page does not hold focus: nothing is moved.
    expect(call('browser-tab:pickSurface', event(), { tabId: TAB, captureId: CAPTURE, surface: 'dialog' })).toEqual({ ok: true })
    expect(senderFocus).not.toHaveBeenCalled()
    // The page holds it (the pick was a click in the page): the sender – the window that owns the tab – takes it.
    pageFocused.value = true
    expect(call('browser-tab:pickSurface', event(), { tabId: TAB, captureId: CAPTURE, surface: 'dialog' })).toEqual({ ok: true })
    expect(senderFocus).toHaveBeenCalledTimes(1)
    // A refused request moves nothing.
    expect(call('browser-tab:pickSurface', event(false), { tabId: TAB, captureId: CAPTURE, surface: 'dialog' })).toEqual({ ok: false })
    expect(senderFocus).toHaveBeenCalledTimes(1)
  })

  it('still answers the page as a bitmap, and an error for a refused request or a failed capture', async () => {
    expect(await call('browser-tab:still', event(), { tabId: TAB })).toMatchObject({ width: 2, height: 2 })
    expect(await call('browser-tab:still', event(false), { tabId: TAB })).toEqual({ error: 'Request refused' })
    expect(await call('browser-tab:still', event(), { tabId: 'browser-tab-9' })).toEqual({ error: 'Request refused' })
    tab.contents.capturePage.mockRejectedValueOnce(new Error('gone'))
    expect(await call('browser-tab:still', event(), { tabId: TAB })).toEqual({ error: 'The page could not be captured' })
    expect(logger.error).toHaveBeenCalled()
  })

  it('still logs the capture from start to answer: tab id, outcome code and time only (#506, 025-FR-064)', async () => {
    await call('browser-tab:still', event(), { tabId: TAB })
    expect(logger.info).toHaveBeenCalledWith('Browser still capture started', { tabId: TAB })
    expect(logger.info).toHaveBeenCalledWith('Browser still capture answered', expect.objectContaining({ tabId: TAB, outcome: 'still' }))

    // A page that draws nothing (an empty capture, twice) is refused, not a failure.
    const blank = { toBitmap: () => Buffer.alloc(16, 0), getSize: () => ({ width: 2, height: 2 }) }
    tab.contents.capturePage.mockResolvedValueOnce(blank).mockResolvedValueOnce(blank)
    expect(await call('browser-tab:still', event(), { tabId: TAB })).toEqual({ error: 'The page could not be captured' })
    expect(logger.info).toHaveBeenLastCalledWith('Browser still capture answered', expect.objectContaining({ tabId: TAB, outcome: 'refused' }))

    tab.contents.capturePage.mockRejectedValueOnce(new TypeError('gone'))
    await call('browser-tab:still', event(), { tabId: TAB })
    expect(logger.warn).toHaveBeenCalledWith('Browser still capture failed', expect.objectContaining({ tabId: TAB, error: 'TypeError' }))
  })
})
