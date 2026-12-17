// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * TerminalPanel toolbar tooltips per platform (#143): the maximize button's
 * shortcut hint shows ⇧⌘M on macOS and Ctrl+Shift+M on Windows and Linux.
 * Since #530 (audit A10) every header button is named and its description is
 * the app tooltip, shown on keyboard focus too – never a native `title`.
 *
 * Mocks are the same as TerminalPanel.flickering.test.tsx; the platform comes
 * from the preload bridge (`window.api.utils.getPlatform`).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { TEST_IDS } from '../../constants/testids'
import type { ISplitviewPanelProps } from 'dockview'

// TerminalPanel ignores its dockview props, so an empty object stands in for them.
const PANEL_PROPS = {} as ISplitviewPanelProps

// Mock xterm with dimension tracking
const mockXtermInstance = {
  cols: 80,
  rows: 24,
  buffer: {
    active: {
      viewportY: 0,
      baseY: 0
    }
  },
  parser: {
    registerCsiHandler: vi.fn().mockReturnValue({ dispose: vi.fn() })
  },
  constructor: vi.fn(),
  open: vi.fn(),
  loadAddon: vi.fn(),
  dispose: vi.fn(),
  write: vi.fn(),
  clear: vi.fn(),
  onData: vi.fn().mockReturnValue({ dispose: vi.fn() }),
  attachCustomKeyEventHandler: vi.fn(),
  attachCustomWheelEventHandler: vi.fn(),
  hasSelection: vi.fn().mockReturnValue(false),
  getSelection: vi.fn().mockReturnValue(''),
  clearSelection: vi.fn(),
  onSelectionChange: vi.fn().mockReturnValue({ dispose: vi.fn() }),
  paste: vi.fn()
}

vi.mock('@xterm/xterm', () => {
  return {
    Terminal: vi.fn().mockImplementation(function (opts) {
      mockXtermInstance.constructor(opts)
      return mockXtermInstance
    })
  }
})

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: vi.fn().mockImplementation(function () { return ({
    fit: vi.fn(), proposeDimensions: vi.fn(() => ({ cols: 80, rows: 24 }))
  }) })
}))

vi.mock('@xterm/addon-web-links', () => ({
  WebLinksAddon: vi.fn().mockImplementation(function () { return ({}) })
}))

// Mock WebGL addon with context loss tracking
const mockWebglAddon = {
  onContextLoss: vi.fn(),
  dispose: vi.fn()
}

vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: vi.fn().mockImplementation(function () { return mockWebglAddon })
}))

vi.mock('../../utils/domUtils', () => ({
  isElementVisible: vi.fn().mockReturnValue(true)
}))

function installApi(platform: NodeJS.Platform): void {
  ;(window as any).api = {
    terminal: {
      isAvailable: vi.fn().mockResolvedValue({ success: true, available: true }),
      create: vi.fn().mockResolvedValue({
        success: true,
        terminalId: 'test-terminal-1',
        shellKind: 'posix'
      }),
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
      getPlatform: vi.fn().mockReturnValue(platform)
    },
    screenshot: {
      getDisplays: vi.fn().mockResolvedValue({ displays: [] }),
      enumerateWindows: vi.fn().mockResolvedValue({ sources: [], truncated: false, availability: 'native-picker' }),
      capture: vi.fn().mockResolvedValue({ success: true, filePath: '/tmp/screenshot.png' }),
      getCapabilities: vi.fn().mockResolvedValue({
        supported: true,
        hasNativeWindowPicker: true,
        areaCaptureMode: 'native'
      })
    }
  }
}

describe('TerminalPanel toolbar tooltips (#143)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows Ctrl+Shift+M, not ⌘, on the maximize button on Windows', async () => {
    installApi('win32')
    const { TerminalPanel } = await import('./TerminalPanel')
    render(<TerminalPanel {...PANEL_PROPS} />)

    const expand = await screen.findByTestId(TEST_IDS.TERMINAL_BTN_EXPAND)
    expect(expand).toHaveAttribute('data-tip', 'Maximize terminal (Ctrl+Shift+M)')
    expect(expand.getAttribute('data-tip')).not.toMatch(/[⌘⌥⇧⌃]|Cmd/)
  })

  it('keeps the macOS glyphs on macOS', async () => {
    installApi('darwin')
    const { TerminalPanel } = await import('./TerminalPanel')
    render(<TerminalPanel {...PANEL_PROPS} />)

    const expand = await screen.findByTestId(TEST_IDS.TERMINAL_BTN_EXPAND)
    expect(expand).toHaveAttribute('data-tip', 'Maximize terminal (⇧⌘M)')
  })

  describe('the app tooltip instead of a native title (#530, audit A10)', () => {
    let portalRoot: HTMLElement
    beforeEach(() => {
      portalRoot = document.createElement('div')
      portalRoot.id = 'portal-root'
      document.body.appendChild(portalRoot)
      return () => portalRoot.remove()
    })

    it('names every header button and describes it with data-tip, never title', async () => {
      installApi('darwin')
      const { TerminalPanel } = await import('./TerminalPanel')
      render(<TerminalPanel {...PANEL_PROPS} />)

      await screen.findByTestId(TEST_IDS.TERMINAL_BTN_RESTART)
      const header = screen.getByTestId(TEST_IDS.TERMINAL_PANEL).querySelector<HTMLElement>('.sidebar-panel-header')
      if (header === null) throw new Error('no terminal header')
      const buttons = within(header).getAllByRole('button')
      expect(buttons.length).toBeGreaterThanOrEqual(4)
      for (const button of buttons) {
        expect(button).toHaveAccessibleName()
        expect(button).not.toHaveAttribute('title')
        expect(button.getAttribute('data-tip')).toBeTruthy()
      }
      // The three the audit found unnamed in the old toolbar.
      expect(screen.getByRole('button', { name: 'Scroll to bottom' })).toHaveAttribute('data-tip', 'Scroll to bottom')
      expect(screen.getByRole('button', { name: 'Restart terminal' })).toHaveAttribute('data-tip', 'Restart terminal')
      expect(screen.getByRole('button', { name: 'Lock scroll to bottom' })).toHaveAttribute('data-tip', 'Lock scroll to bottom')
    })

    it('shows the tooltip on keyboard focus (#fix-terminal-tip)', async () => {
      installApi('darwin')
      const { TerminalPanel } = await import('./TerminalPanel')
      render(<TerminalPanel {...PANEL_PROPS} />)

      const restart = await screen.findByRole('button', { name: 'Restart terminal' })
      act(() => restart.focus())
      const tip = screen.getByRole('tooltip')
      expect(tip).toHaveTextContent('Restart terminal')
      expect(portalRoot).toContainElement(tip)
      // Its words are the name already, so nothing is read twice.
      expect(restart).not.toHaveAttribute('aria-description')
    })

    it('describes Maximize with its shortcut, which its name does not say', async () => {
      installApi('darwin')
      const { TerminalPanel } = await import('./TerminalPanel')
      render(<TerminalPanel {...PANEL_PROPS} />)

      const expand = await screen.findByTestId(TEST_IDS.TERMINAL_BTN_EXPAND)
      expect(expand).toHaveAccessibleDescription('Maximize terminal (⇧⌘M)')
    })
  })
})
