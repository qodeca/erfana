// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Inner steps of the comment window
 * (docs/designs/comments/html-preview-comments.md §10.9; round-3 H1, M6).
 * Moved with the shared half of `commentLive` (spec 024 § 8 C22).
 */
import { renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CommentStepsContext,
  editDraftKey,
  replyDraftKey,
  useInnerStep,
  type CommentSteps
} from './commentLive'

describe('commentLive', () => {
  afterEach(() => vi.restoreAllMocks())

  describe('inner steps', () => {
    function provider(steps: CommentSteps) {
      return function StepsProvider({ children }: { children: ReactNode }) {
        return createElement(CommentStepsContext.Provider, { value: steps }, children)
      }
    }

    it('registers while active, calls the newest cancel, and unregisters when done', () => {
      const unregister = vi.fn()
      const register = vi.fn((_cancel: () => void) => unregister)
      const first = vi.fn()
      const second = vi.fn()
      const { rerender } = renderHook(
        ({ active, cancel }) => useInnerStep(active, cancel),
        {
          initialProps: { active: true, cancel: first },
          wrapper: provider({ register })
        }
      )
      expect(register).toHaveBeenCalledTimes(1)
      // A new cancel function needs no re-registration: the newest is called.
      rerender({ active: true, cancel: second })
      expect(register).toHaveBeenCalledTimes(1)
      register.mock.calls[0][0]()
      expect(second).toHaveBeenCalled()
      expect(first).not.toHaveBeenCalled()
      rerender({ active: false, cancel: second })
      expect(unregister).toHaveBeenCalled()
    })

    it('outside a window there is nothing to register with', () => {
      expect(() => renderHook(() => useInnerStep(true, () => {}))).not.toThrow()
    })
  })

  it('keys drafts per tab, file, thread and message', () => {
    expect(replyDraftKey('p', 'f', 't')).toBe('reply|p|f|t')
    expect(editDraftKey('p', 'f', 't', 'm')).toBe('edit|p|f|t|m')
    expect(editDraftKey('p', 'f', 't1', 'm')).not.toBe(editDraftKey('p', 'f', 't2', 'm'))
  })
})
