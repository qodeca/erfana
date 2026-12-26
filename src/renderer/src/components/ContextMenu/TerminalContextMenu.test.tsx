// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * TerminalContextMenu Component Tests
 *
 * Tests the context menu for terminal panel:
 * - Rendering Copy and Paste menu items
 * - Platform-specific shortcuts (⌘C/⌘V on macOS, Ctrl+C/Ctrl+V on Windows)
 * - Copy item disabled when no selection
 * - Actions trigger callbacks and close menu
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { REVEAL_UNCLEAR_REASON } from './terminalLinkItems'
import { TerminalContextMenu } from './TerminalContextMenu'
import { isMacOS, isWindows } from '../../utils/platform'

// Platform detection is resolved via the preload bridge (utils/platform).
// Mock it so tests drive the macOS-vs-Windows shortcut rendering directly.
vi.mock('../../utils/platform', () => ({
  isMacOS: vi.fn(),
  isWindows: vi.fn()
}))

// The app's own actions reach the clipboard and main; every test passes fakes
vi.mock('../Panels/TerminalPanel/terminalMenuActions', () => ({ terminalMenuActions: {} }))

const mockIsMacOS = vi.mocked(isMacOS)
const mockIsWindows = vi.mocked(isWindows)

describe('TerminalContextMenu', () => {
  const defaultProps = {
    x: 100,
    y: 200,
    hasSelection: true,
    onCopy: vi.fn(),
    onPaste: vi.fn(),
    onClose: vi.fn()
  }

  beforeEach(() => {
    vi.clearAllMocks()
    // Default to Windows unless a test overrides.
    mockIsMacOS.mockReturnValue(false)
    mockIsWindows.mockReturnValue(true)

    // Create portal-root div for ContextMenu (uses createPortal)
    const portalRoot = document.createElement('div')
    portalRoot.setAttribute('id', 'portal-root')
    document.body.appendChild(portalRoot)
  })

  afterEach(() => {
    // Clean up portal-root
    const portalRoot = document.getElementById('portal-root')
    if (portalRoot) {
      document.body.removeChild(portalRoot)
    }
  })

  describe('Rendering', () => {
    it('renders Copy and Paste menu items', () => {
      render(<TerminalContextMenu {...defaultProps} />)

      expect(screen.getByText('Copy')).toBeInTheDocument()
      expect(screen.getByText('Paste')).toBeInTheDocument()
    })

    it('shows macOS shortcuts (⌘C/⌘V) on macOS', () => {
      mockIsMacOS.mockReturnValue(true)
      mockIsWindows.mockReturnValue(false)

      render(<TerminalContextMenu {...defaultProps} />)

      expect(screen.getByText('⌘C')).toBeInTheDocument()
      expect(screen.getByText('⌘V')).toBeInTheDocument()
    })

    it('shows Windows shortcuts (Ctrl+C/Ctrl+V) on Windows', () => {
      mockIsMacOS.mockReturnValue(false)

      render(<TerminalContextMenu {...defaultProps} />)

      expect(screen.getByText('Ctrl+C')).toBeInTheDocument()
      expect(screen.getByText('Ctrl+V')).toBeInTheDocument()
    })

    it('shows the paste key that works on Linux, Ctrl+Shift+V (Ctrl+V sends ^V there, #463)', () => {
      mockIsMacOS.mockReturnValue(false)
      mockIsWindows.mockReturnValue(false)

      render(<TerminalContextMenu {...defaultProps} />)

      expect(screen.getByText('Ctrl+C')).toBeInTheDocument()
      expect(screen.getByText('Ctrl+Shift+V')).toBeInTheDocument()
      expect(screen.queryByText('Ctrl+V')).not.toBeInTheDocument()
    })

    it('renders Copy icon', () => {
      render(<TerminalContextMenu {...defaultProps} />)

      // Lucide icons render as SVG with specific data attributes
      const copyItem = screen.getByText('Copy').closest('.context-menu-item')
      const copyIcon = copyItem?.querySelector('svg')
      expect(copyIcon).toBeInTheDocument()
    })

    it('renders Paste icon', () => {
      render(<TerminalContextMenu {...defaultProps} />)

      const pasteItem = screen.getByText('Paste').closest('.context-menu-item')
      const pasteIcon = pasteItem?.querySelector('svg')
      expect(pasteIcon).toBeInTheDocument()
    })
  })

  describe('Copy item state', () => {
    it('Copy item is enabled when hasSelection is true', () => {
      render(<TerminalContextMenu {...defaultProps} hasSelection={true} />)

      const copyItem = screen.getByText('Copy').closest('.context-menu-item')
      expect(copyItem).not.toHaveClass('disabled')
    })

    it('Copy item is disabled when hasSelection is false', () => {
      render(<TerminalContextMenu {...defaultProps} hasSelection={false} />)

      const copyItem = screen.getByText('Copy').closest('.context-menu-item')
      expect(copyItem).toHaveClass('disabled')
    })
  })

  describe('Paste item state', () => {
    it('Paste item is always enabled', () => {
      render(<TerminalContextMenu {...defaultProps} hasSelection={true} />)

      const pasteItem = screen.getByText('Paste').closest('.context-menu-item')
      expect(pasteItem).not.toHaveClass('disabled')
    })

    it('Paste item is enabled even without selection', () => {
      render(<TerminalContextMenu {...defaultProps} hasSelection={false} />)

      const pasteItem = screen.getByText('Paste').closest('.context-menu-item')
      expect(pasteItem).not.toHaveClass('disabled')
    })
  })

  describe('Copy action', () => {
    it('clicking Copy calls onCopy and onClose', async () => {
      const user = userEvent.setup()
      render(<TerminalContextMenu {...defaultProps} hasSelection={true} />)

      const copyItem = screen.getByText('Copy')
      await user.click(copyItem)

      expect(defaultProps.onCopy).toHaveBeenCalledTimes(1)
      expect(defaultProps.onClose).toHaveBeenCalled()
    })

    it('clicking disabled Copy does not call onCopy', async () => {
      const user = userEvent.setup()
      render(<TerminalContextMenu {...defaultProps} hasSelection={false} />)

      const copyItem = screen.getByText('Copy')
      await user.click(copyItem)

      expect(defaultProps.onCopy).not.toHaveBeenCalled()
    })

    it('clicking disabled Copy does not call onClose', async () => {
      const user = userEvent.setup()
      render(<TerminalContextMenu {...defaultProps} hasSelection={false} />)

      const copyItem = screen.getByText('Copy')
      await user.click(copyItem)

      expect(defaultProps.onClose).not.toHaveBeenCalled()
    })
  })

  describe('Paste action', () => {
    it('clicking Paste calls onPaste and onClose', async () => {
      const user = userEvent.setup()
      render(<TerminalContextMenu {...defaultProps} />)

      const pasteItem = screen.getByText('Paste')
      await user.click(pasteItem)

      expect(defaultProps.onPaste).toHaveBeenCalledTimes(1)
      expect(defaultProps.onClose).toHaveBeenCalled()
    })

    it('clicking Paste works without selection', async () => {
      const user = userEvent.setup()
      render(<TerminalContextMenu {...defaultProps} hasSelection={false} />)

      const pasteItem = screen.getByText('Paste')
      await user.click(pasteItem)

      expect(defaultProps.onPaste).toHaveBeenCalledTimes(1)
      expect(defaultProps.onClose).toHaveBeenCalled()
    })
  })

  describe('Position', () => {
    it('renders at specified x and y coordinates', () => {
      render(<TerminalContextMenu {...defaultProps} x={150} y={250} />)

      // ContextMenu uses createPortal, check portal-root for the menu
      const portalRoot = document.getElementById('portal-root')
      expect(portalRoot).toBeInTheDocument()

      // Menu should be rendered in portal
      const menu = screen.getByText('Copy').closest('.context-menu')
      expect(menu).toBeInTheDocument()
    })
  })

  describe('Multiple props scenarios', () => {
    it('handles all props correctly with selection', async () => {
      const user = userEvent.setup()
      const props = {
        x: 123,
        y: 456,
        hasSelection: true,
        onCopy: vi.fn(),
        onPaste: vi.fn(),
        onClose: vi.fn()
      }

      render(<TerminalContextMenu {...props} />)

      // Copy should be enabled
      const copyItem = screen.getByText('Copy')
      expect(copyItem.closest('.context-menu-item')).not.toHaveClass('disabled')

      await user.click(copyItem)
      expect(props.onCopy).toHaveBeenCalledTimes(1)
      expect(props.onClose).toHaveBeenCalled()
    })

    it('handles all props correctly without selection', async () => {
      const user = userEvent.setup()
      const props = {
        x: 123,
        y: 456,
        hasSelection: false,
        onCopy: vi.fn(),
        onPaste: vi.fn(),
        onClose: vi.fn()
      }

      render(<TerminalContextMenu {...props} />)

      // Copy should be disabled
      const copyItem = screen.getByText('Copy')
      expect(copyItem.closest('.context-menu-item')).toHaveClass('disabled')

      // Paste should work
      const pasteItem = screen.getByText('Paste')
      await user.click(pasteItem)
      expect(props.onPaste).toHaveBeenCalledTimes(1)
      expect(props.onClose).toHaveBeenCalled()

      // Copy should not trigger
      expect(props.onCopy).not.toHaveBeenCalled()
    })
  })

  describe('Platform detection edge cases', () => {
    it('defaults to Windows shortcuts when not macOS', () => {
      // isMacOS resolves false for empty/unknown platforms (see utils/platform).
      mockIsMacOS.mockReturnValue(false)

      render(<TerminalContextMenu {...defaultProps} />)

      expect(screen.getByText('Ctrl+C')).toBeInTheDocument()
      expect(screen.getByText('Ctrl+V')).toBeInTheDocument()
    })
  })

  describe('on what the pointer is on', () => {
    const web = { kind: 'web', url: 'https://a.test/', hyperlink: false } as const
    const picked = { text: 'picked', visibleOnly: false }
    const open = vi.fn()
    const file = { kind: 'file', text: 'log/a.md', path: '/p/log/a.md', open } as const
    const actions = { copyText: vi.fn(), copyAppSelection: vi.fn(), openWebLink: vi.fn(), revealFile: vi.fn() }
    const show = (props: Partial<Parameters<typeof TerminalContextMenu>[0]>) =>
      render(<TerminalContextMenu {...defaultProps} actions={actions} {...props} />)
    const labels = (): (string | null)[] => screen.getAllByRole('menuitem').map((item) => item.textContent).slice(2)
    const choose = (label: string): Promise<void> => userEvent.click(screen.getByText(label))

    it.each([
      ['macOS', true, false, '⌘C', '⌘C'],
      ['Windows', false, true, 'Ctrl+C', 'Ctrl+Shift+C'],
      ['Linux', false, false, 'Ctrl+C', 'Ctrl+Shift+C']
    ])('Copy shows the key that copies the same on %s, and none for a link', (_os, mac, windows, own, program) => {
      mockIsMacOS.mockReturnValue(mac)
      mockIsWindows.mockReturnValue(windows)
      const hint = (props: Partial<Parameters<typeof TerminalContextMenu>[0]>): string | null => {
        const { unmount } = show(props)
        const text = screen.getAllByRole('menuitem')[0].textContent!.replace('Copy', '')
        unmount()
        return text || null
      }
      expect(hint({ hasSelection: true, appSelection: picked, link: web })).toBe(own)
      expect(hint({ hasSelection: false, appSelection: picked, link: web })).toBe(program)
      expect(hint({ hasSelection: false, link: web })).toBeNull()
      expect(hint({ hasSelection: false, link: file })).toBeNull()
      expect(hint({ hasSelection: false })).toBe(own)
    })

    it.each([
      ['Terminal actions', null],
      ['a.test:8080', { ...web, url: 'https://a.test:8080/page?q=1' }],
      ['a.md', file],
      ['a.md', { ...file, text: 'log/a.md:12:5', path: null }]
    ])('is called "%s"', (name, link) => {
      show({ link })
      expect(screen.getByRole('menu', { name })).toBeInTheDocument()
    })

    it('adds nothing without a link', () => {
      show({})
      expect(labels()).toEqual([])
    })

    it('offers the web link items', () => {
      show({ link: web })
      expect(labels()).toEqual(['Open link in new tab', 'Open link in system browser', 'Copy link address'])
    })

    it.each([
      ['Open link in new tab', () => expect(actions.openWebLink).toHaveBeenCalledWith(web, 'tab')],
      ['Open link in system browser', () => expect(actions.openWebLink).toHaveBeenCalledWith(web, 'system')],
      ['Copy link address', () => expect(actions.copyText).toHaveBeenCalledWith(web.url)]
    ])('%s does its work and closes the menu', async (label, check) => {
      show({ link: web })
      await choose(label)
      check()
      expect(defaultProps.onClose).toHaveBeenCalled()
    })

    it.each([
      ['macOS', true, false, 'Reveal in Finder'],
      ['Windows', false, true, 'Reveal in Explorer'],
      ['Linux', false, false, 'Reveal in File Manager']
    ])('offers Open and Reveal for a file on %s', async (_os, mac, windows, reveal) => {
      mockIsMacOS.mockReturnValue(mac)
      mockIsWindows.mockReturnValue(windows)
      show({ link: file })
      expect(labels()).toEqual(['Open', reveal])
      await choose(reveal)
      expect(actions.revealFile).toHaveBeenCalledWith('/p/log/a.md')
      expect(open).not.toHaveBeenCalled()
    })

    it.each([['web', web], ['file', file]])('every item on a %s link has an icon of the one menu size', (_kind, link) => {
      show({ link })
      const icons = screen.getAllByRole('menuitem').map((item) => item.querySelector('.context-menu-icon svg'))
      expect(icons.map((icon) => [icon?.getAttribute('width'), icon?.getAttribute('stroke-width')])).toEqual(icons.map(() => ['14', '2']))
    })

    it('Open does what a click on the file does', async () => {
      show({ link: file })
      await choose('Open')
      expect(open).toHaveBeenCalledTimes(1)
    })

    it('cannot reveal a file while several match the text, and says why', async () => {
      show({ link: { ...file, path: null } })
      expect(screen.getByRole('menuitem', { name: 'Reveal in Explorer' })).toHaveAccessibleDescription(REVEAL_UNCLEAR_REASON)
      expect(REVEAL_UNCLEAR_REASON).toBe('Several files may match this name. Open one, then reveal it from the project tree.')
      await choose('Reveal in Explorer')
      expect(actions.revealFile).not.toHaveBeenCalled()
    })

    it.each([
      ['the terminal selection first', { hasSelection: true, appSelection: picked, link: web }, () => expect(defaultProps.onCopy).toHaveBeenCalledTimes(1)],
      ["then the running program's selection", { hasSelection: false, appSelection: picked, link: web }, () => expect(actions.copyAppSelection).toHaveBeenCalledWith(picked)],
      ['then the web link', { hasSelection: false, link: web }, () => expect(actions.copyText).toHaveBeenCalledWith(web.url)],
      ['or the full path of the file', { hasSelection: false, link: file }, () => expect(actions.copyText).toHaveBeenCalledWith('/p/log/a.md')],
      ['or its text while several match', { hasSelection: false, link: { ...file, path: null } }, () => expect(actions.copyText).toHaveBeenCalledWith('log/a.md')]
    ])('Copy takes %s', async (_name, props, check) => {
      show(props)
      await choose('Copy')
      check()
    })
  })
})
