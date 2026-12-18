// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * ImportToolsSection (#250): PDF and images built in, LibreOffice found /
 * missing / unsafe, per-platform install hint, "Check again". The results of
 * Copy and Check again are toasts T9–T14 (#530, A28), not a line under the
 * buttons.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ImportToolsSection } from './ImportToolsSection'
import { useDocumentImportStore } from '../../../stores/useDocumentImportStore'
import { useSettingsStore } from '../../../stores/useSettingsStore'
import { TEST_IDS } from '../../../constants/testids'
import { DOCUMENT_IMPORT } from '../../../../../shared/constants'
import type { ImportToolStatusResponse, ToolState, UnsafeTool } from '../../../../../shared/ipc/import-schema'
import { untrustedToolMessage } from '../../../../../shared/errors'

const mockLogger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }))
vi.mock('../../../utils/logger', () => ({ logger: mockLogger }))
const mockWriteText = vi.hoisted(() => vi.fn(async (_text: string) => true))
vi.mock('../../../services/textClipboard', () => ({ textClipboard: { writeText: mockWriteText } }))
const mockShowToast = vi.hoisted(() => vi.fn())
vi.mock('../../Toast/toastService', () => ({ showGlobalToast: mockShowToast }))

const mockToolStatus = vi.fn<(request: { recheck: boolean }) => Promise<ImportToolStatusResponse>>()
const mockOpenExternal = vi.fn(async (_url: string) => undefined)
const mockGetPlatform = vi.fn(() => 'darwin')

function ok(libreOffice: ToolState, throttled = false, unsafe: UnsafeTool = null): ImportToolStatusResponse {
  return { success: true, libreOffice, unsafe, extensions: ['pdf'], throttled }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockGetPlatform.mockReturnValue('darwin')
  ;(window as unknown as { api: unknown }).api = {
    utils: { getPlatform: () => mockGetPlatform() },
    import: { toolStatus: (r: { recheck: boolean }) => mockToolStatus(r) }
  }
  Object.defineProperty(window, 'electron', {
    value: { shell: { openExternal: (url: string) => mockOpenExternal(url) } },
    writable: true,
    configurable: true
  })
  useDocumentImportStore.setState({
    hasLibreOffice: false,
    libreOfficeState: null,
    libreOfficeUnsafe: null,
    toolStatusKnown: false,
    isCheckingTools: false,
    toolCheckOutcome: 'idle',
    documentExtensions: []
  })
})

function row(format: string): HTMLElement {
  const rows = screen.getAllByTestId(TEST_IDS.SETTINGS_IMPORT_TOOL_STATUS)
  const found = rows.find((r) => r.dataset.format === format)
  if (!found) throw new Error(`no row for ${format}`)
  return found
}

/** The design's toast table (spec § Every message that becomes a toast). */
const T9 = { type: 'success', title: 'Copied', message: '' }
const T10 = { type: 'success', title: 'Check complete', message: 'LibreOffice found.' }
const T11 = { type: 'warning', title: 'Check complete', message: 'LibreOffice not found.' }
const T12 = { type: 'warning', title: 'Check complete', message: 'LibreOffice found in an unsafe location.' }
const T13 = { type: 'info', title: 'Checked a moment ago', message: 'Try again in a few seconds.' }
const T14 = { type: 'error', title: 'Could not check for LibreOffice', message: 'Try again.' }

async function renderWith(libreOffice: ToolState): Promise<void> {
  mockToolStatus.mockResolvedValue(ok(libreOffice))
  render(<ImportToolsSection />)
  await waitFor(() => expect(row('office').dataset.state).not.toBe('checking'))
}

