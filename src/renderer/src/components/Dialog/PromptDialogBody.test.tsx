// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The shared prompt dialog body (plan #507 D9): the keys, the inline blank
 * error, busy, the banner slot, the controlled text and the fieldless form.
 * Rendered bare – no BaseDialog – the way the browser's non-modal host uses it.
 */

import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { PromptDialogBody } from './PromptDialogBody'
import type { PromptDialogBodyProps } from './PromptDialogBody'

const EMPTY = 'Type your question before sending.'

function renderBody(props: Partial<PromptDialogBodyProps> = {}) {
  const onSubmit = vi.fn()
  const onCancel = vi.fn()
  const utils = render(
    <PromptDialogBody
      config={{ message: 'button.cta, 120 × 40', inputLabel: 'Your question', minLength: 1 }}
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

  it('a blank instruction shows the inline error and does not submit', () => {
    const { onSubmit } = renderBody({ emptyError: EMPTY, submitLabel: 'Send' })
    fireEvent.change(field(), { target: { value: '   ' } })

    // The button stays pressable so the error is reachable by a click.
    expect(submitButton('Send')).toBeEnabled()
    fireEvent.click(submitButton('Send'))

    expect(onSubmit).not.toHaveBeenCalled()
    const error = screen.getByRole('alert')
    expect(error).toHaveTextContent(EMPTY)
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(field().getAttribute('aria-describedby')).toBe(error.id)
    expect(field()).toHaveFocus()

    // The keys take the same path.
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })
    expect(onSubmit).not.toHaveBeenCalled()

    // Typing clears it.
    fireEvent.change(field(), { target: { value: 'x' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(field()).not.toHaveAttribute('aria-invalid')
    expect(field()).not.toHaveAttribute('aria-describedby')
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
    const { rerender } = render(<PromptDialogBody {...props} submitLabel="Send" />)
    fireEvent.click(submitButton('Send'))
    expect(onSubmit).toHaveBeenCalledTimes(1)

    rerender(<PromptDialogBody {...props} busy submitLabel="Sending…" />)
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

  it('the banner renders in its slot and takes focus when it is a guard', () => {
    const guard = (
      <div role="status">
        This terminal runs a shell.
        <button type="button">Send anyway</button>
      </div>
    )
    const props = { config: { message: 'button.cta', inputLabel: 'Your question' }, messageId: 'm', onSubmit: vi.fn(), onCancel: vi.fn() }
    const { rerender, container } = render(<PromptDialogBody {...props} banner={<p>The page reloaded</p>} />)

    // In its slot: after the message, before the field; a note takes no focus.
    const slot = container.querySelector('.dialog-banner-slot')
    expect(slot).not.toBeNull()
    expect(slot).toHaveTextContent('The page reloaded')
    const message = screen.getByText('button.cta')
    expect(message.compareDocumentPosition(slot as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect((slot as Element).compareDocumentPosition(field()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(field()).toHaveFocus()

    rerender(<PromptDialogBody {...props} banner={guard} bannerFocusKey="guard-shell" />)
    expect(screen.getByRole('button', { name: 'Send anyway' })).toHaveFocus()

    // A re-render with the same key does not pull focus back.
    field().focus()
    rerender(<PromptDialogBody {...props} banner={guard} bannerFocusKey="guard-shell" />)
    expect(field()).toHaveFocus()
  })

  it('renders no banner slot when there is no banner', () => {
    const { container } = renderBody({ banner: null })
    expect(container.querySelector('.dialog-banner-slot')).toBeNull()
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

  it('fieldless renders the banner and the buttons only', () => {
    const onSubmit = vi.fn()
    render(
      <PromptDialogBody
        config={{ message: 'button.cta', inputLabel: 'Your question', selectedText: 'page text', dropdownOptions: [{ value: 'a', label: 'A' }] }}
        fieldless
        banner={<p>This terminal runs a shell.</p>}
        submitLabel="Send anyway"
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    )
    expect(screen.getByText('This terminal runs a shell.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Selected text preview' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'View keyboard shortcuts' })).toBeNull()
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['Cancel', 'Send anyway'])
    // Starts on the choice that sends nothing.
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: 'Send anyway' }))
    expect(onSubmit).toHaveBeenCalledWith('')
  })

  it('Cancel calls onCancel', () => {
    const { onCancel } = renderBody()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
