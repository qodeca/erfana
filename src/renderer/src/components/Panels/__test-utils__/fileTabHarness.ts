// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** A file tab in a test: the fake disk it reads, a dockview tab to sit in, and a record of the tabs it opens. */
import { cleanup } from '@testing-library/react'
import type { DockviewApi, IDockviewPanelProps } from 'dockview'
import { vi, type Mock } from 'vitest'
import { realClock } from '../../../../../shared/clock'
import { FakeDisk } from '../../../../../shared/freshness/__test__/fakeDisk'
import { FakeSource } from '../../../../../shared/freshness/__test__/fakeSource'
import { setFreshnessEnvironmentForTests, setPausableSourceForTests } from '../../../services/freshness/windowFreshness'
import { useProjectStore } from '../../../stores/useProjectStore'

export interface FileTabHarness {
  readonly disk: FakeDisk
  readonly source: FakeSource
  /** dockview's `addPanel`: the tabs that were opened. */
  readonly addPanel: Mock
  readonly restore: () => void
}

/** Installs a disk with one file, and an empty editor area. */
export function installFileTab(path: string, content: string): FileTabHarness {
  const disk = new FakeDisk(realClock)
  disk.write(path, content, { silent: true })
  const source = new FakeSource(disk)
  let nextId = 0
  const restorePausable = setPausableSourceForTests(source)
  const restoreTrackers = setFreshnessEnvironmentForTests({
    source,
    clock: realClock,
    newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`,
    onCheck: () => () => {}
  })
  const addPanel = vi.fn(() => ({ api: { setActive: vi.fn() }, group: { focus: vi.fn() } }))
  useProjectStore.setState({ dockviewApi: { getPanel: () => undefined, panels: [], addPanel } as unknown as DockviewApi })
  return {
    disk,
    source,
    addPanel,
    restore: () => {
      cleanup() // unmount first: a tab that starts to follow its file after the restore asks the real bridge
      restoreTrackers()
      restorePausable()
      useProjectStore.setState({ dockviewApi: null })
    }
  }
}

/** The props dockview gives the tab in front – or, with `isActive: false`, a tab in the group beside it. */
export function fileTabProps<P extends object>(params: P, { isActive = true }: { isActive?: boolean } = {}): IDockviewPanelProps<P> {
  const api = {
    id: 'tab',
    isActive,
    isVisible: true,
    setTitle: vi.fn(),
    close: vi.fn(),
    onDidActiveChange: () => ({ dispose: () => {} }),
    onDidVisibilityChange: () => ({ dispose: () => {} })
  }
  return { api, params } as unknown as IDockviewPanelProps<P>
}
