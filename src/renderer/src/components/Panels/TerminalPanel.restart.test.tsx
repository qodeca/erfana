// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * TerminalPanel "Restart terminal" confirmation (lens review [25]).
 *
 * Restart kills the PTY and whatever runs in it, so it asks first while the
 * terminal looks busy and restarts straight away while it is idle. Mocks are
 * the same as TerminalPanel.tooltips.test.tsx, plus the real DialogProvider +
 * DialogManager so the actual ConfirmDialog renders.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Terminal } from '@xterm/xterm'
import { TEST_IDS } from '../../constants/testids'
import { DialogProvider } from '../Dialog/DialogContext'
import { DialogManager } from '../Dialog/DialogManager'
import { useTerminalStore } from '../../stores/useTerminalStore'
import { useClaudeStatusStore } from '../../stores/useClaudeStatusStore'
import type { TerminalBridge } from '../../../../shared/ipc/terminal-schema'
import { gatewayBridgeMock, type BridgeMock } from '../../test-utils/gatewayBridgeMock'

const terminalMock = (): BridgeMock<TerminalBridge> => gatewayBridgeMock('terminal')

const TERMINAL_ID = 'test-terminal-1'

const mockXtermInstance = {
  cols: 80,
  rows: 24,
  buffer: { active: { viewportY: 0, baseY: 0 } },
  parser: { registerCsiHandler: vi.fn().mockReturnValue({ dispose: vi.fn() }) },
  open: vi.fn(),
  loadAddon: vi.fn(),
  dispose: vi.fn(),
  write: vi.fn(),
  clear: vi.fn(),
  focus: vi.fn(),
  scrollToBottom: vi.fn(),
  onData: vi.fn().mockReturnValue({ dispose: vi.fn() }),
  attachCustomKeyEventHandler: vi.fn(),
  options: {},
  attachCustomWheelEventHandler: vi.fn(),
  hasSelection: vi.fn().mockReturnValue(false),
  getSelection: vi.fn().mockReturnValue(''),
  clearSelection: vi.fn(),
  onSelectionChange: vi.fn().mockReturnValue({ dispose: vi.fn() }),
  paste: vi.fn()
}

vi.mock('@xterm/xterm', () => ({
  Terminal: vi.fn().mockImplementation(function () { return mockXtermInstance })
}))

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: vi.fn().mockImplementation(function () { return ({ fit: vi.fn(), proposeDimensions: vi.fn(() => ({ cols: 80, rows: 24 })) }) })
}))

vi.mock('@xterm/addon-web-links', () => ({
  WebLinksAddon: vi.fn().mockImplementation(function () { return ({}) })
}))

vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: vi.fn().mockImplementation(function () { return ({ onContextLoss: vi.fn(), dispose: vi.fn() }) })
}))

vi.mock('../../utils/domUtils', () => ({
  isElementVisible: vi.fn().mockReturnValue(true)
}))

function installApi(): void {
  ;(window as any).api = {
    terminal: {
      isAvailable: vi.fn().mockResolvedValue({ success: true, available: true }),
      create: vi.fn().mockResolvedValue({ success: true, terminalId: TERMINAL_ID, shellKind: 'posix' }),
      write: vi.fn(),
      resize: vi.fn(),
      kill: vi.fn().mockResolvedValue({ success: true }),
      onData: vi.fn().mockReturnValue(vi.fn()),
      onExit: vi.fn().mockReturnValue(vi.fn()),
      onError: vi.fn().mockReturnValue(vi.fn()),
      onClear: vi.fn().mockReturnValue(vi.fn()),
      markClearComplete: vi.fn(),
      ackOutput: vi.fn()
    },
    file: {
      getProjectPath: vi.fn().mockResolvedValue('/test/project'),
      onProjectChanged: vi.fn().mockReturnValue(vi.fn())
    },
    utils: {
      getPathForFile: vi.fn(),
      getPlatform: vi.fn().mockReturnValue('darwin')
    },
    screenshot: {
      getDisplays: vi.fn().mockResolvedValue({ displays: [] }),
      enumerateWindows: vi
        .fn()
        .mockResolvedValue({ sources: [], truncated: false, availability: 'native-picker' }),
      capture: vi.fn().mockResolvedValue({ success: true, filePath: '/tmp/screenshot.png' }),
      getCapabilities: vi.fn().mockResolvedValue({
        supported: true,
        hasNativeWindowPicker: true,
        areaCaptureMode: 'native'
      })
    }
  }
}

