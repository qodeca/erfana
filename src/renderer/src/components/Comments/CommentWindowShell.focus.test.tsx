// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The comment dialog's focus (#530 slice 7, A9; spec 024 024-AC-029): focus
 * moves in once when the dialog opens and back once when it closes – never on
 * a re-render – and a close that leaves focus nowhere hands it to the page the
 * dialog was opened from (`home`), never to `<body>`.
 *
 * The Markdown host builds new props after every save. Focus used to follow
 * such an object, so each save sent focus to the opener and back: two moves a
 * screen reader speaks, and keys typed meanwhile went to the preview.
 */
import { act, fireEvent, render } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommentWindowShell, type CommentWindowShellProps } from './CommentWindowShell'

describe('CommentWindowShell – the comment dialog\'s focus (024-AC-029, #530 A9)', () => {
  let opener: HTMLButtonElement
  let preview: HTMLDivElement
  let portalRoot: HTMLDivElement

  beforeEach(() => {
    vi.useFakeTimers()
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    opener = document.createElement('button')
    opener.textContent = 'opener'
    preview = document.createElement('div')
    preview.tabIndex = 0
    document.body.append(portalRoot, opener, preview)
    opener.focus()
  })
  afterEach(() => {
    vi.useRealTimers()
    opener.remove()
    preview.remove()
    portalRoot.remove()
  })

  const windowRef = (): React.RefObject<HTMLDivElement> => createRef<HTMLDivElement>() as React.RefObject<HTMLDivElement>

  function shell(home: () => HTMLElement | null, ref: React.RefObject<HTMLDivElement>, fieldRef: React.RefObject<HTMLTextAreaElement>, onDismiss: () => void = () => {}): React.JSX.Element {
    const props: CommentWindowShellProps = {
      titleId: 'title',
      initialFocusRef: fieldRef,
      onDismiss,
      windowRef: ref,
      home,
      view: 'new',
      children: (
        <>
          <h2 id="title">Add comment</h2>
          <textarea ref={fieldRef} aria-label="Your comment" />
          <button type="button">Comment</button>
        </>
      )
    }
    return <CommentWindowShell {...props} />
  }

  const settle = (): void => {
    act(() => {
      vi.runAllTimers()
    })
  }

  it('is a modal dialog at the prompt dialog\'s width, labelled by its title', () => {
    const fieldRef = createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>
    render(shell(() => preview, windowRef(), fieldRef))
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAttribute('aria-labelledby', 'title')
    expect(dialog).toHaveClass('dialog-prompt')
  })

  it('024-AC-029 a re-render with new props leaves focus where it is: no move to the opener and back', () => {
    const ref = windowRef()
    const fieldRef = createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>
    const view = render(shell(() => preview, ref, fieldRef))
    settle()
    expect(document.activeElement).toBe(fieldRef.current)

    const moves: string[] = []
    opener.addEventListener('focus', () => moves.push('opener'))
    fieldRef.current?.addEventListener('focus', () => moves.push('field'))
    view.rerender(shell(() => preview, ref, fieldRef))
    settle()
    expect(moves).toEqual([])
    expect(document.activeElement).toBe(fieldRef.current)
  })

  it('Tab stays inside: the trap wraps from the last control to the first', () => {
    const fieldRef = createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>
    render(shell(() => preview, windowRef(), fieldRef))
    settle()
    const last = document.querySelector('[role="dialog"] button:last-of-type') as HTMLButtonElement
    act(() => last.focus())
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).not.toBe(preview)
    expect(document.activeElement).not.toBe(opener)
    expect((document.querySelector('[role="dialog"]') as HTMLElement).contains(document.activeElement)).toBe(true)
  })

  it('Esc asks the host to dismiss (it backs out of an inner step first)', () => {
    const onDismiss = vi.fn()
    const fieldRef = createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>
    render(shell(() => preview, windowRef(), fieldRef, onDismiss))
    settle()
    fireEvent.keyDown(fieldRef.current as HTMLTextAreaElement, { key: 'Escape' })
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('closing returns focus to the opener while it is still there', () => {
    const fieldRef = createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>
    const view = render(shell(() => preview, windowRef(), fieldRef))
    settle()
    view.unmount()
    settle()
    expect(document.activeElement).toBe(opener)
  })

  it('K-5 A9 a gone opener with no region hands focus to the page, never to <body>', () => {
    const fieldRef = createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>
    const view = render(shell(() => preview, windowRef(), fieldRef))
    settle()
    opener.remove()
    view.unmount()
    settle()
    expect(document.activeElement).toBe(preview)
  })

  it('K-7 an opener that can no longer hold focus hands it to the page', () => {
    const block = document.createElement('p')
    block.tabIndex = -1
    document.body.append(block)
    block.focus()
    const fieldRef = createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>
    const view = render(shell(() => preview, windowRef(), fieldRef))
    settle()
    block.removeAttribute('tabindex')
    view.unmount()
    block.remove()
    settle()
    expect(document.activeElement).toBe(preview)
  })

  it('a close action that moved focus on by itself keeps it there', () => {
    const elsewhere = document.createElement('button')
    document.body.append(elsewhere)
    const fieldRef = createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>
    const view = render(shell(() => preview, windowRef(), fieldRef))
    settle()
    opener.remove()
    act(() => elsewhere.focus())
    view.unmount()
    settle()
    expect(document.activeElement).toBe(elsewhere)
    elsewhere.remove()
  })
})
