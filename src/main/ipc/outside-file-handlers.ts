// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `file:useFromTerminal` - open or reveal a file named in the terminal, inside
 * the project or not.
 *
 * Main asks, not the renderer: the first file outside the project shows a
 * native warning, and only an "Open" there lets files outside in
 * (`services/outsideFiles`). After that no question is asked until the window's
 * process ends (owner decision 2026-12-25). System folders stay refused, and a
 * folder is only ever revealed. Each refusal says why, so the user is told the
 * real reason.
 */
import { shell } from 'electron'
import type { Stats } from 'fs'
import { realpath, stat } from 'fs/promises'
import { FILE_CHANNELS } from '../../shared/ipc/file-channels'
import { payloadArgs, UseFromTerminalRequestSchema, type UseFromTerminalResult } from '../../shared/ipc/file-schema'
import { logger } from '../services/LoggingService'
import { outsideFiles } from '../services/outsideFiles'
import type { ProjectSession } from '../services/session/ProjectSession'
import { hostPathFlavour, isInsideRoot, isSamePath, normaliseResolved, type PathFlavour } from '../utils/pathCompare'
import { isSystemPath } from '../utils/systemPathBlock'
import { registerConfinedHandle } from './confinement/registerConfinedHandle'
import { defaultConfinementDeps, type ConfinementDeps } from './confinement/resolveConfinedPath'
import { askOncePerSession, nativeOpenQuestion, shownPath, type OpenQuestion, type OpenQuestionText } from './openQuestion'
import { isTrustedSender } from './senderValidation'

/** The file a question is about: the name the user clicked, and the file it leads to. */
export interface NamedFile {
  readonly requested: string
  readonly real: string
}

/**
 * Whether the name is a link to another file. macOS keeps `/tmp`, `/var` and
 * `/etc` in `/private`; that detour tells the user nothing. Nor does another
 * letter case or Unicode form of the name, where the disk ignores them. For the
 * text only: a grant keeps the exact names.
 */
function leadsElsewhere({ requested, real }: NamedFile, flavour: PathFlavour = hostPathFlavour): boolean {
  const caseSensitive = flavour.platform !== 'darwin' && flavour.platform !== 'win32'
  return ![requested, `/private${requested}`].some((name) => isSamePath(name, real, caseSensitive, flavour))
}

/** The warning. Behind a link it names the real file too: that is the one the user's changes go to. */
export const describeOutsideFile = (file: NamedFile, flavour?: PathFlavour): OpenQuestionText => ({
  message: 'Open a file outside this project?',
  detail: `${shownPath(file.requested)}${leadsElsewhere(file, flavour) ? `\n\nThis name is a link. The file is:\n${shownPath(file.real)}` : ''}\n\nIt opens like a project file, so your changes are saved to it. Erfana asks only once per session.`
})

/** What to answer for a path the file system does not resolve. */
function statusOf(error: unknown): UseFromTerminalResult['status'] {
  switch ((error as NodeJS.ErrnoException | null)?.code) {
    case 'ENOENT':
    case 'ENOTDIR':
      return 'missing'
    case 'EACCES':
    case 'EPERM':
      return 'denied'
    default:
      return 'refused'
  }
}

/** What {@link registerOutsideFileHandlers} asks; the defaults are the app's. */
export interface OutsideFileDeps {
  /** The warning; true when the user accepts */
  readonly ask: OpenQuestion<NamedFile>
  /** Whether any spelling of the path lies where nothing may be opened */
  readonly isBlocked: (spellings: readonly string[]) => boolean
  /** Path flavour for the form checks (tests inject Windows) */
  readonly confinementDeps?: ConfinementDeps
}

const APP_DEPS: OutsideFileDeps = {
  ask: nativeOpenQuestion((file: NamedFile) => describeOutsideFile(file)),
  isBlocked: (spellings) => isSystemPath(spellings, process.platform, process.env)
}

export function registerOutsideFileHandlers(
  session: ProjectSession,
  { ask, isBlocked, confinementDeps }: OutsideFileDeps = APP_DEPS
): void {
  const confirm = askOncePerSession(ask)

  registerConfinedHandle(
    FILE_CHANNELS.useFromTerminal,
    {
      schema: payloadArgs(UseFromTerminalRequestSchema),
      paths: { filePath: { arg: 0, key: 'filePath', mode: 'external', check: 'none', network: 'refuse' } },
      confinementDeps,
      senderGate: { allow: isTrustedSender, denied: (): UseFromTerminalResult => ({ status: 'refused' }) },
      // The policy above refuses nothing but a network path for its place; the rest is no usable path
      onRefusal: ({ code }): UseFromTerminalResult => ({ status: code === 'OUTSIDE_PROJECT' ? 'network' : 'refused' }),
      handler: async ({ session: snapshot, sender }, [{ action }], { filePath }): Promise<UseFromTerminalResult> => {
        const { requested } = filePath
        const isInProject = (target: string): boolean =>
          snapshot !== null &&
          [snapshot.root, snapshot.realRoot].some((root) => isInsideRoot(target, root, snapshot.caseSensitive))
        const isSystemName = !isInProject(requested) && isBlocked([requested])
        let real: string
        let target: Stats
        try {
          real = normaliseResolved(await realpath(requested), defaultConfinementDeps)
          target = await stat(real)
        } catch (error) {
          // The answer never says whether a system path exists
          return { status: isSystemName ? 'system' : statusOf(error) }
        }
        // A project may lie in a folder of the system (`/run/build/app`); its files are the user's
        const isProjectFile = snapshot !== null && isInsideRoot(real, snapshot.realRoot, snapshot.caseSensitive)
        if (!isProjectFile && (isSystemName || isBlocked([real]))) return { status: 'system' }
        if (!target.isFile() && !target.isDirectory()) return { status: 'refused' }

        if (action === 'reveal') {
          shell.showItemInFolder(real)
          return { status: 'done' }
        }
        if (target.isDirectory()) return { status: 'folder' }
        // A grant belongs to an open project (`services/outsideFiles`)
        if (!snapshot) return { status: 'no-project' }
        if (isProjectFile) return { status: 'done' }
        const file: NamedFile = { requested, real }
        if (!(await confirm(sender, file))) return { status: 'cancelled' }
        // The question can outlive its project; then it opens nothing in the next one
        if (session.current()?.generation !== snapshot.generation) return { status: 'cancelled' }
        outsideFiles.allow(snapshot.generation, requested, real)
        logger.info('Opened a file outside the project')
        return leadsElsewhere(file) ? { status: 'done', linkTo: shownPath(real) } : { status: 'done' }
      }
    },
    session
  )
}
