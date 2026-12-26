// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The Linux browser start with real programs: `gtk-launch` ends at once and leaves the browser running. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, shell: {} }))
vi.mock('../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn() } }))

import { runLaunchCommand } from './browserLauncher'

describe.skipIf(process.platform === 'win32')('runLaunchCommand on Linux', () => {
  let dir: string
  let browser = 0

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'erf-launch-'))
  })
  afterEach(() => {
    if (browser > 0) process.kill(browser, 'SIGKILL')
    browser = 0
    rmSync(dir, { recursive: true, force: true })
  })

  // Regression: the browser keeps the launcher's output pipes open, so waiting for them
  // lasts as long as the browser, and a page that opened is reported as a failure.
  it('is done when the launcher ends, while the browser it started still runs', async () => {
    const pidFile = join(dir, 'pid')
    await runLaunchCommand('linux', '/bin/sh', ['-c', 'sleep 60 & echo $! > "$0"', pidFile])
    browser = Number(readFileSync(pidFile, 'utf8'))
    expect(process.kill(browser, 0)).toBe(true)
  })

  it('rejects with the exit code when the launcher fails', async () => {
    await expect(runLaunchCommand('linux', '/bin/sh', ['-c', 'exit 3'])).rejects.toMatchObject({ code: 3 })
  })

  it('rejects when the launcher does not exist', async () => {
    await expect(runLaunchCommand('linux', join(dir, 'none'), [])).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
