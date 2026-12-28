// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** A status answer that arrives after the project closed does not bring the Git line back (DT-034). */
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const answers = vi.hoisted(() => [] as Array<(value: unknown) => void>)
vi.mock('../services/gitGateway', () => ({
  gitGateway: { getStatus: () => new Promise((resolve) => answers.push(resolve)) },
  gitWatcherGateway: { start: async () => undefined, stop: async () => undefined, onStateChanged: () => () => undefined },
  gitPollingGateway: { start: async () => undefined, stop: async () => undefined, onPollTriggered: () => () => undefined }
}))
vi.mock('../services/directoryWatchGateway', () => ({ directoryWatchGateway: { onDirectoryChanged: () => () => undefined } }))
vi.mock('../utils/logger', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { useGitStore } from '../stores/useGitStore'
import { useGitStatus } from './useGitStatus'

const STATUS = {
  isGitRepo: true,
  branch: 'main',
  isDetached: false,
  files: [],
  counts: { modified: 1, untracked: 0, deleted: 0, staged: 0, conflicted: 0 },
  truncated: false
}
const answer = (): Promise<void> => act(async () => answers[0](STATUS))

describe('useGitStatus – a late answer', () => {
  beforeEach(() => {
    answers.length = 0
    useGitStore.getState().clear()
  })

  it('shows an answer for the open project', async () => {
    renderHook(() => useGitStatus({ projectPath: '/a' }))
    await answer()
    expect(useGitStore.getState().branch).toBe('main')
  })

  it('drops it once the project closed', async () => {
    const { rerender } = renderHook(({ projectPath }) => useGitStatus({ projectPath }), {
      initialProps: { projectPath: '/a' as string | null }
    })
    rerender({ projectPath: null })
    await answer()
    expect(useGitStore.getState().isGitRepo).toBe(false)
  })

  it('drops it once the tree was mounted anew', async () => {
    renderHook(() => useGitStatus({ projectPath: '/a' })).unmount()
    useGitStore.getState().clear()
    await answer()
    expect(useGitStore.getState().isGitRepo).toBe(false)
  })
})
