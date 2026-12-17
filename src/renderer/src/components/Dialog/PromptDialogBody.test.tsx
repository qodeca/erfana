// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The shared prompt dialog body (plan #507 D9; #530 slice 6): the keys, the
 * inline blank error, busy, the send error under the field, the context and
 * above slots, the footer's hint and leading actions, and the controlled text.
 * Rendered bare – no BaseDialog – to test the body alone.
 */

import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { PromptDialogBody } from './PromptDialogBody'
import type { PromptDialogBodyProps } from './PromptDialogBody'

const EMPTY = 'Type your question before sending.'

function renderBody(props: Partial<PromptDialogBodyProps> = {}, config: Partial<PromptDialogBodyProps['config']> = {}) {
  const onSubmit = vi.fn()
  const onCancel = vi.fn()
  const utils = render(
    <PromptDialogBody
      config={{ message: 'button.cta, 120 × 40', inputLabel: 'Your question', minLength: 1, ...config }}
      messageId="msg"
      onSubmit={onSubmit}
      onCancel={onCancel}
      {...props}
    />
  )
  return { onSubmit, onCancel, ...utils }
}

const field = (): HTMLTextAreaElement => screen.getByRole('textbox', { name: 'Your question' }) as HTMLTextAreaElement
const submitButton = (name = 'Submit'): HTMLElement => screen.getByRole('button', { name })

