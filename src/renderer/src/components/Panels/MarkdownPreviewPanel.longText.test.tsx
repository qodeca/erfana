// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A long Markdown text: building its page stops the window, so "Loading…" must
 * be drawn before that starts (G-11 of the 0.24.1 discovery test, DT-001).
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { NO_FRAME_MS } from './afterPaint'
import { SLOW_PAGE_CHARS } from './fileLoadingCopy'
import { MarkdownPreviewPanel } from './MarkdownPreviewPanel'

vi.mock('monaco-editor', () => ({}))
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('../Dialog', () => ({ useDialog: () => ({ showConfirm: vi.fn() }) }))
/** What the window showed at the moment the page started to be built. */
const builtOver = vi.hoisted(() => [] as { sign: string | null; frames: number }[])
let frames = 0
vi.mock('../Editor/MarkdownPreview', async () => {
  const { forwardRef } = await import('react')
  return {
    MarkdownPreview: forwardRef(function PageStandIn() {
      if (screen.queryByTestId('page') === null) builtOver.push({ sign: document.querySelector('[role="status"]')?.textContent ?? null, frames })
      return <div data-testid="page" />
    })
  }
})

const PATH = '/project/long.md'
const LINE = 'Loading long.md… This file is long, so Erfana may not respond for a moment.'
const LONG = 'word '.repeat(SLOW_PAGE_CHARS / 5)

let tab: FileTabHarness
let drawFrame: () => void

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  ;(window as unknown as { api: unknown }).api = { file: { getProjectPath: async () => '/project', exists: async () => true } }
  builtOver.length = 0
  frames = 0
  const waiting: FrameRequestCallback[] = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => waiting.push(callback))
  drawFrame = () => {
    frames++
    for (const callback of waiting.splice(0)) callback(0)
  }
})
afterEach(() => {
  tab.restore()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
async function open(content: string): Promise<void> {
  tab = installFileTab(PATH, content)
  render(<MarkdownPreviewPanel {...fileTabProps({ filePath: PATH, panelId: 'markdown-long' })} />)
  await pass(0)
}

it('says "Loading…" at once and builds the page only after that was drawn', async () => {
  await open(LONG)
  expect(screen.getByRole('status')).toHaveTextContent(LINE)
  expect(builtOver).toEqual([])

  act(() => drawFrame())
  expect(builtOver, 'the frame callback runs before the drawing').toEqual([])
  await pass(0)
  expect(builtOver).toEqual([{ sign: LINE, frames: 1 }])
  expect(screen.getByTestId('page')).toBeInTheDocument()
  expect(screen.queryByText(LINE)).toBeNull()
})

it('builds the page of a shorter text at once, with no words before it', async () => {
  await open(LONG.slice(1))
  expect(builtOver).toEqual([{ sign: '', frames: 0 }])
  expect(screen.getByTestId('page')).toBeInTheDocument()
})

it('does not wait for ever in a window that draws no frames', async () => {
  await open(LONG)
  await pass(NO_FRAME_MS)
  expect(screen.getByTestId('page')).toBeInTheDocument()
})

it('Try again shows the words in place of the error', async () => {
  tab = installFileTab(PATH, LONG)
  tab.disk.remove(PATH, { silent: true })
  render(<MarkdownPreviewPanel {...fileTabProps({ filePath: PATH, panelId: 'markdown-long' })} />)
  await pass(0)
  const again = screen.getByRole('button', { name: 'Try again' })
  tab.disk.write(PATH, LONG, { silent: true })
  fireEvent.click(again)
  await pass(0)
  expect(screen.getByRole('status')).toHaveTextContent(LINE)
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
})
