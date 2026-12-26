// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Welcome panel grows up to the full height of the Home tab and shows as
 * many recent projects as fit. jsdom does no layout, so the heights are stubbed:
 * a row is 50 px, everything around the list 200 px, gaps and padding 0.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { WelcomePanel } from './WelcomePanel'
import { TEST_IDS, getDynamicTestId } from '../../constants/testids'

const ROW = 50
const AROUND = 200
const PROJECTS = Array.from({ length: 20 }, (_, i) => ({ path: `/path/p${i + 1}`, name: `p${i + 1}`, lastOpened: 1000 - i }))

const mockGetRecentProjects = vi.fn()
const mockRemoveRecentProject = vi.fn()
const mockHandleOpenProjectByPath = vi.fn()
const mockState = { isProjectChanging: false }

vi.mock('../../stores/useProjectStore', () => ({
  useProjectStore: (selector: (state: { isProjectChanging: boolean }) => boolean) => selector(mockState)
}))

vi.mock('../../context/ProjectManagementContext', () => ({
  useOpenProjectByPath: () => ({ handleOpenProjectByPath: mockHandleOpenProjectByPath }),
  useProjectManagementContext: () => ({
    projectPath: null,
    handleOpenProject: vi.fn(),
    isSwitchingProject: false
  })
}))

vi.mock('../../hooks/useImport', () => ({
  useImport: () => ({ isImporting: false, importFile: vi.fn() })
}))

vi.mock('../../components/Toast/toastService', () => ({
  showGlobalToast: vi.fn()
}))

const mockApi = {
  settings: {
    getRecentProjects: mockGetRecentProjects,
    removeRecentProject: mockRemoveRecentProject
  },
  file: { onProjectChanged: vi.fn((_onChange: () => void) => vi.fn()) }
}
const originalApi = (window as unknown as { api?: typeof mockApi }).api

const dockviewProps = {
  api: {} as never,
  containerApi: {} as never,
  params: {},
  group: {} as never,
  title: 'Welcome'
}


let homeHeight = 0
let resized: Array<() => void> = []

function resizeTo(height: number): void {
  homeHeight = height
  act(() => resized.forEach((callback) => callback()))
}
const names = (): string[] =>
  screen.getAllByRole('listitem').map((row) => row.querySelector('.recent-project-name')?.textContent ?? '')
const list = (): HTMLElement => screen.getByTestId(TEST_IDS.WELCOME_RECENT_PROJECTS)
const openButton = (path: string): HTMLElement =>
  screen.getByTestId(getDynamicTestId(TEST_IDS.WELCOME_RECENT_PROJECT_BTN_OPEN, path))

async function renderAt(height: number, projects = PROJECTS): Promise<void> {
  homeHeight = height
  mockGetRecentProjects.mockResolvedValue({ success: true, projects })
  render(<WelcomePanel {...dockviewProps} />)
  await screen.findByText('p1')
}

beforeEach(() => {
  vi.clearAllMocks()
  resized = []
  ;(window as unknown as { api: typeof mockApi }).api = mockApi
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized.push(callback)
      }
      observe(): void {}
      disconnect(): void {}
    }
  )
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('welcome-panel') ? homeHeight : 0
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    const listHeight = (ul: HTMLElement): number => ul.children.length * ROW
    if (homeHeight === 0) return 0
    if (this.classList.contains('recent-project-item')) return ROW
    if (this.classList.contains('recent-projects-list')) return listHeight(this)
    if (this.classList.contains('welcome-content')) return AROUND + listHeight(this.querySelector('ul') as HTMLElement)
    return 0
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ;(window as unknown as { api?: typeof mockApi }).api = originalApi
})

describe('WelcomePanel – as many recent projects as fit', () => {
  it('shows the newest ones that fit, more in a taller window and fewer in a lower one', async () => {
    await renderAt(AROUND + 6 * ROW)
    expect(names()).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'])
    resizeTo(AROUND + 9 * ROW)
    expect(names()).toHaveLength(9)
    resizeTo(AROUND + 3 * ROW + ROW - 1)
    expect(names()).toEqual(['p1', 'p2', 'p3'])
  })

  it('never stretches the list over the left-over height: the rows keep their normal gap', async () => {
    await renderAt(AROUND + 2 * ROW + ROW - 1)
    expect(names()).toEqual(['p1', 'p2'])
    expect(list()).not.toHaveAttribute('style')
  })

  it('stays as small as its projects when all of them fit', async () => {
    await renderAt(AROUND + 9 * ROW, PROJECTS.slice(0, 2))
    expect(names()).toEqual(['p1', 'p2'])
  })

  it('shows one project in a window too low for any', async () => {
    await renderAt(AROUND - 50)
    expect(names()).toEqual(['p1'])
  })

  it('keeps its rows while the Home tab is hidden and has no size', async () => {
    await renderAt(AROUND + 4 * ROW)
    resizeTo(0)
    expect(names()).toHaveLength(4)
  })

  it('hands the focus to the last row left when its row no longer fits', async () => {
    await renderAt(AROUND + 6 * ROW)
    act(() => openButton('/path/p6').focus())
    resizeTo(AROUND + 3 * ROW)
    expect(document.activeElement).toBe(openButton('/path/p3'))
  })

  it('takes no focus when it was not in the list', async () => {
    await renderAt(AROUND + 6 * ROW)
    resizeTo(AROUND + 3 * ROW)
    expect(document.activeElement).toBe(document.body)
  })
})
