// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** What the Markdown preview writes to the log about a link that fails: never its target. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stablePathDigest } from '../../utils/fileUtils'
import { logger } from '../../utils/logger'
import { ToastProvider } from '../Toast/ToastContext'
import { MarkdownPreview } from './MarkdownPreview'

const TOKEN = 'secret-token-123'

describe('MarkdownPreview – log lines of a failed link', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'api', { value: { file: { getProjectPath: vi.fn().mockResolvedValue('/project') } }, writable: true, configurable: true })
    Object.defineProperty(window, 'electron', {
      value: { shell: { openExternal: vi.fn().mockRejectedValue(new Error('No application')) } },
      writable: true,
      configurable: true
    })
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  const click = (markdown: string): void => {
    render(
      <ToastProvider>
        <MarkdownPreview content={markdown} filePath="/project/notes.md" />
      </ToastProvider>
    )
    fireEvent.click(screen.getByText('Go'))
  }

  it('an external link: only its scheme, not the token in its query', async () => {
    click(`[Go](https://example.com/reset?token=${TOKEN})`)
    await waitFor(() =>
      expect(logger.error).toHaveBeenCalledExactlyOnceWith('Failed to open external link', expect.any(Error), { protocol: 'https' })
    )
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain(TOKEN)
  })

  it('a link to a missing heading: only a digest', () => {
    click(`[Go](#${TOKEN})`)
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('Anchor not found', { hrefDigest: stablePathDigest(`#${TOKEN}`) })
  })
})
