// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Stop the LibreOffice programs a document conversion started (#388).
 *
 * The conversion library starts LibreOffice itself and gives no handle to stop
 * it, and on Linux `soffice` is a script that starts the real program: killing
 * the script leaves that one running with no parent. So the whole branch below
 * Erfana is found in `/proc` and stopped. Only the library's own runs match –
 * it gives each a profile folder named `liteparse-lo-profile-…` – never a
 * LibreOffice the user has open.
 */
import { logger } from '../LoggingService'
import { descendantsOf, readProcEntry, readProcTable, type ProcEntry } from '../process/procfs'

/** LibreOffice's option for its profile folder. A program that only mentions the folder's name does not match. */
const PROFILE_OPTION = /^-env:UserInstallation=.*liteparse-lo-profile/

/** Linux only. Returns how many processes were stopped; never rejects. */
export async function stopOfficeConversions(rootPid: number = process.pid): Promise<number> {
  let rows: ProcEntry[]
  try {
    rows = await readProcTable()
  } catch {
    return 0
  }
  const targets = new Map<number, ProcEntry>()
  for (const row of descendantsOf(rows, rootPid)) {
    if (!row.args.some((arg) => PROFILE_OPTION.test(arg))) continue
    for (const target of [row, ...descendantsOf(rows, row.pid)]) targets.set(target.pid, target)
  }
  let stopped = 0
  for (const [pid, target] of targets) {
    // The number may belong to a new program by now.
    if ((await readProcEntry(pid))?.startTicks !== target.startTicks) continue
    try {
      process.kill(pid, 'SIGKILL')
      stopped += 1
    } catch {
      // It ended by itself.
    }
  }
  if (stopped > 0) logger.info('Stopped LibreOffice after a conversion timeout', { processes: stopped })
  return stopped
}
