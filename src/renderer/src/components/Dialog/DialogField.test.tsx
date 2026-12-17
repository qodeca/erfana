// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The dialog's field (#530 slice 6, F11; Form controls card): label, error,
 * helper, the counter and its spoken crossings – the 3,600 line included.
 */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { DialogField, counterLevel } from './DialogField'

describe('counterLevel', () => {
  it('warns from the line itself and stops at the limit (0, one below, at, max, past)', () => {
    expect(counterLevel(0, 4000, 3600)).toBe('ok')
    expect(counterLevel(3599, 4000, 3600)).toBe('ok')
    expect(counterLevel(3600, 4000, 3600)).toBe('near')
    expect(counterLevel(3999, 4000, 3600)).toBe('near')
    expect(counterLevel(4000, 4000, 3600)).toBe('limit')
    expect(counterLevel(4001, 4000, 3600)).toBe('limit')
  })
})

function renderField(props: Partial<Parameters<typeof DialogField>[0]> = {}) {
  const onChange = vi.fn()
  const view = render(<DialogField id="f" label="Your question" value="" onChange={onChange} {...props} />)
  return { onChange, ...view }
}

const field = (): HTMLElement => screen.getByRole('textbox', { name: /Your question/ })
const live = (container: HTMLElement): HTMLElement => container.querySelector('.erf-field__live') as HTMLElement

describe('DialogField', () => {
  it('labels the field, marks an optional one, and reports every edit', () => {
    const { onChange } = renderField({ optional: true })
    expect(screen.getByText('(optional)')).toHaveClass('erf-field__optional')
    fireEvent.change(field(), { target: { value: 'why?' } })
    expect(onChange).toHaveBeenCalledExactlyOnceWith('why?')
    expect(field()).toHaveAttribute('rows', '4')
    expect(field()).toHaveAttribute('maxlength', '4000')
  })

  it('describes the field by the error, then the helper, then the counter', () => {
    renderField({ error: 'Type an instruction first.', helper: 'Saves into README.md.' })
    expect(field()).toHaveAttribute('aria-describedby', 'f-error f-helper f-counter')
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('Saves into README.md.')).toHaveAttribute('id', 'f-helper')
  })

  it('without an error or helper is described by the counter alone and is not invalid', () => {
    renderField({ error: '' })
    expect(field()).toHaveAttribute('aria-describedby', 'f-counter')
    expect(field()).not.toHaveAttribute('aria-invalid')
    expect(document.getElementById('f-error')).toBeNull()
  })

  it('makes the error an alert only when asked (a send\'s refusal)', () => {
    const { rerender } = renderField({ error: 'Type an instruction first.' })
    expect(screen.queryByRole('alert')).toBeNull()
    rerender(<DialogField id="f" label="Your question" value="" onChange={vi.fn()} error="Prompt not sent." errorAlert />)
    expect(screen.getByRole('alert')).toHaveTextContent('Prompt not sent.')
  })

  it('#530: the counter warns AT 3,600 and says so once, then says the limit at 4,000; a step down says nothing', () => {
    const { container, rerender } = renderField({ value: 'a'.repeat(3599) })
    const counter = (): HTMLElement => document.getElementById('f-counter') as HTMLElement
    expect(counter()).toHaveTextContent('3,599 / 4,000')
    expect(counter()).not.toHaveClass('erf-field__counter--near')
    expect(live(container)).toHaveAttribute('aria-live', 'polite')
    expect(live(container)).toHaveTextContent('')

    rerender(<DialogField id="f" label="Your question" value={'a'.repeat(3600)} onChange={vi.fn()} />)
    expect(counter()).toHaveClass('erf-field__counter--near')
    expect(counter().querySelector('svg')).not.toBeNull()
    expect(live(container)).toHaveTextContent('400 characters left')

    // Typing on inside the band does not repeat it.
    rerender(<DialogField id="f" label="Your question" value={'a'.repeat(3700)} onChange={vi.fn()} />)
    expect(live(container)).toHaveTextContent('400 characters left')

    rerender(<DialogField id="f" label="Your question" value={'a'.repeat(4000)} onChange={vi.fn()} />)
    expect(counter()).toHaveClass('erf-field__counter--over')
    expect(live(container)).toHaveTextContent('Character limit reached: 4,000')

    rerender(<DialogField id="f" label="Your question" value="a" onChange={vi.fn()} />)
    expect(counter()).not.toHaveClass('erf-field__counter--near')
    expect(live(container)).toHaveTextContent('')
  })

  it('honours a smaller limit and warning line, and is read-only while busy', () => {
    renderField({ value: 'abcde', maxLength: 10, warnAt: 5, readOnly: true })
    expect(document.getElementById('f-counter')).toHaveClass('erf-field__counter--near')
    expect(field()).toHaveAttribute('readonly')
  })
})
