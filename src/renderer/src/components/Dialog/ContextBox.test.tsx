// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The dialog's context box (#530 slice 6, F11, T17): picture, name, place, target. */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ContextBox } from './ContextBox'

describe('ContextBox', () => {
  it('without a picture is the text-only box: the name and the place, nothing hidden from a reader', () => {
    const { container } = render(<ContextBox name="the selected words" place="notes.md, lines 4–9" testId="box" />)
    const box = screen.getByTestId('box')
    expect(box).toHaveClass('erf-context-box', 'erf-context-box--text')
    expect(box).toHaveTextContent('the selected words')
    expect(box).toHaveTextContent('notes.md, lines 4–9')
    expect(container.querySelector('.erf-context-box__picture')).toBeNull()
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('draws an image picture as decoration – empty alt, hidden from a reader – with the outline in fractions of the frame', () => {
    const { container } = render(
      <ContextBox picture={{ kind: 'image', src: 'data:image/png;base64,AAAA', outline: { x: 0.25, y: 0.1, width: 0.5, height: 0.8 } }} name="button.cta" />
    )
    const picture = container.querySelector('.erf-context-box__picture') as HTMLElement
    expect(picture).toHaveAttribute('aria-hidden', 'true')
    const image = picture.querySelector('img') as HTMLImageElement
    expect(image).toHaveAttribute('alt', '')
    expect(image).toHaveAttribute('src', 'data:image/png;base64,AAAA')
    expect(screen.queryByRole('img')).toBeNull()
    const outline = picture.querySelector('.erf-context-box__outline') as HTMLElement
    expect(outline.style.left).toBe('25%')
    expect(outline.style.top).toBe('10%')
    expect(outline.style.width).toBe('50%')
    expect(outline.style.height).toBe('80%')
    expect(container.querySelector('.erf-context-box--text')).toBeNull()
  })

  it('an image without an outline draws none; a node picture renders its node, hidden too', () => {
    const { container, rerender } = render(<ContextBox picture={{ kind: 'image', src: 'data:image/png;base64,AAAA' }} name="x" />)
    expect(container.querySelector('.erf-context-box__outline')).toBeNull()
    rerender(<ContextBox picture={{ kind: 'node', node: <span data-testid="clone">clone</span> }} name="Paragraph" />)
    expect(screen.getByTestId('clone').closest('[aria-hidden="true"]')).not.toBeNull()
  })

  it('omits an empty place, and shows where Send goes – a warning with its icon for a bare shell or no terminal', () => {
    const { container, rerender } = render(<ContextBox name="x" place="" target={{ text: 'Sends to Terminal · claude', warn: false }} />)
    const lines = () => container.querySelectorAll('.erf-context-box__line')
    expect(lines()).toHaveLength(1)
    expect(lines()[0]).toHaveTextContent('Sends to Terminal · claude')
    expect(lines()[0]).not.toHaveClass('erf-context-box__line--warn')
    expect(lines()[0].querySelector('svg')).toBeNull()
    const warning = 'Terminal is running zsh, not an agent. Start your agent there before you send.'
    rerender(<ContextBox name="x" target={{ text: warning, warn: true }} />)
    expect(lines()[0]).toHaveClass('erf-context-box__line--warn')
    expect(lines()[0]).toHaveTextContent(warning)
    expect(lines()[0].querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('a thread adds its count under the place, before any target line; an empty detail draws no line', () => {
    const { container, rerender } = render(<ContextBox name="Section" place="styled.html, line 234" detail="2 comments" />)
    const lines = () => [...container.querySelectorAll('.erf-context-box__line')].map(line => line.textContent)
    expect(lines()).toEqual(['styled.html, line 234', '2 comments'])
    rerender(<ContextBox name="Section" place="styled.html, line 234" detail="" />)
    expect(lines()).toEqual(['styled.html, line 234'])
  })

  it('writes the name and the place in their own direction', () => {
    render(<ContextBox name="مرحبا" place="ملف.md" />)
    expect(screen.getByText('مرحبا')).toHaveAttribute('dir', 'auto')
    expect(screen.getByText('ملف.md')).toHaveAttribute('dir', 'auto')
  })
})
