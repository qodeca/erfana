// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The link handler a started session gives xterm for hyperlinks a program set
 * (OSC 8): a web one opens only after main's question, a `file://` one goes the
 * way of a printed path, and nothing else opens.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { Terminal, type ILinkHandler, type IBufferRange } from '@xterm/xterm'
import type { DockviewApi } from 'dockview'
import { useProjectStore } from '../../../../stores/useProjectStore'
import { useGlobalSettingsStore } from '../../../../stores/useGlobalSettingsStore'
import { globalSettings } from '../../../../test-utils/globalSettings'
import { useXtermSession, type UseXtermSessionOptions } from './useXtermSession'

const { openBrowserTabAt, mayOpen, openInPanel, warningToast, errorToast } = vi.hoisted(() => ({
  openBrowserTabAt: vi.fn(async () => true),
  mayOpen: vi.fn(async () => true),
  openInPanel: vi.fn(),
  warningToast: vi.fn(),
  errorToast: vi.fn()
}))
vi.mock('../../../../utils/openBrowserTabAt', () => ({ openBrowserTabAt }))
vi.mock('../../../../utils/terminalFileAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../utils/terminalFileAccess')>()),
  mayOpenTerminalFile: mayOpen
}))
vi.mock('../../../../utils/openFileInPanel', () => ({ openFileInPanel: openInPanel }))
vi.mock('../../../../utils/toastHelpers', () => ({ showWarningToast: warningToast, showErrorToast: errorToast }))

vi.mock('@xterm/xterm', () => ({
  Terminal: vi.fn().mockImplementation(function () {
    return {
      cols: 80,
      rows: 24,
      open: vi.fn(),
      loadAddon: vi.fn(),
      dispose: vi.fn(),
      write: vi.fn(),
      clear: vi.fn(),
      onData: vi.fn(() => ({ dispose: vi.fn() })),
      attachCustomKeyEventHandler: vi.fn(),
      options: {},
      attachCustomWheelEventHandler: vi.fn()
    }
  })
}))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: vi.fn().mockImplementation(function () { return ({ fit: vi.fn(), proposeDimensions: vi.fn(() => ({ cols: 80, rows: 24 })) }) }) }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: vi.fn().mockImplementation(function () { return ({}) }) }))
vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: vi.fn().mockImplementation(function () { return ({ onContextLoss: vi.fn(), dispose: vi.fn() }) })
}))
vi.mock('../../../../utils/domUtils', () => ({ isElementVisible: vi.fn().mockReturnValue(true) }))
vi.mock('../terminalPanel.logic', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../terminalPanel.logic')>()
  return { ...actual, ensureTerminalFontLoaded: () => Promise.resolve() }
})

const DOCKVIEW = {} as DockviewApi
const confirmHyperlink = vi.fn()
const resolveFileLink = vi.fn()

async function startedLinkHandler(): Promise<ILinkHandler> {
  const options: UseXtermSessionOptions = {
    xtermRef: { current: null },
    containerRef: { current: document.createElement('div') },
    registerParserHooks: vi.fn(() => []),
    keyEventHandler: vi.fn(() => true),
    wheelEventHandler: vi.fn(() => true),
    onContextMenu: vi.fn(),
    attachFileDrop: vi.fn(),
    detachFileDrop: vi.fn()
  }
  const hook = renderHook(() => useXtermSession(options))
  await act(async () => {
    await hook.result.current.start()
  })
  const handler = vi.mocked(Terminal).mock.lastCall?.[0]?.linkHandler
  if (!handler) throw new Error('no link handler')
  return handler
}

