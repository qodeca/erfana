// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { describe, expect, it } from 'vitest'
import { useKeepRowFocus } from './useKeepRowFocus'

function List({ paths }: { paths: readonly string[] }): JSX.Element {
  const list = useRef<HTMLUListElement>(null)
  const keep = useKeepRowFocus(paths, () => list.current?.querySelector<HTMLElement>('li:last-of-type button')?.focus())
  return (
    <>
      <ul ref={list} {...keep}>
        {paths.map((path) => (
          <li key={path} data-path={path}>
            <button>{path}</button>
          </li>
        ))}
        <button>no row</button>
      </ul>
      <button>outside</button>
    </>
  )
}

const focus = (name: string): void => screen.getByRole('button', { name }).focus()

describe('useKeepRowFocus', () => {
  it('goes to the last row that is left when the focused row is taken away', () => {
    const { rerender } = render(<List paths={['a', 'b', 'c']} />)
    focus('c')
    rerender(<List paths={['a', 'b']} />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'b' }))
  })

  it.each([
    ['another row is taken away', 'a', ['a', 'b'], 'a'],
    ['the focus is outside the list', 'outside', ['a', 'b'], 'outside']
  ])('leaves the focus alone when %s', (_case, focused, left, expected) => {
    const { rerender } = render(<List paths={['a', 'b', 'c']} />)
    focus(focused)
    rerender(<List paths={left} />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: expected }))
  })

  it.each([
    ['the focus left the row before', () => { focus('c'); screen.getByRole('button', { name: 'c' }).blur() }, ['a', 'b']],
    ['no row had it', () => { focus('no row'); screen.getByRole('button', { name: 'no row' }).blur() }, ['a', 'b']],
    ['no row is left', () => focus('c'), []]
  ])('takes no focus when %s', (_case, before, left) => {
    const { rerender } = render(<List paths={['a', 'b', 'c']} />)
    before()
    rerender(<List paths={left} />)
    expect(document.activeElement).toBe(document.body)
  })

  it('takes no focus while the row that had it is still there', () => {
    const { rerender } = render(<List paths={['a', 'b', 'c']} />)
    focus('a')
    // The row keeps its path, but its button goes: the browser drops the focus with no blur
    screen.getByRole('button', { name: 'a' }).replaceWith()
    rerender(<List paths={['a', 'b']} />)
    expect(document.activeElement).toBe(document.body)
  })
})
