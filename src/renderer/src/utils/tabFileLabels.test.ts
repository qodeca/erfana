// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** {@link labelTabFiles}: two files with one name can be told apart in a question; a unique name stays short (UX-2). */
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fileGateway } from '../services/fileGateway'
import { useProjectStore } from '../stores/useProjectStore'
import { getBasename } from './fileUtils'
import { labelTabFiles } from './tabFileLabels'

vi.mock('../services/fileGateway', () => ({ fileGateway: { getProjectPath: vi.fn() } }))

/** Labels the tabs of these files; a tab's id is its file's path. */
async function labels(...paths: string[]): Promise<string[]> {
  const dockviewApi = { getPanel: (id: string) => ({ params: { filePath: id } }) }
  useProjectStore.setState({ dockviewApi: dockviewApi as unknown as DockviewApi })
  return paths.map(await labelTabFiles(paths, getBasename))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(fileGateway.getProjectPath).mockResolvedValue('/proj')
})
afterEach(() => useProjectStore.setState({ dockviewApi: null }))

it('keeps unique names, and does not ask for the project', async () => {
  expect(await labels('/proj/docs/a.md', '/proj/b.md')).toEqual(['a.md', 'b.md'])
  expect(fileGateway.getProjectPath).not.toHaveBeenCalled()
})

it('names the folder of files with the same name only', async () => {
  expect(await labels('/proj/docs/README.md', '/proj/b.md', '/proj/README.md', '/proj/src/ui/README.md')).toEqual([
    'docs/README.md',
    'b.md',
    'README.md',
    'src/ui/README.md'
  ])
})

it('shows Windows paths from the project too', async () => {
  vi.mocked(fileGateway.getProjectPath).mockResolvedValue('C:\\proj')
  expect(await labels('C:\\proj\\docs\\README.md', 'C:\\proj\\src\\README.md')).toEqual(['docs/README.md', 'src/README.md'])
})

it('gives a file outside the project its whole path', async () => {
  expect(await labels('/proj/docs/README.md', '/other/README.md')).toEqual(['docs/README.md', '/other/README.md'])
})

it('gives whole paths when the project is not known', async () => {
  vi.mocked(fileGateway.getProjectPath).mockRejectedValue(new Error('no answer'))
  expect(await labels('/proj/docs/README.md', '/proj/README.md')).toEqual(['/proj/docs/README.md', '/proj/README.md'])
})