describe('ImportToolsSection', () => {
  it('reads the cached status on mount, without re-probing', async () => {
    await renderWith('found')

    expect(mockToolStatus).toHaveBeenCalledTimes(1)
    expect(mockToolStatus).toHaveBeenCalledWith({ recheck: false })
    // The silent read reports nothing.
    expect(mockShowToast).not.toHaveBeenCalled()
  })

  it('shows "Checking…" until the first result arrives', () => {
    mockToolStatus.mockReturnValue(new Promise(() => {}))
    render(<ImportToolsSection />)

    expect(row('office').dataset.state).toBe('checking')
    expect(within(row('office')).getByText('Checking…')).toBeInTheDocument()
    expect(within(row('pdf')).getByText('Ready – built in')).toBeInTheDocument()
  })

  it.each([
    ['found', 'ready', 'Ready – LibreOffice found'],
    ['missing', 'missing', 'LibreOffice not found'],
    ['unsafe', 'unsafe', 'LibreOffice found in an unsafe location']
  ] as const)('LibreOffice %s → office row %s, in words, not colour alone', async (lo, officeState, text) => {
    await renderWith(lo)

    expect(row('pdf').dataset.state).toBe('ready')
    expect(row('images').dataset.state).toBe('ready')
    expect(within(row('images')).getByText('Ready – built in')).toBeInTheDocument()
    expect(row('office').dataset.state).toBe(officeState)
    expect(within(row('office')).getByText(text)).toBeInTheDocument()

    // The install hint appears only under a missing LibreOffice; the unsafe hint only under unsafe.
    expect(within(row('office')).queryByText(/Homebrew/) !== null).toBe(lo === 'missing')
    expect(within(row('office')).queryByText(/Erfana will not run it/) !== null).toBe(lo === 'unsafe')
    expect(within(row('images')).queryByText(/Homebrew/)).toBeNull()
  })

  it.each([
    ['soffice', 'project', 'soffice is in the open project. Remove that folder from PATH'],
    ['soffice', 'ambiguous', 'soffice has copies in more than one PATH folder'],
    ['libreoffice', 'unresolvable', 'libreoffice could not be checked, because its real location cannot be resolved'],
    ['which', 'network', 'the which program LiteParse uses to find LibreOffice would be looked up on a network share']
  ] as const)('the unsafe hint names %s, the %s reason and its fix – the same words main uses', async (tool, reason, words) => {
    mockToolStatus.mockResolvedValue(ok('unsafe', false, { tool, reason }))
    render(<ImportToolsSection />)
    await waitFor(() => expect(row('office').dataset.state).toBe('unsafe'))

    const hint = within(row('office')).getByText(new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    expect(hint).toHaveTextContent(untrustedToolMessage(tool, reason))
    expect(hint).toHaveAttribute('data-reason', reason)
    // Never a path.
    expect(hint.textContent).not.toMatch(/[\\/]/)
  })

  it('falls back to the general unsafe hint when no reason arrived', async () => {
    await renderWith('unsafe')
    expect(within(row('office')).getByText(/temporary folder or a network share/)).toBeInTheDocument()
  })

  it('lists every extension in the image and office rows', async () => {
    await renderWith('missing')

    for (const ext of DOCUMENT_IMPORT.LIBREOFFICE_EXTENSIONS) {
      expect(within(row('office')).getByText(new RegExp(`\\.${ext}\\b`))).toBeInTheDocument()
    }
    for (const ext of DOCUMENT_IMPORT.IMAGE_EXTENSIONS) {
      expect(within(row('images')).getByText(new RegExp(`\\.${ext}\\b`))).toBeInTheDocument()
    }
  })

  it('macOS: shows the Homebrew command for a missing LibreOffice', async () => {
    await renderWith('missing')

    expect(within(row('office')).getByText('brew install --cask libreoffice')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Download/ })).not.toBeInTheDocument()
  })

  it('Windows: offers a download button that goes through shell:openExternal', async () => {
    mockGetPlatform.mockReturnValue('win32')
    await renderWith('missing')

    expect(screen.queryByText(/brew install/)).not.toBeInTheDocument()
    await userEvent.click(within(row('office')).getByRole('button', { name: 'Download LibreOffice' }))

    expect(mockOpenExternal).toHaveBeenCalledWith(DOCUMENT_IMPORT.LIBREOFFICE_DOWNLOAD_URL)
  })

  it('Windows: a refused URL is logged, not thrown', async () => {
    mockGetPlatform.mockReturnValue('win32')
    mockOpenExternal.mockRejectedValueOnce(new Error('refused'))
    await renderWith('missing')

    await userEvent.click(screen.getByRole('button', { name: 'Download LibreOffice' }))

    await waitFor(() => expect(mockLogger.error).toHaveBeenCalled())
  })

  it('Linux: a generic package-manager hint, no command and no link', async () => {
    mockGetPlatform.mockReturnValue('linux')
    await renderWith('missing')

    expect(within(row('office')).getByText(/package manager/)).toBeInTheDocument()
    expect(screen.queryByText(/brew install/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Download/ })).not.toBeInTheDocument()
  })

  it('Check again re-runs detection and updates the rows without a restart', async () => {
    await renderWith('missing')
    mockToolStatus.mockResolvedValueOnce(ok('found'))

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))

    await waitFor(() => expect(row('office').dataset.state).toBe('ready'))
    expect(mockToolStatus).toHaveBeenLastCalledWith({ recheck: true })
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(T10))
    expect(mockShowToast).toHaveBeenCalledOnce()
  })

  it('T11: a check that finds no LibreOffice is a warning toast', async () => {
    await renderWith('found')
    mockToolStatus.mockResolvedValueOnce(ok('missing'))

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))

    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(T11))
  })

  it('Check again is aria-disabled while a check runs: focus stays, a second click starts nothing', async () => {
    await renderWith('missing')
    let release: (r: ImportToolStatusResponse) => void = () => {}
    mockToolStatus.mockReturnValueOnce(new Promise((resolve) => { release = resolve }))

    const button = screen.getByTestId(TEST_IDS.SETTINGS_BTN_IMPORT_TOOLS_RECHECK)
    button.focus()
    await userEvent.keyboard('{Enter}')

    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    expect(button).not.toHaveAttribute('aria-busy')
    expect(button).toHaveFocus()
    expect(button).toHaveTextContent('Checking…')
    await userEvent.click(button)
    expect(mockToolStatus).toHaveBeenCalledTimes(2) // mount read + one recheck
    expect(mockShowToast).not.toHaveBeenCalled()

    await act(async () => release(ok('unsafe')))
    expect(button).toHaveAttribute('aria-disabled', 'false')
    expect(button).toHaveFocus()
    // T12, once: the ignored second press reports nothing.
    expect(mockShowToast).toHaveBeenCalledOnce()
    expect(mockShowToast).toHaveBeenCalledWith(T12)
  })

  it('macOS: the Homebrew command has its own Copy button that copies through textClipboard', async () => {
    await renderWith('missing')

    await userEvent.click(within(row('office')).getByRole('button', { name: 'Copy command: brew install --cask libreoffice' }))

    expect(mockWriteText).toHaveBeenCalledWith('brew install --cask libreoffice')
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(T9))
  })

  it('a copy that failed raises no Copied toast (textClipboard reports the failure itself)', async () => {
    await renderWith('missing')
    mockWriteText.mockResolvedValueOnce(false)

    await userEvent.click(within(row('office')).getByRole('button', { name: 'Copy command: brew install --cask libreoffice' }))

    await waitFor(() => expect(mockWriteText).toHaveBeenCalled())
    expect(mockShowToast).not.toHaveBeenCalled()
  })

  it('shows "Not checked" (not an endless "Checking…") when the first read fails', async () => {
    mockToolStatus.mockResolvedValue({ success: false, error: 'Request refused' })
    render(<ImportToolsSection />)

    await waitFor(() => expect(row('office').dataset.state).toBe('unchecked'))
    expect(within(row('office')).getByText('Not checked')).toBeInTheDocument()
    expect(row('pdf').dataset.state).toBe('ready')
  })

  it('a reopened section does not repeat a stale outcome', async () => {
    useDocumentImportStore.setState({ toolCheckOutcome: 'checked', toolStatusKnown: true })
    await renderWith('found')

    expect(mockShowToast).not.toHaveBeenCalled()
  })

  it('a first read that fails on open raises no toast: the row says "Not checked"', async () => {
    mockToolStatus.mockResolvedValue({ success: false, error: 'Request refused' })
    render(<ImportToolsSection />)

    await waitFor(() => expect(row('office').dataset.state).toBe('unchecked'))
    expect(mockShowToast).not.toHaveBeenCalled()
  })

  it('opened with the import-tools section, it moves focus to the heading', async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    useSettingsStore.setState({ isOpen: true, focusSection: 'import-tools' })
    await renderWith('missing')

    expect(screen.getByRole('heading', { name: 'Import tools' })).toHaveFocus()
    expect(scroll).toHaveBeenCalledWith({ block: 'start' })
    useSettingsStore.setState({ isOpen: false, focusSection: null })
  })

  it('Linux: names the package to install', async () => {
    mockGetPlatform.mockReturnValue('linux')
    await renderWith('missing')

    expect(within(row('office')).getByText('libreoffice')).toBeInTheDocument()
  })

  it('T13: a rate-limited recheck is an info toast', async () => {
    await renderWith('missing')
    mockToolStatus.mockResolvedValueOnce(ok('missing', true))

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))

    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(T13))
  })

  it('T14: a failed check is an error toast', async () => {
    await renderWith('missing')
    mockToolStatus.mockResolvedValueOnce({ success: false, error: 'Request refused' })

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))

    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(T14))
  })

  it('T14 too when the check throws', async () => {
    await renderWith('missing')
    mockToolStatus.mockRejectedValueOnce(new Error('bridge gone'))

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))

    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(T14))
  })

  it('draws no line under the buttons and no live region of its own – the toast container speaks', async () => {
    await renderWith('missing')
    mockToolStatus.mockResolvedValueOnce(ok('found'))
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(mockShowToast).toHaveBeenCalled())

    const section = screen.getByTestId(TEST_IDS.SETTINGS_SECTION_IMPORT_TOOLS)
    expect(section.querySelector('[aria-live]')).toBeNull()
    expect(section.querySelector('[role="status"], [role="alert"]')).toBeNull()
    expect(section).not.toHaveTextContent(/Check complete|Checked a moment ago|Could not check|Copied/)
  })

  it('Check again is a real, keyboard-reachable button', async () => {
    await renderWith('found')

    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Check again' })).toHaveFocus()
  })
})
