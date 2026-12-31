// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The diagram view's restart button shows the look for a running program (#382), like the terminal header's. */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TEST_IDS } from '../../../constants/testids'
import { useTerminalStore } from '../../../stores/useTerminalStore'
import { ChatBubble } from './ChatBubble'

it('shows that the terminal is being checked, and stops when the look ends', () => {
  render(
    <ChatBubble mermaidCode="flowchart TD" filePath="/file.md" startLine={1} endLine={2} transform={{ scale: 1, translateX: 0, translateY: 0 }}
      onZoomIn={vi.fn()} onZoomOut={vi.fn()} onFitToView={vi.fn()} onReset={vi.fn()} zoomInDisabled={false} zoomOutDisabled={false} />
  )
  fireEvent.click(screen.getByRole('button', { name: /open panel/i }))
  const restart = screen.getByTestId(TEST_IDS.CHAT_BTN_RESTART)
  expect(restart).toHaveAccessibleName('Restart terminal')

  act(() => useTerminalStore.getState().setCheckingRestart(true))
  expect(restart).toHaveAttribute('aria-busy', 'true')
  expect(restart).toHaveAccessibleName('Checking terminal, please wait')

  act(() => useTerminalStore.getState().setCheckingRestart(false))
  expect(restart).not.toHaveAttribute('aria-busy')
})