/** Click a hyperlink and let every answer arrive. */
async function clickLink(url: string): Promise<void> {
  const handler = await startedLinkHandler()
  await act(async () => {
    handler.activate(new MouseEvent('click'), url, {} as IBufferRange)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  useProjectStore.setState({ dockviewApi: DOCKVIEW })
  // xterm's own way of asking; nothing may reach it any more
  vi.stubGlobal('confirm', vi.fn(() => false))
  ;(window as any).api = {
    terminal: {
      create: vi.fn().mockResolvedValue({ success: true, terminalId: 'terminal-1', shellKind: 'posix' }),
      write: vi.fn(),
      kill: vi.fn().mockResolvedValue({ success: true }),
      onClear: vi.fn(() => vi.fn()),
      markClearComplete: vi.fn(),
      confirmHyperlink,
      resolveFileLink
    }
  }
})

describe('the text size', () => {
  it('is the one from Settings before the terminal opens, so the first letters have it', async () => {
    useGlobalSettingsStore.setState({ settings: globalSettings({ terminalPanel: { fontSize: 18 } }) })
    await startedLinkHandler()
    const xterm = vi.mocked(Terminal).mock.results.at(-1)?.value as { options: { fontSize?: number } }
    expect(xterm.options.fontSize).toBe(18)
    useGlobalSettingsStore.setState({ settings: null })
  })
})

describe('a click on a web hyperlink', () => {
  it('asks main, and opens a browser tab once accepted', async () => {
    confirmHyperlink.mockResolvedValue({ status: 'accepted' })
    await clickLink('https://a.test/')
    expect(confirmHyperlink).toHaveBeenCalledWith({ url: 'https://a.test/' })
    expect(window.confirm).not.toHaveBeenCalled()
    expect(openBrowserTabAt).toHaveBeenCalledWith(DOCKVIEW, { kind: 'url', url: 'https://a.test/', source: 'terminalLink' })
    // The tab reports its own failures (openBrowserTabAt)
    expect(errorToast).not.toHaveBeenCalled()
  })

  it('opens nothing on Cancel, and says nothing', async () => {
    confirmHyperlink.mockResolvedValue({ status: 'cancelled' })
    await clickLink('https://a.test/')
    expect(confirmHyperlink).toHaveBeenCalledTimes(1)
    expect(openBrowserTabAt).not.toHaveBeenCalled()
    expect(errorToast).not.toHaveBeenCalled()
  })

  it.each([
    ['refuses it', () => confirmHyperlink.mockResolvedValue({ status: 'refused' })],
    ['does not answer', () => confirmHyperlink.mockRejectedValue(new Error('gone'))]
  ])('opens nothing when main %s, and says so', async (_name, arrange) => {
    arrange()
    await clickLink('https://a.test/')
    expect(openBrowserTabAt).not.toHaveBeenCalled()
    expect(errorToast).toHaveBeenCalledTimes(1)
    expect(errorToast).toHaveBeenCalledWith('Link not opened', expect.any(String))
  })
})

describe('a click on a file:// hyperlink', () => {
  it('opens the file the way of a printed path, at its line', async () => {
    resolveFileLink.mockResolvedValue({ path: '/p/a.ts', line: 12, column: 5 })
    await clickLink('file:///p/a.ts:12:5')
    expect(confirmHyperlink).not.toHaveBeenCalled()
    expect(mayOpen).toHaveBeenCalledWith('/p/a.ts')
    expect(openInPanel).toHaveBeenCalledWith(DOCKVIEW, '/p/a.ts', expect.objectContaining({ params: { initialLine: 12, initialColumn: 5 } }))
  })

  it.each([
    ['host', /another computer/],
    ['invalid', /file address/]
  ])('opens nothing for a %s refusal, and says why', async (refused, message) => {
    resolveFileLink.mockResolvedValue({ refused })
    await clickLink('file://elsewhere/p/a.ts')
    expect(mayOpen).not.toHaveBeenCalled()
    expect(warningToast.mock.calls).toEqual([['Link not opened', expect.stringMatching(message)]])
  })
})

it.each(['javascript:alert(1)', 'vscode://file/p/a.ts', 'mailto:a@b.test', 'not a url'])('%s opens nothing', async (url) => {
  await clickLink(url)
  expect([confirmHyperlink, resolveFileLink, openBrowserTabAt, openInPanel].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0, 0])
  expect(warningToast).toHaveBeenCalledWith('Link not opened', expect.any(String))
})

it('lets xterm offer file:// links, which it drops by default', async () => {
  expect((await startedLinkHandler()).allowNonHttpProtocols).toBe(true)
})
