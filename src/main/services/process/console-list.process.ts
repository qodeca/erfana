// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Console list child (Electron utilityProcess entry, Windows only; #723).
 *
 * Answers which processes share the console of one terminal's shell. It must be
 * a process of its own: node-pty's addon attaches the calling process to that
 * console for the read, and a process has only one console. One request, one
 * answer; the parent (`consoleProcessList.ts`) then ends it.
 */
import { createRequire } from 'module'

type ConsoleListAddon = { getConsoleProcessList: (shellPid: number) => number[] }
type LoadNativeModule = (name: string) => { module: ConsoleListAddon }

function loadAddon(): ConsoleListAddon {
  const { loadNativeModule } = createRequire(__filename)('node-pty/lib/utils') as { loadNativeModule: LoadNativeModule }
  return loadNativeModule('conpty_console_list').module
}

/** The answer to one request: the pids on the console of `shellPid`, or why there are none (the shell or its console is gone). */
export function answer(shellPid: number, load: () => ConsoleListAddon = loadAddon): { pids: number[] } | { error: string } {
  try {
    return { pids: load().getConsoleProcessList(shellPid) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

// `process.parentPort` exists only inside a utilityProcess.
const parentPort = process.parentPort
if (parentPort) {
  parentPort.on('message', (event) => {
    parentPort.postMessage(answer((event.data as { shellPid: number }).shellPid))
  })
}
