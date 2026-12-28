// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The saved sidebar widths over project opens and closes, on the real dockview split view.
 *
 * The right activity bar comes and goes with the project, so the room for the panels changes each time. jsdom has
 * no layout: the test says how wide the room is, and delivers dockview's own late resize as the browser would.
 */
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const seen = vi.hoisted(() => ({ projectPath: null as string | null }))
vi.mock('../Panels/ProjectPanel', () => ({ ProjectPanel: () => null }))
vi.mock('../Panels/TerminalPanel', () => ({ TerminalPanel: () => null }))
vi.mock('./components', () => ({ EditorAreaSplitPanel: () => null }))
vi.mock('../ActivityBar/ActivityBar', () => ({
  ActivityBar: ({ side, onPanelClick }: { side: string; onPanelClick: (id: string) => void }) =>
    side === 'right' ? <button onClick={() => onPanelClick('terminal')}>Terminal</button> : null
}))
vi.mock('../../context/ProjectManagementContext', () => ({ useProjectManagementContext: () => ({ projectPath: seen.projectPath }) }))
vi.mock('../../hooks/useAutoOpenTerminal', () => ({ useAutoOpenTerminal: () => undefined }))
vi.mock('../../hooks/useSplitterDragFreeze', () => ({ useSplitterDragFreeze: () => undefined }))
vi.mock('../../services/fileGateway', () => ({ fileGateway: { onProjectChanged: () => () => undefined } }))
vi.mock('../../utils/logger', () => ({ logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { useActivityBarStore } from '../../stores/useActivityBarStore'
import { AppDockLayout } from './AppDockLayout'

const WINDOW_WIDTH = 1400
const ACTIVITY_BAR = 48
const HEIGHT = 800
const TERMINAL = 437
const PROJECT = 300

/** The room for the panels: the right activity bar takes its part while a project is open. */
const room = (): number => WINDOW_WIDTH - (seen.projectPath === null ? 0 : ACTIVITY_BAR)

const saved = (): { terminal: number; project: number } => {
  const { rightWidth, leftWidth } = useActivityBarStore.getState()
  return { terminal: rightWidth, project: leftWidth }
}

/** dockview's own observer: it hears of the new room a frame after React has drawn. */
async function deliverResize(): Promise<void> {
  const splitView = document.querySelector('.app-dock-content')!.firstElementChild!
  const { instances } = globalThis.ResizeObserver as unknown as {
    instances: Array<{ observed: unknown[]; trigger: (entries: unknown[]) => void }>
  }
  const own = instances.filter((observer) => observer.observed.some((el) => el instanceof Node && splitView.contains(el)))
  expect(own.length).toBeGreaterThan(0)
  await act(async () => {
    for (const observer of own) observer.trigger([{ target: observer.observed[0], contentRect: { width: room(), height: HEIGHT } }])
    await new Promise((resolve) => requestAnimationFrame(resolve))
  })
}

async function mount(): Promise<{ show: (projectPath: string | null) => Promise<void>; clickTerminal: () => Promise<void> }> {
  const view = render(<AppDockLayout />)
  await deliverResize()
  return {
    show: async (projectPath) => {
      seen.projectPath = projectPath
      view.rerender(<AppDockLayout />)
      await deliverResize()
    },
    clickTerminal: async () => {
      act(() => view.getByText('Terminal').click())
      await deliverResize()
    }
  }
}

beforeEach(() => {
  seen.projectPath = null
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(room)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(HEIGHT)
  // dockview drops a resize of an element that is not drawn.
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body)
  useActivityBarStore.setState({ leftActivePanel: 'project', rightActivePanel: 'terminal', leftWidth: PROJECT, rightWidth: TERMINAL, terminalExpanded: false })
})

afterEach(() => vi.restoreAllMocks())

describe('AppDockLayout – the saved widths', () => {
  // Regression: without `fitToContainer` the late resize was shared out in proportion, and the smaller width was saved.
  it('stay the same over several project opens and closes', async () => {
    const { show } = await mount()
    for (const project of ['/a', '/b', '/c', '/d']) {
      await show(project)
      expect(saved()).toEqual({ terminal: TERMINAL, project: PROJECT })
      await show(null)
      expect(saved()).toEqual({ terminal: TERMINAL, project: PROJECT })
    }
  })

  // Regression: without the minimum check the 0 of a hidden panel became the saved width.
  it('a hidden terminal does not store its width of 0, and the next project opens at the saved width', async () => {
    const { show, clickTerminal } = await mount()
    await show('/a')
    await clickTerminal()
    expect(useActivityBarStore.getState().rightActivePanel).toBeNull()
    expect(saved().terminal).toBe(TERMINAL)
    await show(null)
    await show('/b')
    expect(saved().terminal).toBe(TERMINAL)
    await clickTerminal()
    expect(useActivityBarStore.getState().rightActivePanel).toBe('terminal')
    expect(saved().terminal).toBe(TERMINAL)
  })
})
