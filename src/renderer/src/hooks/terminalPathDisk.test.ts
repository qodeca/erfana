// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** How much one hovered row may ask main. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Terminal } from '@xterm/xterm'

const { validatePath, windows } = vi.hoisted(() => ({ validatePath: vi.fn(), windows: { value: false } }))
vi.mock('../services/fileGateway', () => ({ fileGateway: { validatePath } }))
vi.mock('../services/projectGeneration', () => ({ getLastSeenProjectGeneration: () => 1 }))
vi.mock('../utils/logger', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../utils/platform', () => ({ isMacOS: () => false, isWindows: () => windows.value }))

import { createFilenameIndex } from '../utils/filenameIndex'
import { findRowLinks } from './terminalRowLinks'
import { MAX_QUESTIONS_PER_ROW, RowQuestions } from './terminalPathDisk'

const asked = (): string[] => validatePath.mock.calls.map(([{ filePath }]) => filePath)

/** The links of the first of these rows. */
function linksOf(rows: string[]) {
  const getLine = (i: number) => (i in rows ? { isWrapped: false, translateToString: () => rows[i] } : undefined)
  const terminal = { cols: 4000, buffer: { active: { getLine } } } as unknown as Terminal
  const where = { getCwd: async () => '/w', projectRoot: '/w', files: [], treeTruncated: false, getIndex: createFilenameIndex }
  return findRowLinks(terminal, 1, where, { onFileOpen: vi.fn() })
}

beforeEach(() => {
  windows.value = false
  validatePath.mockReset().mockResolvedValue({ exists: false })
})

describe('the questions of a row', () => {
  it('are at most a hundred, however many paths it names', async () => {
    const names = Array.from({ length: 300 }, (_, i) => `limit/a${i}.md`)
    expect(await linksOf([names.join(' ')])).toEqual([])
    expect(asked().length).toBeGreaterThan(MAX_QUESTIONS_PER_ROW / 2)
    expect(asked().length).toBeLessThanOrEqual(MAX_QUESTIONS_PER_ROW)
  })

  it('go to the plain paths first, before the guesses at names with spaces', async () => {
    const path = 'last/real.md'
    validatePath.mockImplementation(async ({ filePath }) => ({ exists: filePath === `/w/${path}`, absolutePath: filePath }))
    const links = await linksOf([`${'x/y z '.repeat(60)}${path}`])
    expect(links.map(({ text }) => text)).toEqual([path])
    expect(asked()[0]).toBe(`/w/${path}`)
  })

  it('are asked once, also by two rows at the same time', async () => {
    let answer!: (found: { exists: boolean }) => void
    validatePath.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const [first, second] = [new RowQuestions(), new RowQuestions()]
    const answers = Promise.all([first.ask('/shared/a.md'), second.ask('/shared/a.md')])
    answer({ exists: true })
    expect((await answers).map(({ exists }) => exists)).toEqual([true, true])
    expect(validatePath).toHaveBeenCalledTimes(1)
  })

  it('are asked again after a failure', async () => {
    validatePath.mockRejectedValueOnce(new Error('busy')).mockResolvedValue({ exists: true })
    const ask = (): Promise<{ exists: boolean }> => new RowQuestions().ask('/failed/a.md')
    expect((await ask()).exists).toBe(false)
    expect((await ask()).exists).toBe(true)
  })

  it('are all still answered from memory when the pointer comes back to the row', async () => {
    const row = [Array.from({ length: 300 }, (_, i) => `memory/a${i}.md`).join(' ')]
    await linksOf(row)
    const before = asked().length
    await linksOf(row)
    expect(asked()).toHaveLength(before)
  })

  it('never name a file with a colon on Windows, which has none', async () => {
    windows.value = true
    await new RowQuestions().ask('C:/work/a.ts:12')
    expect(validatePath).not.toHaveBeenCalled()
    await new RowQuestions().ask('C:/work/a.ts')
    expect(validatePath).toHaveBeenCalledTimes(1)
  })
})
