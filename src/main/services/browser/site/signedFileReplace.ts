// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * How a signed list file reaches the disk (`signedProfileFile.ts`): a fresh
 * exclusive temp file `<name>.<uuid>.tmp` beside it, renamed over it.
 *
 * A save killed between the two steps leaves its temp file behind – signed,
 * at a reserved generation, one more copy a project script could put back.
 * {@link sweepStaleTemps} removes such leftovers when a store opens; temp
 * files of this process's saves still in flight are never touched.
 */
import { randomUUID } from 'node:crypto'
import { readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { renameWithRetry } from '../../../utils/atomicWrite'
import { redactedLogError } from '../../../utils/redactUserInput'
import { logger } from '../../LoggingService'
import { checkExistingLevel, createFileExclusive } from '../browserProfileGuards'

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

/** Full paths of the temp files this process's saves are writing or renaming. */
const inFlight = new Set<string>()

/**
 * A fresh exclusive temp file renamed over `<canonical>/<segments>`. The rename is retried while
 * the target is held (EPERM/EBUSY/EACCES – on Windows any open handle on it, a reader of this very
 * file included), so a moment's hold does not lose the write.
 *
 * @throws the error of the temp file or of the last rename (the temp file is removed)
 */
export async function replaceFile(canonical: string, segments: readonly string[], data: string): Promise<void> {
  const name = segments[segments.length - 1]
  const temp = [...segments.slice(0, -1), `${name}.${randomUUID()}.tmp`]
  const tempPath = join(canonical, ...temp)
  inFlight.add(tempPath)
  try {
    await createFileExclusive(canonical, temp, data)
    await renameWithRetry(tempPath, join(canonical, ...segments))
  } catch (error) {
    await unlink(tempPath).catch(() => undefined)
    throw error
  } finally {
    inFlight.delete(tempPath)
  }
}

/**
 * Remove the temp files a killed save of `<canonical>/<segments>` left behind.
 * Only exact `<name>.<uuid>.tmp` names, in a folder that passes the profile
 * guards (no link, inside the project); a link with such a name is removed
 * itself, never its target. Never rejects: a failure is logged (event only).
 */
export async function sweepStaleTemps(canonical: string, segments: readonly string[], label: string): Promise<void> {
  const folder = segments.slice(0, -1)
  const pattern = new RegExp(`^${escapeRegExp(segments[segments.length - 1])}\\.${UUID}\\.tmp$`)
  try {
    if (!(await checkExistingLevel(canonical, folder, 'dir'))) return
    const stale = (await readdir(join(canonical, ...folder)))
      .filter((entry) => pattern.test(entry))
      .map((entry) => join(canonical, ...folder, entry))
      .filter((path) => !inFlight.has(path))
    let removed = 0
    for (const path of stale) {
      // One entry that cannot go (a folder planted under such a name) must not keep the rest.
      try {
        await unlink(path)
        removed++
      } catch (error) {
        logger.warn(`${label}: a leftover temp file not removed`, { error: redactedLogError(error)?.message ?? String(error) })
      }
    }
    if (removed > 0) logger.info(`${label}: removed temp files a stopped save left behind`, { count: removed })
  } catch (error) {
    logger.warn(`${label}: leftover temp files not removed`, { error: redactedLogError(error)?.message ?? String(error) })
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
