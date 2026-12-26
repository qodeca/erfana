// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The real Linux lookup and its wiring into the launcher. The launcher's own tests inject the lookup, so only this file
 * sees which program is asked, and what happens when it is missing or fails. A separate file because `node:fs` and
 * `node:child_process` are mocked at module scope.
 */
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { execFile, spawn, existsSync, openPath } = vi.hoisted(() => ({
  execFile: vi.fn(),
  spawn: vi.fn(),
  existsSync: vi.fn(),
  openPath: vi.fn()
}))
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  execFile,
  spawn
}))
vi.mock('node:fs', async importOriginal => ({ ...(await importOriginal<typeof import('node:fs')>()), existsSync }))
vi.mock('electron', () => ({ app: { isPackaged: true, getApplicationInfoForProtocol: vi.fn() }, shell: { openPath } }))

import { app } from 'electron'
import { createBrowserLauncher } from './browserLauncher'
import { findLinuxBrowser } from './linuxDefaultBrowser'

type Done = (error: Error | null, stdout: string) => void
const PAGE = '/home/me/project/page.html'

/** What `xdg-settings` prints, or the error it ends with. Never a real program: `gtk-launch` would open this machine's browser. */
function settingsAnswer(answer: string | Error): void {
  execFile.mockImplementation((file: string, _args: string[], _options: unknown, done: Done) => {
    if (file !== '/usr/bin/xdg-settings') throw new Error(`unexpected program ${file}`)
    return answer instanceof Error ? done(answer, '') : done(null, answer)
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  existsSync.mockReturnValue(true)
  openPath.mockResolvedValue('')
  spawn.mockImplementation(() => {
    const child = new EventEmitter()
    setImmediate(() => child.emit('exit', 0, null))
    return child
  })
})

describe('findLinuxBrowser', () => {
  it('asks xdg-settings, by absolute path, and trims its answer', async () => {
    settingsAnswer('firefox.desktop\n')
    await expect(findLinuxBrowser()).resolves.toBe('firefox.desktop')
    expect(execFile.mock.calls[0].slice(0, 2)).toEqual(['/usr/bin/xdg-settings', ['get', 'default-web-browser']])
  })

  it.each(['/usr/bin/xdg-settings', '/usr/bin/gtk-launch'])('runs nothing when %s is missing', async missing => {
    existsSync.mockImplementation((path: string) => path !== missing)
    await expect(findLinuxBrowser()).resolves.toBe('')
    expect(execFile).not.toHaveBeenCalled()
  })

  it('rejects when xdg-settings fails', async () => {
    settingsAnswer(new Error('no desktop'))
    await expect(findLinuxBrowser()).rejects.toThrow('no desktop')
  })
})

describe('the launcher on Linux, with the real lookup', () => {
  it('starts the browser xdg-settings names, through gtk-launch', async () => {
    settingsAnswer('org.mozilla.firefox.desktop\n')
    await expect(createBrowserLauncher({ platform: 'linux' }).open(PAGE)).resolves.toEqual({ ok: true, usedFallback: false })
    expect(spawn.mock.calls[0].slice(0, 2)).toEqual(['/usr/bin/gtk-launch', ['org.mozilla.firefox.desktop', PAGE]])
  })

  it('uses the .html app when the lookup fails', async () => {
    settingsAnswer(new Error('no desktop'))
    await expect(createBrowserLauncher({ platform: 'linux' }).open(PAGE)).resolves.toEqual({ ok: true, usedFallback: true })
    expect(openPath).toHaveBeenCalledWith(PAGE)
  })
})

it('looks nothing up on a system that is not macOS, Windows or Linux, and uses the .html app', async () => {
  settingsAnswer('firefox.desktop\n')
  await expect(createBrowserLauncher({ platform: 'freebsd' }).open(PAGE)).resolves.toEqual({ ok: true, usedFallback: true })
  expect(execFile).not.toHaveBeenCalled()
  expect(app.getApplicationInfoForProtocol).not.toHaveBeenCalled()
  expect(openPath).toHaveBeenCalledWith(PAGE)
})
