// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `file:validatePath` - does a path printed in the terminal name a file?
 *
 * The path may lie outside the project; the answer says whether it is inside
 * the one main has open (`insideProject`), and the request carries no project
 * root. Nothing is read or changed. The terminal asks this while it looks for
 * links, before any click, so the text of any program reaches it: system
 * folders are refused, and a Windows network path outside the project is
 * refused before the file system is asked.
 */
import { realpath, stat } from 'fs/promises'
import path from 'path'
import { FILE_CHANNELS } from '../../shared/ipc/file-channels'
import { payloadArgs, ValidatePathRequestSchema, type ValidatePathResult } from '../../shared/ipc/file-schema'
import type { ProjectSession } from '../services/session/ProjectSession'
import { expandHome } from '../utils/expandHome'
import { isInsideRoot } from '../utils/pathCompare'
import { isSystemPath } from '../utils/systemPathBlock'
import { registerConfinedHandle } from './confinement/registerConfinedHandle'
import type { ConfinementDeps } from './confinement/resolveConfinedPath'

/**
 * The canonical form of `target` for a comparison: the real path of the nearest
 * folder that exists, plus the missing tail. Falls back to `target` itself when
 * nothing can be resolved. `/etc` and `/private/etc` therefore agree.
 */
async function canonicalForCheck(target: string): Promise<string> {
  const tail: string[] = []
  let probe = target
  for (;;) {
    try {
      const real = await realpath(probe)
      return tail.length > 0 ? path.join(real, ...tail) : real
    } catch (error) {
      const up = path.dirname(probe)
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT' || up === probe) return target
      tail.unshift(path.basename(probe))
      probe = up
    }
  }
}

/**
 * Register `file:validatePath`.
 *
 * @param confinementDeps - Path flavour for the form checks (tests inject Windows)
 */
export function registerValidatePathHandler(session: ProjectSession, confinementDeps?: ConfinementDeps): void {
  registerConfinedHandle(
    FILE_CHANNELS.validatePath,
    {
      schema: payloadArgs(ValidatePathRequestSchema.transform(({ filePath }) => ({ filePath: expandHome(filePath) }))),
      paths: { filePath: { arg: 0, key: 'filePath', mode: 'external', check: 'none', network: 'refuse' } },
      confinementDeps,
      onRefusal: (error): ValidatePathResult => ({ exists: false, error: error.message }),
      handler: async ({ session: snapshot }, [{ filePath: trimmedPath }], { filePath }): Promise<ValidatePathResult> => {
        try {
          // One string for the system-folder check and the stat: the canonical path
          const resolvedPath = filePath.requested
          const canonicalPath = await canonicalForCheck(resolvedPath)
          if (isSystemPath([resolvedPath, canonicalPath], process.platform, process.env)) {
            return { exists: false, error: 'Access to system paths not allowed' }
          }

          const stats = await stat(canonicalPath)
          if (!stats.isFile()) {
            return { exists: false, error: 'Path is not a file' }
          }

          return {
            exists: true,
            absolutePath: trimmedPath,
            isFile: true,
            insideProject:
              snapshot !== null &&
              isInsideRoot(canonicalPath, snapshot.realRoot, snapshot.caseSensitive)
          }
        } catch (error) {
          // ENOENT means file doesn't exist - this is expected, not an error
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return { exists: false }
          }
          // Other errors (permissions, etc.)
          return {
            exists: false,
            error: error instanceof Error ? error.message : 'Unknown error'
          }
        }
      }
    },
    session
  )
}
