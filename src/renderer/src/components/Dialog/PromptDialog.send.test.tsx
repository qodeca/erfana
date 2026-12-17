// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The one prompt dialog's own send and draft (#530 slice 6): a refusal stays
 * in the dialog under the field with the words kept, a send that went clears
 * the draft, Esc and Cancel keep it, and the context box shows where Send goes.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))
const status = vi.hoisted(() => ({ terminalTargetStatus: vi.fn(async () => ({ kind: 'agent', process: 'claude', fresh: true })) }))
vi.mock('../../services/terminal/terminalTargetStatus', () => status)

import { PromptDialog } from './PromptDialog'
import type { PromptDialogConfig } from './types'
import type { PromptSendAnswer } from '../../services/prompts/promptSendAnswer'
import { usePromptDraftStore } from '../../stores/usePromptDraftStore'
import { useTerminalStore } from '../../stores/useTerminalStore'
import { CONTEXT_BOX_TEST_ID } from './dialogTestIds'
import { CLOSE_WHILE_SENDING_REASON } from './dialogWords'

const KEY = 'editor-a|4-9|ask'

function renderDialog(config: Partial<PromptDialogConfig> = {}) {
  const onSubmit = vi.fn()
  const onCancel = vi.fn()
  const view = render(
    <PromptDialog
      config={{ id: 'p1', title: 'Ask', icon: 'message-circle-question-mark', message: '', inputLabel: 'Your question', minLength: 1, submitLabel: 'Send', emptyError: 'Type an instruction first.', draftKey: KEY, ...config }}
      zIndex={10001}
      onSubmit={onSubmit}
      onCancel={onCancel}
    />
  )
  return { onSubmit, onCancel, ...view }
}

const field = (): HTMLElement => screen.getByRole('textbox', { name: 'Your question' })
const type = (text: string): void => {
  fireEvent.change(field(), { target: { value: text } })
}
const send = async (): Promise<void> => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  })
}

