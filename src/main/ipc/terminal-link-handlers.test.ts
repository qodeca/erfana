// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { hostname } from 'os'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { handlers, trusted } = vi.hoisted(() => ({
  handlers: {} as Record<string, (...args: any[]) => Promise<any>>,
  trusted: { value: true }
}))
vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: vi.fn() },
  dialog: { showMessageBox: vi.fn() }
}))
vi.mock('./registry', () => ({
  registerHandle: (channel: string, handler: (...args: any[]) => Promise<any>) => {
    handlers[channel] = handler
  }
}))
vi.mock('./senderValidation', () => ({ isTrustedSender: () => trusted.value }))
vi.mock('../services/LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { BrowserWindow, dialog } from 'electron'
import { TERMINAL_LINK_MAX_CHARS } from '../../shared/ipc/terminal-link-schema'
import { logger } from '../services/LoggingService'
import { registerTerminalLinkHandlers } from './terminal-link-handlers'

const window = {} as Electron.BrowserWindow
const event = { sender: { id: 1 } }
const confirm = (payload: unknown) => handlers['terminal:confirmHyperlink'](event, payload)
const resolve = (payload: unknown) => handlers['terminal:resolveFileLink'](event, payload)
const answer = (response: number) => ({ response, checkboxChecked: false })

/** The text of the last box. */
const shownDetail = (): string => {
  // The mock's type knows only the overload without a window
  const [, options] = vi.mocked(dialog.showMessageBox).mock.lastCall as unknown as [unknown, Electron.MessageBoxOptions]
  return options.detail ?? ''
}

beforeEach(() => {
  vi.clearAllMocks()
  trusted.value = true
  vi.mocked(BrowserWindow.fromWebContents).mockReturnValue(window)
  vi.mocked(dialog.showMessageBox).mockResolvedValue(answer(1))
  registerTerminalLinkHandlers()
})

describe('terminal:confirmHyperlink', () => {
  it('asks in a native warning whose default is Cancel, naming the address', async () => {
    await expect(confirm({ url: 'https://a.test/page' })).resolves.toEqual({ status: 'accepted' })
    expect(dialog.showMessageBox).toHaveBeenCalledWith(
      window,
      expect.objectContaining({
        type: 'warning',
        buttons: ['Cancel', 'Open'],
        defaultId: 0,
        cancelId: 0,
        message: 'Open this link?'
      })
    )
    expect(shownDetail()).toContain('https://a.test/page')
    expect(shownDetail()).toContain('Erfana asks only once per session.')
  })

  it('asks again after Cancel, and never again after Open', async () => {
    vi.mocked(dialog.showMessageBox).mockResolvedValueOnce(answer(0))
    await expect(confirm({ url: 'https://a.test/' })).resolves.toEqual({ status: 'cancelled' })
    await expect(confirm({ url: 'https://b.test/' })).resolves.toEqual({ status: 'accepted' })
    await expect(confirm({ url: 'https://c.test/' })).resolves.toEqual({ status: 'accepted' })
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(2)
  })

  it('shows one question at a time', async () => {
    let close!: (value: ReturnType<typeof answer>) => void
    vi.mocked(dialog.showMessageBox).mockReturnValueOnce(new Promise((done) => (close = done)))
    const first = confirm({ url: 'https://a.test/' })
    await expect(confirm({ url: 'https://b.test/' })).resolves.toEqual({ status: 'cancelled' })
    close(answer(1))
    await expect(first).resolves.toEqual({ status: 'accepted' })
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1)
  })

  it('asks again when the box itself failed', async () => {
    vi.mocked(dialog.showMessageBox).mockRejectedValueOnce(new Error('no box'))
    await expect(confirm({ url: 'https://a.test/' })).rejects.toThrow('no box')
    await expect(confirm({ url: 'https://a.test/' })).resolves.toEqual({ status: 'accepted' })
  })

  it.each([
    ['a name before an @', 'https://bank.test@evil.test/login', 'Website: evil.test\n'],
    ['letters that only look like another name', 'https://\u0430pple.com/', 'Website: xn--pple-43d.com\n'],
    ['a very long path', `https://evil.test/${'a'.repeat(4000)}`, 'Website: evil.test\n']
  ])('shows the real host behind %s', async (_name, url, website) => {
    await confirm({ url })
    expect(shownDetail()).toContain(website)
    expect(shownDetail().length).toBeLessThan(600)
  })

  it('shows no control or direction-changing character', async () => {
    await confirm({ url: 'https://a.test/\u202Egpj.exe?\u0007#\u200F' })
    expect(shownDetail().replace(/\n/g, '')).not.toMatch(/\p{C}/u)
  })

  it.each([
    ['another scheme', { url: 'file:///etc/hosts' }],
    ['a script', { url: 'javascript:alert(1)' }],
    ['no address', { url: 'a.test' }],
    ['an endless address', { url: `https://a.test/${'a'.repeat(TERMINAL_LINK_MAX_CHARS)}` }],
    ['an extra field', { url: 'https://a.test/', accepted: true }],
    ['nothing', undefined]
  ])('refuses %s without asking', async (_name, payload) => {
    await expect(confirm(payload)).resolves.toEqual({ status: 'refused' })
    expect(dialog.showMessageBox).not.toHaveBeenCalled()
  })

  it('refuses an untrusted sender, and cancels with no window to ask on', async () => {
    vi.mocked(BrowserWindow.fromWebContents).mockReturnValue(null)
    await expect(confirm({ url: 'https://a.test/' })).resolves.toEqual({ status: 'cancelled' })
    trusted.value = false
    await expect(confirm({ url: 'https://a.test/' })).resolves.toEqual({ status: 'refused' })
    expect(dialog.showMessageBox).not.toHaveBeenCalled()
  })

  it('logs no address', async () => {
    await confirm({ url: 'https://secret.test/' })
    await confirm({ url: 'ftp://secret.test/' })
    expect(JSON.stringify([vi.mocked(logger.info).mock.calls, vi.mocked(logger.warn).mock.calls])).not.toContain('secret')
  })
})

describe('terminal:resolveFileLink', () => {
  it.skipIf(process.platform === 'win32')('names a file on this computer, by its own name too', async () => {
    await expect(resolve({ url: 'file:///p/a.md' })).resolves.toEqual({ path: '/p/a.md' })
    await expect(resolve({ url: `file://${hostname()}/p/a.md` })).resolves.toEqual({ path: '/p/a.md' })
  })

  it('refuses another computer, another scheme and an untrusted sender', async () => {
    await expect(resolve({ url: 'file://elsewhere.test/p/a.md' })).resolves.toEqual({ refused: 'host' })
    await expect(resolve({ url: 'https://a.test/' })).resolves.toEqual({ refused: 'invalid' })
    trusted.value = false
    await expect(resolve({ url: 'file:///p/a.md' })).resolves.toEqual({ refused: 'invalid' })
  })
})
