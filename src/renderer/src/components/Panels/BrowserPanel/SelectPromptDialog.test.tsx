// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))
const overlay = vi.hoisted(() => ({ entry: vi.fn(), occluder: vi.fn() }))
vi.mock('../../../hooks/useOverlayStackEntry', async importOriginal => {
  const real = await importOriginal<typeof import('../../../hooks/useOverlayStackEntry')>()
  return { ...real, useOverlayStackEntry: (...args: Parameters<typeof real.useOverlayStackEntry>) => (overlay.entry(...args), real.useOverlayStackEntry(...args)) }
})

import type { PickSummary } from '../../../stores/useBrowserPickStore'
import { DIALOG_COPY, PAGE_RELOADED_NOTE, SelectPromptDialog, type SelectPromptDialogProps } from './SelectPromptDialog'
import { BROWSER_TEST_IDS } from './browserTestIds'

const SUMMARY: PickSummary = {
  name: 'button.cta',
  size: '176 × 32',
  ancestors: ['html', 'button.cta'],
  box: { x: 10, y: 20, width: 176, height: 32 },
  atTop: false,
  atStart: true,
  gone: false,
  changedAfterPick: false
}

function renderDialog(overrides: Partial<SelectPromptDialogProps> = {}) {
  const props: SelectPromptDialogProps = {
    action: 'ask',
    summary: SUMMARY,
    text: '',
    onText: vi.fn(),
    busy: false,
    banner: null,
    afterNavigation: null,
    visible: true,
    onSend: vi.fn(),
    onCancel: vi.fn(),
    onBannerAction: vi.fn(),
    ...overrides
  }
  return { props, ...render(<SelectPromptDialog {...props} />) }
}

