// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePreviewSelectAll } from './usePreviewSelectAll'

const platform = vi.hoisted(() => ({ mac: true }))
vi.mock('../../utils/platform', () => ({ isMacOS: () => platform.mac }))

function Tab({ active = true, preview = true }: { active?: boolean; preview?: boolean }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  usePreviewSelectAll(active, () => ref.current)
  return (
    <>
      <nav>
        <button>File in the tree</button>
      </nav>
      <div className="dv-tab" tabIndex={0} data-testid="dock-tab" />
      <textarea aria-label="Terminal" />
      <div className="markdown-editor-panel">
        <button>Toolbar</button>
        <textarea aria-label="Editor" />
        {preview && <div ref={ref}>The document</div>}
      </div>
    </>
  )
}

const selected = (): string => window.getSelection()?.toString() ?? ''
/** Presses the key and says whether the engine may still select the window. */
const press = (target: Element, init: KeyboardEventInit = { metaKey: true }): boolean =>
  fireEvent.keyDown(target, { key: 'a', ...init })

beforeEach(() => {
  platform.mac = true
  window.getSelection()?.removeAllRanges()
})

describe('usePreviewSelectAll', () => {
  it.each([
    ['nowhere', () => document.body],
    ['on the clicked tab', () => screen.getByTestId('dock-tab')],
    ['in the preview', () => screen.getByText('The document')],
    ['on the toolbar', () => screen.getByText('Toolbar')]
  ])('focus %s: selects the document and nothing else', (_name, target) => {
    render(<Tab />)
    expect(press(target())).toBe(false)
    expect(selected()).toBe('The document')
  })

  it.each([
    ['the editor', () => screen.getByLabelText('Editor')],
    ['the terminal', () => screen.getByLabelText('Terminal')],
    ['the file tree', () => screen.getByText('File in the tree')]
  ])('focus in %s: the key is theirs', (_name, target) => {
    render(<Tab />)
    expect(press(target())).toBe(true)
    expect(selected()).toBe('')
  })

  it('a tab behind, and a view without a preview, leave the key alone', () => {
    const { rerender } = render(<Tab active={false} />)
    expect(press(document.body)).toBe(true)
    rerender(<Tab preview={false} />)
    expect(press(document.body)).toBe(true)
  })

  it('an open dialog keeps the key', () => {
    render(
      <>
        <Tab />
        <div role="dialog" aria-modal="true" />
      </>
    )
    expect(press(document.body)).toBe(true)
  })

  it.each([
    ['Shift', { metaKey: true, shiftKey: true }],
    ['Option', { metaKey: true, altKey: true }],
    ['Control', { ctrlKey: true }],
    ['no key', {}]
  ])('on a Mac, A with %s is another key', (_name, init) => {
    render(<Tab />)
    expect(press(document.body, init)).toBe(true)
  })

  it('off a Mac it is Ctrl+A, with Caps Lock too', () => {
    platform.mac = false
    render(<Tab />)
    expect(press(document.body, { metaKey: true })).toBe(true)
    expect(press(document.body, { key: 'A', ctrlKey: true })).toBe(false)
    expect(selected()).toBe('The document')
  })
})
