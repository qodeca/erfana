// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import type { StripRow as StripRowPayload } from '../../../../../shared/ipc/browser-tab-schema'

const { gateway, warn } = vi.hoisted(() => ({
  gateway: { answerStrip: vi.fn(async (): Promise<string> => 'accepted') },
  warn: vi.fn()
}))
vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../../utils/logger', () => ({ logger: { warn, error: vi.fn(), info: vi.fn(), debug: vi.fn() } }))

import { StripRows } from './StripRows'
import { STRIP_INPUT_GUARD_MS } from './stripRows.logic'
import { parseRules } from '../../../test-utils/cssAudit'

const TAB = 'browser-tab-1'
const row = (requestId: string, patch: Partial<StripRowPayload> = {}): StripRowPayload => ({
  requestId,
  kind: 'permission',
  text: 'www.a.test wants to use your camera',
  answers: ['block', 'allow', 'dismiss'],
  takesFocus: false,
  ...patch
})

let now = 1000
beforeEach(() => {
  vi.useFakeTimers()
  now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  gateway.answerStrip.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function pass(ms: number): void {
  now += ms
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

/** Pointer down at `at` on the performance clock (jsdom ignores a `timeStamp` init). */
function pointerDownAt(target: HTMLElement, at: number): void {
  const event = createEvent.pointerDown(target)
  Object.defineProperty(event, 'timeStamp', { value: at })
  fireEvent(target, event)
}

/** A press whose pointer went down now. */
function press(button: HTMLElement): void {
  pointerDownAt(button, now)
  fireEvent.click(button)
}

describe('StripRows', () => {
  it('renders nothing with no rows', () => {
    const { container } = render(<StripRows tabId={TAB} rows={[]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    expect(screen.queryByRole('group')).toBeNull()
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the refused address first, then rows in kind order', () => {
    const rows = [
      { row: row('k', { kind: 'keyring', text: 'Keyring notice', answers: ['dismiss'] }), since: now },
      { row: row('p'), since: now }
    ]
    render(<StripRows tabId={TAB} rows={rows} refused="Not an address" refusedId="ref" onEmpty={vi.fn()} />)
    expect(screen.getByRole('alert')).toHaveTextContent(/^Not an address$/)
    const groups = screen.getAllByRole('group')
    expect(groups.map(g => g.getAttribute('data-request-id'))).toEqual(['p', 'k'])
  })

  it('blocks answers for 500 ms, ignores a press begun before the row, then answers', () => {
    render(<StripRows tabId={TAB} rows={[{ row: row('p'), since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    const allow = screen.getByRole('button', { name: 'Allow' })
    expect(allow).toHaveAttribute('aria-disabled', 'true')
    press(allow)
    expect(gateway.answerStrip).not.toHaveBeenCalled()
    pointerDownAt(allow, now - 1)
    pass(STRIP_INPUT_GUARD_MS)
    expect(allow).not.toHaveAttribute('aria-disabled')
    fireEvent.click(allow)
    expect(gateway.answerStrip).not.toHaveBeenCalled()
    press(allow)
    expect(gateway.answerStrip).toHaveBeenCalledWith({ tabId: TAB, requestId: 'p', answer: 'allow' })
    press(screen.getByRole('button', { name: 'Dismiss' }))
    expect(gateway.answerStrip).toHaveBeenLastCalledWith({ tabId: TAB, requestId: 'p', answer: 'dismiss' })
  })

  it('wraps every guarded answer\'s label or icon in an element, so the blocked look dims it and not the button (Buttons card)', () => {
    render(<StripRows tabId={TAB} rows={[{ row: row('p'), since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    const guarded = Array.from(document.querySelectorAll<HTMLElement>('.erf-site-prompt__button, .erf-site-prompt__close'))
    expect(guarded.length).toBeGreaterThan(1)
    for (const button of guarded) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
      // No bare text node: `> *` reaches all of the label.
      expect(Array.from(button.childNodes).every(node => node.nodeType === Node.ELEMENT_NODE)).toBe(true)
    }
  })

  it('ends the guard even when its timer fires a moment before the clock says 500 ms', () => {
    render(<StripRows tabId={TAB} rows={[{ row: row('p'), since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    const allow = screen.getByRole('button', { name: 'Allow' })
    // The timer fires at 500 ms of timer time while the coarsened clock still reads 499.
    now += STRIP_INPUT_GUARD_MS - 1
    act(() => {
      vi.advanceTimersByTime(STRIP_INPUT_GUARD_MS)
    })
    expect(allow).toHaveAttribute('aria-disabled', 'true')
    pass(2)
    expect(allow).not.toHaveAttribute('aria-disabled')
  })

    it('logs a failed answer and sends nothing without a tab', async () => {
    gateway.answerStrip.mockRejectedValueOnce(new Error('gone'))
    const { rerender } = render(<StripRows tabId={TAB} rows={[{ row: row('p'), since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    pass(STRIP_INPUT_GUARD_MS)
    press(screen.getByRole('button', { name: 'Allow' }))
    await act(async () => {
      await Promise.resolve()
    })
    expect(warn).toHaveBeenCalledWith('Browser strip answer failed', { error: 'gone' })
    rerender(<StripRows tabId={null} rows={[{ row: row('p'), since: now - 1000 }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    gateway.answerStrip.mockClear()
    press(screen.getByRole('button', { name: 'Allow' }))
    expect(gateway.answerStrip).not.toHaveBeenCalled()
  })

  it('leave-page: focuses Stay on arrival, Esc answers Stay', () => {
    const leave = row('l', { kind: 'leavePage', text: 'Leave this page? Changes may not be saved.', answers: ['leave', 'stay'], takesFocus: true })
    render(<StripRows tabId={TAB} rows={[{ row: leave, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    expect(screen.getByRole('alertdialog', { name: 'Leave this page? Changes may not be saved.' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stay' })).toHaveFocus()
    pass(STRIP_INPUT_GUARD_MS)
    const stay = screen.getByRole('button', { name: 'Stay' })
    const esc = createEvent.keyDown(stay, { key: 'Escape' })
    Object.defineProperty(esc, 'timeStamp', { value: now })
    fireEvent(stay, esc)
    expect(gateway.answerStrip).toHaveBeenCalledWith({ tabId: TAB, requestId: 'l', answer: 'stay' })
  })

  it.each([
    ['an alert', ['ok'], 'Close', 'ok'],
    ['a confirm', ['ok', 'cancel'], 'Decline', 'cancel']
  ] as const)('G-57 %s: focus arrives on the safe button and Esc presses it', (_name, answers, safe, sent) => {
    const dialog = row('d', { kind: 'pageDialog', text: 'Hello', answers: [...answers], takesFocus: true })
    render(<StripRows tabId={TAB} rows={[{ row: dialog, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    const button = screen.getByRole('button', { name: safe })
    expect(button).toHaveFocus()
    pass(STRIP_INPUT_GUARD_MS)
    const esc = createEvent.keyDown(button, { key: 'Escape' })
    Object.defineProperty(esc, 'timeStamp', { value: now })
    fireEvent(button, esc)
    expect(gateway.answerStrip).toHaveBeenCalledExactlyOnceWith({ tabId: TAB, requestId: 'd', answer: sent })
  })

  it('OD-8 shows the stop checkbox only when main offers it, and sends it only when ticked', () => {
    const dialog = (id: string, patch: Partial<StripRowPayload> = {}): StripRowPayload => row(id, { kind: 'pageDialog', text: 'Again', answers: ['ok'], ...patch })
    const show = (payload: StripRowPayload): JSX.Element => (
      <StripRows tabId={TAB} rows={[{ row: payload, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />
    )
    const { rerender } = render(show(dialog('d2')))
    expect(screen.queryByRole('checkbox')).toBeNull()
    rerender(show(dialog('d3', { offerStop: true })))
    pass(STRIP_INPUT_GUARD_MS)
    press(screen.getByRole('button', { name: 'Close' }))
    expect(gateway.answerStrip).toHaveBeenLastCalledWith({ tabId: TAB, requestId: 'd3', answer: 'ok' })
    fireEvent.click(screen.getByRole('checkbox', { name: "Don't let this page show more dialogs" }))
    press(screen.getByRole('button', { name: 'Close' }))
    expect(gateway.answerStrip).toHaveBeenLastCalledWith({ tabId: TAB, requestId: 'd3', answer: 'ok', fields: { suppressDialogs: true } })
    // A tick never carries over to the next message.
    rerender(show(dialog('d4', { offerStop: true })))
    expect(screen.getByRole('checkbox')).not.toBeChecked()
  })

  it('moves focus to the next row as a group when a focused row goes, then to the page', () => {
    const onEmpty = vi.fn()
    const a = { row: row('a'), since: now }
    const b = { row: row('b', { kind: 'download', text: 'Downloading report.pdf', answers: ['cancel', 'dismiss'] }), since: now }
    const { rerender } = render(<StripRows tabId={TAB} rows={[a, b]} refused={null} refusedId="r" onEmpty={onEmpty} />)
    screen.getAllByRole('button', { name: 'Block' })[0]?.focus()
    rerender(<StripRows tabId={TAB} rows={[b]} refused={null} refusedId="r" onEmpty={onEmpty} />)
    const next = document.querySelector('[data-request-id="b"]')
    expect(next).toHaveFocus()
    // Focus restored to the row re-arms its guard.
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAttribute('aria-disabled', 'true')
    rerender(<StripRows tabId={TAB} rows={[]} refused={null} refusedId="r" onEmpty={onEmpty} />)
    expect(onEmpty).toHaveBeenCalledTimes(1)
  })

  it('draws the hung notice, a page dialog and the queue count', () => {
    const rows = [
      { row: row('h', { kind: 'hung', text: 'This page isn’t responding', answers: ['wait', 'reload'] }), since: now },
      { row: row('d', { kind: 'pageDialog', text: 'Delete it?', answers: ['ok', 'cancel'] }), since: now },
      { row: row('p', { waiting: 2 }), since: now }
    ]
    render(<StripRows tabId={TAB} rows={rows} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    expect(screen.getByText('The page says')).toBeInTheDocument()
    expect(screen.getByText('Delete it?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Wait' })).toBeInTheDocument()
    expect(screen.getByLabelText('2 more requests waiting')).toHaveTextContent('+2 waiting')
  })

  it('sign-in: sends the typed fields, keeps a saved password, and shows Signing in…', () => {
    const signIn = row('s', {
      kind: 'signIn',
      text: 'Sign in to www.a.test',
      answers: ['signIn', 'cancel'],
      takesFocus: true,
      signIn: { username: 'ada', savedPassword: true, insecure: true, rejected: 'typed', remember: 'available' }
    })
    render(<StripRows tabId={TAB} rows={[{ row: signIn, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    expect(screen.getByLabelText('Password')).toHaveFocus()
    expect(screen.getByText(/isn't encrypted/)).toBeInTheDocument()
    // A field error (Form card): both fields point at the line, which is no live region.
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Username')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription("That username and password weren't accepted. Check them and sign in again.")
    pass(STRIP_INPUT_GUARD_MS)
    fireEvent.click(screen.getByRole('checkbox', { name: /Remember for this project/ }))
    const submit = screen.getByRole('button', { name: 'Sign in' })
    pointerDownAt(submit, now)
    fireEvent.submit(submit.closest('form') as HTMLFormElement)
    expect(gateway.answerStrip).toHaveBeenCalledWith({ tabId: TAB, requestId: 's', answer: 'signIn', fields: { username: 'ada', remember: true } })
    expect(screen.getByRole('button', { name: 'Signing in…' })).toHaveAttribute('aria-disabled', 'true')
  })

  it.each([
    ['guarded', () => gateway.answerStrip.mockResolvedValueOnce('guarded')],
    ['unknown', () => gateway.answerStrip.mockResolvedValueOnce('unknown')],
    ['a failed call', () => gateway.answerStrip.mockRejectedValueOnce(new Error('gone'))]
  ])('sign-in: gives the box back when main answers %s', async (_name, arrange) => {
    const signIn = row('s', { kind: 'signIn', text: 'Sign in', answers: ['signIn', 'cancel'], signIn: { username: 'ada', savedPassword: false, insecure: false, rejected: null, remember: 'available' } })
    render(<StripRows tabId={TAB} rows={[{ row: signIn, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    pass(STRIP_INPUT_GUARD_MS)
    arrange()
    const submit = screen.getByRole('button', { name: 'Sign in' })
    pointerDownAt(submit, now)
    fireEvent.submit(submit.closest('form') as HTMLFormElement)
    expect(screen.getByRole('button', { name: 'Signing in…' })).toHaveAttribute('aria-disabled', 'true')
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.getByRole('button', { name: 'Sign in' })).not.toHaveAttribute('aria-disabled')
  })

  it('sign-in: stays "Signing in…" once main accepted the answer', async () => {
    const signIn = row('s', { kind: 'signIn', text: 'Sign in', answers: ['signIn', 'cancel'], signIn: { username: 'ada', savedPassword: false, insecure: false, rejected: null, remember: 'available' } })
    render(<StripRows tabId={TAB} rows={[{ row: signIn, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    pass(STRIP_INPUT_GUARD_MS)
    const submit = screen.getByRole('button', { name: 'Sign in' })
    pointerDownAt(submit, now)
    fireEvent.submit(submit.closest('form') as HTMLFormElement)
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.getByRole('button', { name: 'Signing in…' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('sign-in without a keyring: Remember disabled with its reason; typed password sent; Cancel answers', () => {
    const signIn = row('s', {
      kind: 'signIn',
      text: 'Sign in',
      answers: ['signIn', 'cancel'],
      signIn: { username: '', savedPassword: false, insecure: false, rejected: 'saved', remember: 'noKeyring' }
    })
    render(<StripRows tabId={TAB} rows={[{ row: signIn, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
    expect(screen.getByLabelText('Username')).not.toHaveFocus()
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(screen.getByRole('checkbox')).toHaveAccessibleDescription('No keyring – cannot store passwords safely')
    pass(STRIP_INPUT_GUARD_MS)
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'bo' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } })
    const submit = screen.getByRole('button', { name: 'Sign in' })
    pointerDownAt(submit, now)
    fireEvent.submit(submit.closest('form') as HTMLFormElement)
    expect(gateway.answerStrip).toHaveBeenCalledWith({ tabId: TAB, requestId: 's', answer: 'signIn', fields: { username: 'bo', password: 'pw', remember: false } })
  })

  describe('checkboxes are the shared form control', () => {
    it.each([
      ['the stop choice', row('d', { kind: 'pageDialog', text: 'Again', answers: ['ok'], offerStop: true })],
      ['Remember', row('s', { kind: 'signIn', text: 'Sign in', answers: ['signIn', 'cancel'], signIn: { username: '', savedPassword: false, insecure: false, rejected: null, remember: 'available' } })]
    ])('%s', (_name, payload) => {
      render(<StripRows tabId={TAB} rows={[{ row: payload, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
      const box = screen.getByRole('checkbox')
      expect(box).toHaveClass('erf-checkbox')
      expect(box.closest('.erf-check')?.querySelector('label.erf-check__label')).toHaveAttribute('for', box.id)
    })

    it.each(['StripRow.tsx', 'SignInBox.tsx'])('%s loads the control’s styles', (file) => {
      expect(readFileSync(resolve(__dirname, file), 'utf8')).toContain("import '../../../styles/form.css'")
    })

    it('leaves the checkbox’s focus ring to form.css', () => {
      const rings = parseRules({ file: 'StripRows.css', css: readFileSync(resolve(__dirname, 'StripRows.css'), 'utf8') }).filter(rule => rule.selector.includes(':focus-visible'))
      expect(rings.length).toBeGreaterThan(0)
      expect(rings.filter(rule => /\binput\b|check/.test(rule.selector.replaceAll('__input', '')))).toEqual([])
    })
  })

  describe('a key held since before the row', () => {
    const confirm = row('d', { kind: 'pageDialog', text: 'Delete?', answers: ['cancel', 'ok'], takesFocus: true })
    const keyDown = (target: HTMLElement, key: string, repeat: boolean): boolean => {
      const event = createEvent.keyDown(target, { key, repeat })
      Object.defineProperty(event, 'timeStamp', { value: now })
      return fireEvent(target, event)
    }

    it.each(['Enter', ' ', 'Escape'])('%j never answers, a new press does', (key) => {
      render(<StripRows tabId={TAB} rows={[{ row: confirm, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
      const decline = screen.getByRole('button', { name: 'Decline' })
      pass(STRIP_INPUT_GUARD_MS)
      // The browser presses a button for a key that nobody prevented.
      const hit = (repeat: boolean): void => {
        if (keyDown(decline, key, repeat) && key !== 'Escape') fireEvent.click(decline)
      }
      hit(true)
      expect(gateway.answerStrip).not.toHaveBeenCalled()
      hit(false)
      expect(gateway.answerStrip).toHaveBeenCalledExactlyOnceWith({ tabId: TAB, requestId: 'd', answer: 'cancel' })
    })

    it('a held space still types in a sign-in field', () => {
      const signIn = row('s', { kind: 'signIn', text: 'Sign in', answers: ['signIn', 'cancel'], signIn: { username: '', savedPassword: false, insecure: false, rejected: null, remember: 'available' } })
      render(<StripRows tabId={TAB} rows={[{ row: signIn, since: now }]} refused={null} refusedId="r" onEmpty={vi.fn()} />)
      expect(keyDown(screen.getByLabelText('Password'), ' ', true)).toBe(true)
      expect(keyDown(screen.getByLabelText('Password'), 'Enter', true)).toBe(false)
    })
  })
})