describe('SelectPromptDialog (#509; 025-FR-031; plan D9, D31, D32)', () => {
  it('titles each action, describes it by the element label, focuses the field and passes typing on', () => {
    const { props, rerender } = renderDialog()
    const dialog = screen.getByRole('dialog', { name: 'Ask about this element' })
    expect(dialog).toHaveAccessibleDescription('button.cta, 176 × 32')
    expect(dialog).toHaveClass('erf-brw-select-surface')
    const field = screen.getByRole('textbox', { name: 'Your question' })
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: 'why?' } })
    expect(props.onText).toHaveBeenCalledWith('why?')
    rerender(<SelectPromptDialog {...props} action="change" />)
    expect(screen.getByRole('dialog', { name: DIALOG_COPY.change.title })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'What to change' })).toBeInTheDocument()
  })

  it('QG-8 UX-04: a banner shown as the dialog opens is in its description, after the element label', () => {
    renderDialog({
      banner: { kind: 'preWarnShell', text: 'Terminal is running zsh, not an agent. Start your agent there before you send.', action: 'showTerminal' }
    })
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'button.cta, 176 × 32 Terminal is running zsh, not an agent. Start your agent there before you send.'
    )
    // The button still names its reason by the same text.
    expect(screen.getByRole('button', { name: 'Show terminal' })).toHaveAccessibleDescription(
      'Terminal is running zsh, not an agent. Start your agent there before you send.'
    )
  })

  it('QG-8 UX-04: the reload note and the banner are both described, in the order they show; none leaves the label alone', () => {
    const { props, rerender } = renderDialog({
      afterNavigation: 'reload',
      banner: { kind: 'preWarnNoTerminal', text: 'No terminal open.', action: 'openTerminal' }
    })
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(`button.cta, 176 × 32 ${PAGE_RELOADED_NOTE} No terminal open.`)
    rerender(<SelectPromptDialog {...props} afterNavigation={null} banner={null} />)
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('button.cta, 176 × 32')
  })

  it('plan D9: is non-modal – no aria-modal, no overlay-stack entry, no portal – and has no ← Actions', () => {
    const { container } = renderDialog()
    const dialog = screen.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)
    expect(dialog).not.toHaveAttribute('aria-modal')
    expect(container).toContainElement(dialog)
    expect(overlay.entry).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /actions/i })).toBeNull()
  })

  it('keeps a blank instruction with an inline error tied to the field', () => {
    const { props, rerender } = renderDialog({ text: '   ', action: 'prompt' })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(props.onSend).not.toHaveBeenCalled()
    const field = screen.getByRole('textbox', { name: 'Your prompt' })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Type your prompt before sending.')
    // The shared body's error (PromptDialogBody, S3); it draws no icon – reported, not changed here.
    expect(alert).toHaveClass('dialog-validation-error')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription(/Type your prompt before sending\./)
    fireEvent.change(field, { target: { value: 'go' } })
    rerender(<SelectPromptDialog {...props} text="go" />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('sends on Cmd+Enter in the field and the Send button, never while busy or composing', () => {
    const { props, rerender } = renderDialog({ text: 'Make it blue' })
    const field = screen.getByRole('textbox')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(props.onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(field, { key: 'Enter', metaKey: true, isComposing: true })
    expect(props.onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(props.onSend).toHaveBeenCalledTimes(2)
    rerender(<SelectPromptDialog {...props} busy />)
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveAttribute('readonly')
    fireEvent.click(screen.getByRole('button', { name: 'Sending…' }))
    expect(props.onSend).toHaveBeenCalledTimes(2)
  })

  it('cancels on its own Esc and Cancel; an Esc elsewhere (the terminal) never reaches it', () => {
    const { props } = renderDialog()
    const terminal = document.createElement('textarea')
    document.body.appendChild(terminal)
    fireEvent.keyDown(terminal, { key: 'Escape' })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(props.onCancel).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(props.onCancel).toHaveBeenCalledTimes(2)
    terminal.remove()
  })

  it('renders nothing while its tab is hidden', () => {
    const { container } = renderDialog({ visible: false, text: 'kept' })
    expect(container).toBeEmptyDOMElement()
  })

  it('plan D32: says the page reloaded as information, and a move elsewhere as an error', () => {
    const { props, rerender } = renderDialog({ afterNavigation: 'reload' })
    expect(screen.getByRole('status')).toHaveTextContent(PAGE_RELOADED_NOTE)
    rerender(<SelectPromptDialog {...props} afterNavigation="elsewhere" />)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('The page changed – select the element again')
    expect(alert).toHaveClass('erf-brw-banner--error')
  })

  it('shows a pre-warning without taking focus, and focuses a guard\'s button', () => {
    const { props, rerender } = renderDialog({
      banner: { kind: 'preWarnNoTerminal', text: 'No terminal open. Open one and start your agent there before you send.', action: 'openTerminal' }
    })
    expect(screen.getByRole('status')).toHaveTextContent('No terminal open.')
    expect(screen.getByRole('textbox')).toHaveFocus()
    rerender(<SelectPromptDialog {...props} banner={{ kind: 'guardShell', text: 'No agent is running in Terminal.', action: 'showTerminal' }} />)
    const show = screen.getByRole('button', { name: 'Show terminal' })
    expect(show).toHaveFocus()
    fireEvent.click(show)
    expect(props.onBannerAction).toHaveBeenCalledWith('showTerminal')
  })

  it('takes focus to the guard\'s button again when the guard answers a second Send with the same words', () => {
    const guard = { kind: 'guardShell', text: 'No agent is running in Terminal.', action: 'showTerminal' } as const
    const { props, rerender } = renderDialog({ action: 'explain', banner: guard, bannerAnswer: 1 })
    const show = screen.getByRole('button', { name: 'Show terminal' })
    expect(show).toHaveFocus()
    // Focus moved on (the user pressed Send); the same banner re-rendered is no new answer.
    const send = screen.getByRole('button', { name: 'Send' })
    send.focus()
    rerender(<SelectPromptDialog {...props} busy />)
    rerender(<SelectPromptDialog {...props} busy={false} />)
    expect(send).toHaveFocus()
    // The guard answered again: its button takes focus again.
    rerender(<SelectPromptDialog {...props} bannerAnswer={2} />)
    expect(screen.getByRole('button', { name: 'Show terminal' })).toHaveFocus()
  })

  it('plan D31: the field-less guard form after Explain – banner and buttons only, Send anyway is the primary button', () => {
    const { props } = renderDialog({
      action: 'explain',
      banner: { kind: 'sendAnyway', text: 'Terminal is running npx – it may not be your agent. Send anyway?', action: 'sendAnyway' }
    })
    expect(screen.getByRole('dialog', { name: 'Explain this element' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Send anyway' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Send anyway' }))
    // It answers the guard: a plain send would meet the same guard again (QG-8 F1).
    expect(props.onBannerAction).toHaveBeenCalledExactlyOnceWith('sendAnyway')
    expect(props.onSend).not.toHaveBeenCalled()
  })

  it('plan D31: the field-less form without a Send-anyway guard sends plainly', () => {
    const { props } = renderDialog({ action: 'explain' })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(props.onSend).toHaveBeenCalledOnce()
    expect(props.onBannerAction).not.toHaveBeenCalled()
  })
})

describe('SelectPromptDialog keyboard path out of the dialog (design UX-02)', () => {
  it('Tab past the last control and Shift+Tab past the first hand focus to the toolbar; the dialog stays', () => {
    const onTabOut = vi.fn()
    const { props } = renderDialog({ text: 'why?', onTabOut })
    const dialog = screen.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)
    const controls = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), textarea, input')]
    const first = controls[0]
    const last = controls[controls.length - 1]
    first.focus()
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(onTabOut).toHaveBeenCalledTimes(1)
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(onTabOut).toHaveBeenCalledTimes(2)
    expect(props.onCancel).not.toHaveBeenCalled()
    expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)).toBeInTheDocument()
  })

  it('leaves Tab inside the dialog, and Ctrl+Tab, to the browser – no trap and no hand-off mid-way', () => {
    const onTabOut = vi.fn()
    renderDialog({ text: 'why?', onTabOut })
    const field = screen.getByRole('textbox', { name: 'Your question' })
    const tab = fireEvent.keyDown(field, { key: 'Tab' })
    expect(tab).toBe(true)
    fireEvent.keyDown(field, { key: 'Tab', ctrlKey: true })
    expect(onTabOut).not.toHaveBeenCalled()
  })

  it('without a toolbar to go to, Tab leaves the dialog as the browser moves it (no aria-modal, no trap)', () => {
    renderDialog({ text: 'why?' })
    const dialog = screen.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)
    const buttons = dialog.querySelectorAll<HTMLElement>('button')
    const last = buttons[buttons.length - 1]
    last.focus()
    expect(fireEvent.keyDown(last, { key: 'Tab' })).toBe(true)
  })
})