describe('PromptDialogBody', () => {
  it('Cmd/Ctrl+Enter submits', () => {
    const { onSubmit } = renderBody()
    fireEvent.change(field(), { target: { value: '  why is it red?  ' } })

    fireEvent.keyDown(field(), { key: 'Enter', metaKey: true })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenLastCalledWith('why is it red?')

    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })
    expect(onSubmit).toHaveBeenCalledTimes(2)

    // Plain Enter adds a line, it never submits.
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledTimes(2)
  })

  it('does not submit or cancel while an input method composes', () => {
    const { onSubmit, onCancel } = renderBody()
    fireEvent.change(field(), { target: { value: 'text' } })
    fireEvent.keyDown(field(), { key: 'Enter', metaKey: true, isComposing: true })
    fireEvent.keyDown(field(), { key: 'Escape', isComposing: true })
    expect(onSubmit).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('Esc in the field cancels once and does not reach the host', () => {
    const hostKeyDown = vi.fn()
    const onCancel = vi.fn()
    render(
      <div onKeyDown={hostKeyDown}>
        <PromptDialogBody config={{ inputLabel: 'Your question' }} onSubmit={vi.fn()} onCancel={onCancel} />
      </div>
    )
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(hostKeyDown).not.toHaveBeenCalled()
  })

  it('a blank instruction shows the inline error under the field and does not submit', () => {
    const { onSubmit } = renderBody({}, { emptyError: EMPTY, submitLabel: 'Send' })
    fireEvent.change(field(), { target: { value: '   ' } })

    // The button stays pressable so the error is reachable by a click.
    expect(submitButton('Send')).toBeEnabled()
    fireEvent.click(submitButton('Send'))

    expect(onSubmit).not.toHaveBeenCalled()
    const error = screen.getByText(EMPTY).closest('p') as HTMLElement
    expect(error).toHaveClass('erf-field__error')
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    // Read as focus returns to the field (Form controls card): described by, not an alert.
    expect(field().getAttribute('aria-describedby')?.split(' ')).toContain(error.id)
    expect(error).not.toHaveAttribute('role')
    expect(field()).toHaveFocus()

    // The keys take the same path.
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })
    expect(onSubmit).not.toHaveBeenCalled()

    // Typing clears it.
    fireEvent.change(field(), { target: { value: 'x' } })
    expect(screen.queryByText(EMPTY)).toBeNull()
    expect(field()).not.toHaveAttribute('aria-invalid')
  })

  it('#dialog-send-error: a refused send shows under the field as an alert, the words kept; a blank error takes its place', () => {
    const sendError = 'Prompt not sent. No terminal is open. Open one, start your agent, then send again.'
    const { rerender } = render(
      <PromptDialogBody config={{ inputLabel: 'Your question', emptyError: EMPTY }} value="why?" onTextChange={vi.fn()} sendError={sendError} onSubmit={vi.fn()} onCancel={vi.fn()} />
    )
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(sendError)
    expect(field()).toHaveValue('why?')
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(field().getAttribute('aria-describedby')?.split(' ')).toContain(alert.id)
    expect(screen.queryByRole('button', { name: 'Send anyway' })).toBeNull()
    rerender(<PromptDialogBody config={{ inputLabel: 'Your question', emptyError: EMPTY }} value="" onTextChange={vi.fn()} sendError={sendError} onSubmit={vi.fn()} onCancel={vi.fn()} />)
    fireEvent.click(submitButton())
    expect(screen.getByText(EMPTY)).toBeInTheDocument()
    expect(screen.queryByText(sendError)).toBeNull()
  })

  it('without emptyError a blank field keeps the button disabled (showPrompt behaviour)', () => {
    renderBody()
    expect(submitButton()).toBeDisabled()
  })

  it('a second submit while busy does nothing', () => {
    const onSubmit = vi.fn()
    const props = {
      config: { inputLabel: 'Your question' },
      onSubmit,
      onCancel: vi.fn(),
      value: 'make it blue',
      onTextChange: vi.fn()
    }
    const { rerender } = render(<PromptDialogBody {...props} config={{ ...props.config, submitLabel: 'Send' }} />)
    fireEvent.click(submitButton('Send'))
    expect(onSubmit).toHaveBeenCalledTimes(1)

    rerender(<PromptDialogBody {...props} busy config={{ ...props.config, submitLabel: 'Sending…' }} />)
    const sending = submitButton('Sending…')
    expect(sending).toHaveAttribute('aria-busy', 'true')
    expect(sending).toHaveAttribute('aria-disabled', 'true')
    // aria-disabled, not disabled: focus on the button survives the send.
    expect(sending).toBeEnabled()
    expect(field()).toHaveAttribute('readonly')

    fireEvent.click(sending)
    fireEvent.keyDown(field(), { key: 'Enter', metaKey: true })
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('renders the context box first, then the message, then the above slot, then the field; focus starts in the field', () => {
    const { container } = renderBody({ context: <div data-testid="ctx">button.cta</div>, above: <p>The page reloaded</p> })
    const context = screen.getByTestId('ctx')
    const message = screen.getByText('button.cta, 120 × 40')
    const above = screen.getByText('The page reloaded')
    const follows = (a: Element, b: Element): boolean => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    expect(follows(context, message)).toBe(true)
    expect(follows(message, above)).toBe(true)
    expect(follows(above, field())).toBe(true)
    expect(container.querySelector('.dialog-banner-slot')).toBeNull()
    expect(field()).toHaveFocus()
  })

  it('L1: the footer shows the hint and any leading actions before Cancel and the action\'s verb', () => {
    renderBody({ leadingActions: <button type="button">Open in file</button> }, { hint: '⌘Enter to comment · Esc to close', submitLabel: 'Comment' })
    expect(screen.getByText('⌘Enter to comment · Esc to close')).toHaveClass('dialog-hint')
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['Open in file', 'Cancel', 'Comment'])
    // No info tooltip and no footer character count any more.
    expect(screen.queryByRole('button', { name: 'View keyboard shortcuts' })).toBeNull()
  })

  it('always shows the counter in the field foot, and the field is described by it', () => {
    renderBody({}, { maxLength: 10 })
    fireEvent.change(field(), { target: { value: 'abc' } })
    const counter = screen.getByText('3 / 10').closest('.erf-field__counter') as HTMLElement
    expect(counter).not.toBeNull()
    expect(field().getAttribute('aria-describedby')?.split(' ')).toContain(counter.id)
  })

  it('value/onTextChange keep the text across remounts', () => {
    // The draft lives in the host (the pick store, in the browser), so
    // unmounting the body – a hidden tab – loses nothing.
    function Host() {
      const [draft, setDraft] = useState('')
      const [open, setOpen] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOpen(o => !o)}>toggle</button>
          {open && (
            <PromptDialogBody config={{ inputLabel: 'Your question' }} value={draft} onTextChange={setDraft} onSubmit={vi.fn()} onCancel={vi.fn()} />
          )}
        </>
      )
    }
    render(<Host />)
    fireEvent.change(field(), { target: { value: 'keep me' } })
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }))
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }))
    expect(field()).toHaveValue('keep me')
  })

  it('a controlled body shows the value it is given and reports every edit', () => {
    const onTextChange = vi.fn()
    renderBody({ value: 'from the store', onTextChange })
    expect(field()).toHaveValue('from the store')
    fireEvent.change(field(), { target: { value: 'from the store!' } })
    expect(onTextChange).toHaveBeenCalledWith('from the store!')
    // Controlled: the body keeps no copy, so the shown text is still the prop.
    expect(field()).toHaveValue('from the store')
  })

  it('Cancel calls onCancel', () => {
    const { onCancel } = renderBody()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