/** Render the panel inside the real dialog system and wait for its PTY. */
async function renderPanel(): Promise<void> {
  const { TerminalPanel } = await import('./TerminalPanel')
  render(
    <DialogProvider>
      <TerminalPanel {...({} as any)} />
      <DialogManager />
    </DialogProvider>
  )
  await waitFor(() => expect(terminalMock().create).toHaveBeenCalled())
}

/** The user typed in the terminal and it is still producing output. */
function makeTerminalBusy(): void {
  const store = useTerminalStore.getState()
  store.markUserInput(TERMINAL_ID)
  store.markActivity(TERMINAL_ID)
}

/** The status bar shows Claude Code in this terminal. */
function showClaudeRunning(): void {
  useClaudeStatusStore.getState().setSnapshot({
    terminalId: TERMINAL_ID,
    snapshot: {
      terminalId: TERMINAL_ID,
      modelId: 'claude-opus-4-8',
      friendlyName: 'Opus 4.8',
      windowSize: 200000,
      usedTokens: 1000,
      percent: 1,
      level: 'green',
      tooltip: '1k / 200k',
      inferred: false
    }
  })
}

describe('TerminalPanel restart confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    installApi()
    useTerminalStore.setState({ activityById: new Map(), userInputById: new Map() })
    useClaudeStatusStore.getState().reset()
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
  })

  afterEach(() => {
    document.getElementById('portal-root')?.remove()
  })

  it('restarts an idle terminal without asking', async () => {
    const user = userEvent.setup()
    await renderPanel()

    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))

    await waitFor(() => expect(terminalMock().kill).toHaveBeenCalledWith(TERMINAL_ID))
    expect(screen.queryByTestId(TEST_IDS.DIALOG_CONFIRM)).not.toBeInTheDocument()
  })

  it('asks first while the terminal is busy, with focus on Cancel', async () => {
    const user = userEvent.setup()
    await renderPanel()
    makeTerminalBusy()

    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))

    expect(await screen.findByTestId(TEST_IDS.DIALOG_CONFIRM)).toBeInTheDocument()
    expect(screen.getByTestId(TEST_IDS.DIALOG_TITLE)).toHaveTextContent('Restart terminal?')
    // Danger prompt: the destructive button is red and does not hold focus.
    expect(screen.getByTestId(TEST_IDS.DIALOG_BTN_CONFIRM)).toHaveClass('dialog-btn-danger')
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId(TEST_IDS.DIALOG_BTN_CANCEL))
    )
    expect(terminalMock().kill).not.toHaveBeenCalled()
  })

  it('asks while Claude Code runs in the terminal, even with no recent output', async () => {
    const user = userEvent.setup()
    await renderPanel()
    showClaudeRunning()

    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))

    expect(await screen.findByTestId(TEST_IDS.DIALOG_CONFIRM_MESSAGE)).toHaveTextContent(
      /Claude Code is running/
    )
    expect(terminalMock().kill).not.toHaveBeenCalled()
  })

  it('keeps the terminal when the user cancels', async () => {
    const user = userEvent.setup()
    await renderPanel()
    makeTerminalBusy()

    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))
    await user.click(await screen.findByTestId(TEST_IDS.DIALOG_BTN_CANCEL))

    await waitFor(() =>
      expect(screen.queryByTestId(TEST_IDS.DIALOG_CONFIRM)).not.toBeInTheDocument()
    )
    expect(terminalMock().kill).not.toHaveBeenCalled()
    expect(terminalMock().create).toHaveBeenCalledTimes(1)
  })

  it('opens one prompt for a double click on Restart', async () => {
    const user = userEvent.setup()
    await renderPanel()
    makeTerminalBusy()

    const restart = screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART)
    await user.click(restart)
    await screen.findByTestId(TEST_IDS.DIALOG_CONFIRM)
    // jsdom does no hit-testing, so this click reaches the button even though
    // the dialog backdrop covers it in the app – the latch is what stops it.
    await user.click(restart)

    expect(screen.getAllByTestId(TEST_IDS.DIALOG_CONFIRM)).toHaveLength(1)
  })

  it('shows that it is checking while main looks for a running program, then asks (#382)', async () => {
    const user = userEvent.setup()
    let answer: (activity: { success: true; busy: boolean }) => void = () => {}
    ;(window as any).api.terminal.getActivity = vi.fn(() => new Promise((resolve) => { answer = resolve }))
    await renderPanel()

    const restart = screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART)
    expect(restart).not.toHaveAttribute('aria-busy')
    await user.click(restart)
    await waitFor(() => expect(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART)).toHaveAttribute('aria-busy', 'true'))
    expect(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART)).toHaveAccessibleName('Checking terminal, please wait')
    expect(terminalMock().kill).not.toHaveBeenCalled()

    act(() => answer({ success: true, busy: true }))
    expect(await screen.findByTestId(TEST_IDS.DIALOG_CONFIRM)).toBeInTheDocument()
    expect(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART)).not.toHaveAttribute('aria-busy')
  })

  it('looks once and restarts once for two clicks during the look', async () => {
    // The busy button takes no mouse click; the check is off so that the second one still reaches it, as a key press would.
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    let answer: (activity: { success: true; busy: boolean }) => void = () => {}
    const getActivity = vi.fn(() => new Promise((resolve) => { answer = resolve }))
    ;(window as any).api.terminal.getActivity = getActivity
    await renderPanel()

    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))
    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))
    act(() => answer({ success: true, busy: false }))

    await waitFor(() => expect(terminalMock().create).toHaveBeenCalledTimes(2))
    expect(getActivity).toHaveBeenCalledTimes(1)
    expect(terminalMock().kill).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId(TEST_IDS.DIALOG_CONFIRM)).not.toBeInTheDocument()
    expect(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART)).not.toHaveAttribute('aria-busy')
  })

  it('asks when the terminal became busy during the look that found nothing', async () => {
    const user = userEvent.setup()
    let answer: (activity: { success: true; busy: boolean }) => void = () => {}
    ;(window as any).api.terminal.getActivity = vi.fn(() => new Promise((resolve) => { answer = resolve }))
    await renderPanel()

    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))
    makeTerminalBusy()
    act(() => answer({ success: true, busy: false }))

    expect(await screen.findByTestId(TEST_IDS.DIALOG_CONFIRM)).toBeInTheDocument()
    expect(terminalMock().kill).not.toHaveBeenCalled()
  })

  it('says that the shell ended, and then restarts without asking', async () => {
    const user = userEvent.setup()
    // An instance of its own: an ended one stays ended, and the others share theirs
    const xterm = { ...mockXtermInstance, options: {}, write: vi.fn() }
    vi.mocked(Terminal).mockImplementationOnce(function () { return xterm as unknown as Terminal })
    await renderPanel()
    makeTerminalBusy()
    showClaudeRunning()
    await waitFor(() => expect(terminalMock().onExit).toHaveBeenCalled())

    const exited = terminalMock().onExit.mock.lastCall?.[0] as (data: { terminalId: string; exitCode: number }) => void
    act(() => exited({ terminalId: TERMINAL_ID, exitCode: 0 }))
    expect(xterm.write).toHaveBeenCalledWith(expect.stringContaining('The shell ended.'))

    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))
    await waitFor(() => expect(terminalMock().create).toHaveBeenCalledTimes(2))
    expect(screen.queryByTestId(TEST_IDS.DIALOG_CONFIRM)).not.toBeInTheDocument()
  })

  it('restarts once the user confirms', async () => {
    const user = userEvent.setup()
    await renderPanel()
    makeTerminalBusy()

    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))
    await user.click(await screen.findByTestId(TEST_IDS.DIALOG_BTN_CONFIRM))

    await waitFor(() => expect(terminalMock().kill).toHaveBeenCalledWith(TERMINAL_ID))
  })
})

