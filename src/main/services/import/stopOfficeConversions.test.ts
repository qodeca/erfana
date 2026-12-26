// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { stopOfficeConversions } from './stopOfficeConversions'

const alive = (pid: number): boolean => {
  try {
    // A killed child stays as a zombie until its parent collects it.
    return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, 'utf8'))
  } catch {
    return false
  }
}

describe.skipIf(process.platform !== 'linux')('stopOfficeConversions (#388)', () => {
  let dir: string
  const children: ChildProcess[] = []

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'erf-office-'))
  })
  afterEach(() => {
    for (const child of children.splice(0)) child.kill('SIGKILL')
    rmSync(dir, { recursive: true, force: true })
  })

  /** A launcher script that starts the real program and waits, as Linux's `soffice` does; returns the inner pid. */
  async function start(...args: string[]): Promise<{ launcher: number; inner: number }> {
    const script = join(dir, `soffice-${children.length}`)
    const pidFile = `${script}.pid`
    writeFileSync(script, `sleep 60 &\necho $! > ${pidFile}\nwait\n`)
    const child = spawn('/bin/sh', [script, ...args], { stdio: 'ignore' })
    children.push(child)
    const inner = await expect
      .poll(() => { try { return Number(readFileSync(pidFile, 'utf8')) } catch { return 0 } })
      .toBeGreaterThan(0)
      .then(() => Number(readFileSync(pidFile, 'utf8')))
    return { launcher: child.pid as number, inner }
  }

  // Regression: killing only the launcher leaves the real LibreOffice running with no parent.
  it('stops the launcher and the program below it, and nothing else', async () => {
    const office = await start('--headless', '-env:UserInstallation=file:///tmp/liteparse-lo-profile-abc')
    const other = await start('--headless', '-env:UserInstallation=file:///home/me/.config/libreoffice')

    expect(await stopOfficeConversions()).toBeGreaterThanOrEqual(2)

    await expect.poll(() => alive(office.launcher) || alive(office.inner)).toBe(false)
    expect(alive(other.launcher)).toBe(true)
    expect(alive(other.inner)).toBe(true)
    process.kill(other.inner, 'SIGKILL')
  })

  // Regression: a program in a terminal that only mentions the profile name was killed too.
  it('leaves a program alone that only names the profile folder', async () => {
    const search = await start('-r', 'liteparse-lo-profile', '.')
    expect(await stopOfficeConversions()).toBe(0)
    expect(alive(search.launcher)).toBe(true)
    process.kill(search.inner, 'SIGKILL')
  })

  it('does nothing when no conversion runs', async () => {
    expect(await stopOfficeConversions()).toBe(0)
  })
})