describe('PromptDialog – send and draft (#530 slice 6)', () => {
  beforeEach(() => {
    const root = document.createElement('div')
    root.id = 'portal-root'
    document.body.append(root)
  })
  afterEach(() => {
    document.body.innerHTML = ''
    usePromptDraftStore.setState({ drafts: new Map() })
    useTerminalStore.setState({ activeTerminalId: null })
  })

  it('is modal, titled by the action with its icon, and opens on the kept draft', () => {
    usePromptDraftStore.getState().set(KEY, 'kept words')
    renderDialog()
    const dialog = screen.getByRole('dialog', { name: 'Ask' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog.querySelector('.dialog-icon svg')).not.toBeNull()
    expect(field()).toHaveValue('kept words')
  })

  it('keeps every edit as the draft, and Cancel keeps it', () => {
    const { onCancel } = renderDialog()
    type('why?')
    expect(usePromptDraftStore.getState().get(KEY)).toBe('why?')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledOnce()
    expect(usePromptDraftStore.getState().get(KEY)).toBe('why?')
  })

  it('a send that went closes with the text and clears the draft; Sending… while it runs, and a second submit does nothing', async () => {
    let finish: (answer: PromptSendAnswer) => void = () => undefined
    const sendFn = vi.fn(() => new Promise<PromptSendAnswer>(resolve => (finish = resolve)))
    const { onSubmit } = renderDialog({ send: sendFn })
    type('why?')
    await send()
    const busy = screen.getByRole('button', { name: 'Sending…' })
    expect(busy).toHaveAttribute('aria-busy', 'true')
    fireEvent.keyDown(field(), { key: 'Enter', metaKey: true })
    expect(sendFn).toHaveBeenCalledExactlyOnceWith('why?')
    await act(async () => finish(null))
    expect(onSubmit).toHaveBeenCalledWith('why?')
    expect(usePromptDraftStore.getState().drafts.has(KEY)).toBe(false)
  })

  it('while a send runs, Esc, Cancel and Close do nothing; Cancel and Close are aria-disabled with the reason (QG-8 #4)', async () => {
    let finish: (answer: PromptSendAnswer) => void = () => undefined
    const { onCancel, onSubmit } = renderDialog({ send: vi.fn(() => new Promise<PromptSendAnswer>(resolve => (finish = resolve))) })
    type('why?')
    await send()
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    const close = screen.getByRole('button', { name: 'Close' })
    for (const button of [cancel, close]) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button).not.toBeDisabled()
      expect(button).toHaveAttribute('data-tip', CLOSE_WHILE_SENDING_REASON)
      expect(button).toHaveAccessibleDescription(CLOSE_WHILE_SENDING_REASON)
      fireEvent.click(button)
    }
    fireEvent.keyDown(field(), { key: 'Escape' })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onCancel).not.toHaveBeenCalled()
    // The send's answer is still seen: a refusal shows in the dialog, and Cancel works again.
    await act(async () => finish({ error: 'Prompt not sent.' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Prompt not sent.')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(cancel).not.toHaveAttribute('aria-disabled')
    fireEvent.click(cancel)
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('the header has the comment dialog’s close (X) button: named "Close", after the title; the field keeps the first focus (D-a)', async () => {
    vi.useFakeTimers()
    try {
      const { onCancel } = renderDialog()
      await act(async () => vi.advanceTimersByTime(50))
      expect(field()).toHaveFocus()
      const dialog = screen.getByRole('dialog', { name: 'Ask' })
      const close = within(dialog).getByRole('button', { name: 'Close' })
      const title = within(dialog).getByRole('heading', { name: 'Ask' })
      expect(title.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(close.compareDocumentPosition(field()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      fireEvent.click(close)
      expect(onCancel).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a refusal stays in the dialog: the alert under the field, the words and the draft kept; typing clears it', async () => {
    const words = 'Prompt not sent. No terminal is open. Open one, start your agent, then send again.'
    const { onSubmit } = renderDialog({ send: vi.fn(async () => ({ error: words })) })
    type('why?')
    await send()
    expect(screen.getByRole('alert')).toHaveTextContent(words)
    expect(field()).toHaveValue('why?')
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(usePromptDraftStore.getState().get(KEY)).toBe('why?')
    expect(screen.getByRole('button', { name: 'Send' })).not.toHaveAttribute('aria-busy')
    type('why??')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('plan D32: nothing sent and the host closed it – the draft is kept', async () => {
    const { onSubmit } = renderDialog({ send: vi.fn(async () => ({ keepDraft: true as const })) })
    type('make it blue')
    await send()
    expect(onSubmit).toHaveBeenCalledWith('make it blue')
    expect(usePromptDraftStore.getState().get(KEY)).toBe('make it blue')
  })

  it('a send that threw is the inline error, not a crash', async () => {
    renderDialog({ send: vi.fn(async () => Promise.reject(new Error('boom'))) })
    type('why?')
    await send()
    expect(screen.getByRole('alert')).toHaveTextContent("Prompt not sent. Erfana couldn't type the prompt into the terminal. Try again.")
  })

  it('a blank send shows the empty error and sends nothing', async () => {
    const sendFn = vi.fn(async () => null)
    renderDialog({ send: sendFn })
    await send()
    expect(screen.getByText('Type an instruction first.')).toBeInTheDocument()
    expect(sendFn).not.toHaveBeenCalled()
  })

  it('the context box names the selection, its place and where Send goes', async () => {
    useTerminalStore.setState({ activeTerminalId: 'term-1' })
    renderDialog({ context: { name: 'const foo', place: 'code.ts, line 4', sendsToTerminal: true } })
    await act(async () => undefined)
    const box = screen.getByTestId(CONTEXT_BOX_TEST_ID)
    expect(box).toHaveTextContent('const foo')
    expect(box).toHaveTextContent('code.ts, line 4')
    expect(box).toHaveTextContent('Sends to Terminal · claude')
  })
})
