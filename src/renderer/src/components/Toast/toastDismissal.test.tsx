// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from './ToastContext'
import { ToastNotification } from './ToastNotification'
import { dismissGlobalToasts, showGlobalToast } from './toastService'

type Change = { oldPath: string | null; newPath: string | null; generation: number }

describe('toasts that no longer hold', () => {
  let changeProject: (change: Change) => void
  const before = (window as unknown as { api: unknown }).api

  beforeEach(() => {
    const file = { onProjectChanged: vi.fn((heard: (change: Change) => void) => ((changeProject = heard), () => undefined)) }
    ;(window as unknown as { api: unknown }).api = { file }
    render(
      <ToastProvider>
        <ToastNotification />
      </ToastProvider>
    )
  })
  afterEach(() => {
    ;(window as unknown as { api: unknown }).api = before
  })

  const fail = (title: string, topic?: string): void =>
    act(() => showGlobalToast({ type: 'error', title, message: 'm', topic }))

  it('takes away only the toasts of the solved topic', () => {
    fail('Save failed: a', 'a')
    fail('Save failed: b', 'b')
    fail('Other')
    act(() => dismissGlobalToasts('a'))
    expect(screen.queryByText('Save failed: a')).toBeNull()
    expect(screen.getByText('Save failed: b')).toBeTruthy()
    expect(screen.getByText('Other')).toBeTruthy()
  })

  it('takes away a toast that stays, and no timed one, when the project changes', () => {
    fail('Old project')
    act(() => showGlobalToast({ type: 'info', title: 'Timed', message: 'm' }))
    act(() => changeProject({ oldPath: '/a', newPath: '/b', generation: 2 }))
    expect(screen.queryByText('Old project')).toBeNull()
    expect(screen.getByText('Timed')).toBeTruthy()
  })

  it('keeps an error from the start of the app when the first project opens', () => {
    fail('Start-up error')
    act(() => changeProject({ oldPath: null, newPath: '/a', generation: 1 }))
    expect(screen.getByText('Start-up error')).toBeTruthy()
  })
})
