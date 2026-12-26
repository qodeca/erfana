// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Whether a path named in the terminal lies where Erfana opens and reports
 * nothing. The one rule of `file:validatePath` (links) and
 * `file:useFromTerminal` (the click), so a link is offered only if it works.
 */
import type { ProjectSessionSnapshot } from '../services/session/ProjectSession'
import { hostPathFlavour, isInsideRoot, type PathFlavour } from '../utils/pathCompare'
import { isSystemPath } from '../utils/systemPathBlock'

/** A name, and where it leads: `null` when the disk does not say. */
export interface TerminalPath {
  readonly requested: string
  readonly real: string | null
}

type Project = Pick<ProjectSessionSnapshot, 'root' | 'realRoot' | 'caseSensitive'>

/**
 * A project may lie in a folder of the system (`/run/build/app`). Its files are
 * the user's, and so are its names: a project link to an ordinary place is not
 * refused for the folder the link itself lies in. A link that leads into a
 * system folder is.
 *
 * @param isBlocked - Whether any of these spellings lies in a system folder
 */
export function isSystemPathForTerminal(
  { requested, real }: TerminalPath,
  project: Project | null,
  isBlocked: (spellings: readonly string[]) => boolean,
  flavour: PathFlavour = hostPathFlavour
): boolean {
  const isBelow = (path: string, root: string): boolean =>
    project !== null && isInsideRoot(path, root, project.caseSensitive, flavour)

  if (real !== null) {
    if (project && isBelow(real, project.realRoot)) return false
    if (isBlocked([real])) return true
  }
  const isProjectName = project !== null && [project.root, project.realRoot].some((root) => isBelow(requested, root))
  return !isProjectName && isBlocked([requested])
}

/** The system folders of this computer. */
export const isAppSystemPath = (spellings: readonly string[]): boolean =>
  isSystemPath(spellings, process.platform, process.env)
