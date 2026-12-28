// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { fileGateway } from '../services/fileGateway'
import { useProjectStore } from '../stores/useProjectStore'
import { getDisplayRelativePath, isPathInside } from './fileUtils'

/** The path of the file that the tab shows, or `null` when the tab has none. */
function filePathOf(panelId: string): string | null {
  const filePath: unknown = useProjectStore.getState().dockviewApi?.getPanel(panelId)?.params?.filePath
  return typeof filePath === 'string' && filePath !== '' ? filePath : null
}

/**
 * How a question or message names the files of these tabs: by file name, and with the folder where two files have
 * the same name (`docs/README.md`). A file outside the project then has its whole path.
 *
 * @returns the label of each of these tabs; any other tab gets its file name
 */
export async function labelTabFiles(
  panelIds: readonly string[],
  fileNameOf: (panelId: string) => string
): Promise<(panelId: string) => string> {
  const names = panelIds.map(fileNameOf)
  const twins = panelIds.filter((_id, index) => names.indexOf(names[index]) !== names.lastIndexOf(names[index]))
  if (twins.length === 0) return fileNameOf

  // Without the project's folder the whole path still tells them apart
  const projectPath = await fileGateway.getProjectPath().catch(() => null)
  const labels = new Map<string, string>()
  for (const panelId of twins) {
    const path = filePathOf(panelId)
    if (path === null) continue
    const isInProject = projectPath !== null && isPathInside(projectPath, path)
    labels.set(panelId, isInProject ? getDisplayRelativePath(path, projectPath) : path)
  }
  return (panelId) => labels.get(panelId) ?? fileNameOf(panelId)
}