describe('TerminalPanel shell kind in the terminal store', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    installApi()
    useTerminalStore.setState({
      activityById: new Map(),
      userInputById: new Map(),
      activeTerminalId: null,
      activeShellKind: null
    })
    useClaudeStatusStore.getState().reset()
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
  })

  afterEach(() => {
    document.getElementById('portal-root')?.remove()
  })

  it('follows the shell kind of each created terminal and clears it on unmount', async () => {
    const user = userEvent.setup()
    terminalMock().create
      .mockResolvedValueOnce({ success: true, terminalId: TERMINAL_ID, shellKind: 'cmd' })
      .mockResolvedValueOnce({ success: true, terminalId: 'test-terminal-2', shellKind: 'powershell' })
    const { TerminalPanel } = await import('./TerminalPanel')
    const { unmount } = render(
      <DialogProvider>
        <TerminalPanel {...({} as any)} />
        <DialogManager />
      </DialogProvider>
    )
    await waitFor(() => expect(useTerminalStore.getState().activeShellKind).toBe('cmd'))
    expect(useTerminalStore.getState().activeTerminalId).toBe(TERMINAL_ID)

    await user.click(screen.getByTestId(TEST_IDS.TERMINAL_BTN_RESTART))

    await waitFor(() => expect(useTerminalStore.getState().activeShellKind).toBe('powershell'))
    expect(useTerminalStore.getState().activeTerminalId).toBe('test-terminal-2')

    unmount()
    expect(useTerminalStore.getState().activeShellKind).toBeNull()
    expect(useTerminalStore.getState().activeTerminalId).toBeNull()
  })
})

