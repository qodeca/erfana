// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Files outside the project, over real files and the real confinement: closed
 * until the user accepts the warning, then open per file, never per folder.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const { handlers, showItemInFolder, trusted } = vi.hoisted(() => ({
  handlers: {} as Record<string, (...args: any[]) => Promise<any>>,
  showItemInFolder: vi.fn(),
  trusted: { value: true }
}))
vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: vi.fn() },
  dialog: { showMessageBox: vi.fn() },
  shell: { showItemInFolder }
}))
vi.mock('./registry', () => ({
  registerHandle: (channel: string, handler: (...args: any[]) => Promise<any>) => {
    handlers[channel] = handler
  }
}))
vi.mock('./senderValidation', () => ({ isTrustedSender: () => trusted.value }))
vi.mock('../services/LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { BrowserWindow, dialog } from 'electron'
import { payloadArgs } from '../../shared/ipc/file-schema'
import { outsideFiles } from '../services/outsideFiles'
import type { ProjectSession } from '../services/session/ProjectSession'
import { inspectTarget } from '../services/watcher/armWatch'
import { registerConfinedHandle, type PathBinding } from './confinement/registerConfinedHandle'
import { registerOutsideFileHandlers } from './outside-file-handlers'

describe('file:useFromTerminal', () => {
  let base: string
  let inside: string
  let secret: string
  let other: string
  let system: string
  let session: ProjectSession
  const ask = vi.fn<(sender: unknown, filePath: string) => Promise<boolean>>()

  const use = (filePath: string, action = 'open') => handlers['file:useFromTerminal']({ sender: { id: 1 } }, { filePath, action })
  /** The real path a channel with this policy would act on. */
  const reach = (filePath: string, extra: Partial<PathBinding> = { outside: 'opened' } as Partial<PathBinding>, lexicalPrecheck = false) => {
    registerConfinedHandle('test:reach', {
      schema: payloadArgs(z.strictObject({ filePath: z.string() })),
      paths: { filePath: { arg: 0, key: 'filePath', mode: 'project', ...extra } as PathBinding },
      lexicalPrecheck,
      handler: async (_ctx, _args, resolved) => resolved.filePath.real
    }, session)
    return handlers['test:reach']({ sender: { id: 1 } }, { filePath })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    outsideFiles.clear()
    trusted.value = true
    ask.mockResolvedValue(true)
    base = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'erfana-outside-')))
    const root = path.join(base, 'proj')
    mkdirSync(root)
    inside = path.join(root, 'a.md')
    secret = path.join(base, 'secret file.md')
    other = path.join(base, 'other.md')
    system = path.join(base, 'system')
    mkdirSync(system)
    for (const file of [inside, secret, other, path.join(system, 'hosts')]) writeFileSync(file, path.basename(file))
    session = {
      current: () => ({ root, realRoot: root, caseSensitive: true, ownerWebContentsId: null, generation: 1 })
    } as unknown as ProjectSession
    // The temp folder is itself a system folder on macOS, so the rule is given here
    registerOutsideFileHandlers(session, { ask, isBlocked: (paths) => paths.some((p) => p.startsWith(system)) })
  })
  afterEach(() => rmSync(base, { recursive: true, force: true }))

  it('never asks about a file inside the project', async () => {
    await expect(use(inside)).resolves.toEqual({ status: 'done' })
    expect(ask).not.toHaveBeenCalled()
  })

  it('warns once, naming the file, and then no more', async () => {
    await expect(use(secret)).resolves.toEqual({ status: 'done' })
    await expect(use(other)).resolves.toEqual({ status: 'done' })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask).toHaveBeenCalledWith({ id: 1 }, secret)
  })

  it('lets nothing in on Cancel, and warns again next time', async () => {
    ask.mockResolvedValueOnce(false)
    await expect(use(secret)).resolves.toEqual({ status: 'cancelled' })
    await expect(reach(secret)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    await use(secret)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('shows one warning at a time', async () => {
    let answer!: (accepted: boolean) => void
    ask.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const first = use(secret)
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    await expect(use(other)).resolves.toEqual({ status: 'cancelled' })
    answer(true)
    await expect(first).resolves.toEqual({ status: 'done' })
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('opens that file only: not its neighbour, its folder, or a channel that did not opt in', async () => {
    await use(secret)
    await expect(reach(secret)).resolves.toBe(secret)
    await expect(reach(secret, { outside: 'opened' } as Partial<PathBinding>, true)).resolves.toBe(secret)
    await expect(reach(other)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    await expect(reach(base)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    await expect(reach(secret, {})).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
  })

  it('may be watched once opened', async () => {
    const watch = (file: string) => inspectTarget(file, session.current())
    await expect(watch(secret)).resolves.toBe('outside-project')
    await use(secret)
    await expect(watch(secret)).resolves.toMatchObject({ real: secret })
    await expect(watch(other)).resolves.toBe('outside-project')
  })

  it.skipIf(process.platform === 'win32')('refuses an opened file that was replaced by a link to another file', async () => {
    await use(secret)
    rmSync(secret)
    symlinkSync(other, secret)
    await expect(reach(secret)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    expect(readFileSync(other, 'utf8')).toBe('other.md')
  })

  it('refuses a file in a system folder without asking', async () => {
    const hosts = path.join(system, 'hosts')
    await expect(use(hosts)).resolves.toEqual({ status: 'refused' })
    await expect(use(hosts, 'reveal')).resolves.toEqual({ status: 'refused' })
    expect(ask).not.toHaveBeenCalled()
    expect(showItemInFolder).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform === 'win32')('refuses a link that leads into a system folder', async () => {
    const link = path.join(base, 'link.md')
    symlinkSync(path.join(system, 'hosts'), link)
    await expect(use(link)).resolves.toEqual({ status: 'refused' })
  })

  describe('with the app\'s own warning and system folders', () => {
    const window = {} as Electron.BrowserWindow
    // Outside the temp folder: this very file, from a project that does not hold it
    const file = realpathSync.native(__filename)
    beforeEach(() => {
      registerOutsideFileHandlers(session)
      vi.mocked(BrowserWindow.fromWebContents).mockReturnValue(window)
    })

    it.skipIf(process.platform === 'win32')('refuses /etc/hosts', async () => {
      await expect(use('/etc/hosts')).resolves.toEqual({ status: 'refused' })
      expect(dialog.showMessageBox).not.toHaveBeenCalled()
    })

    it.each([
      [0, 'cancelled'],
      [1, 'done']
    ])('names the file in a native box: button %i answers %s', async (response, status) => {
      vi.mocked(dialog.showMessageBox).mockResolvedValue({ response, checkboxChecked: false })
      await expect(use(file)).resolves.toEqual({ status })
      expect(dialog.showMessageBox).toHaveBeenCalledWith(
        window,
        expect.objectContaining({ defaultId: 0, cancelId: 0, detail: expect.stringContaining(file) })
      )
    })

    it('opens nothing when there is no window to ask on', async () => {
      vi.mocked(BrowserWindow.fromWebContents).mockReturnValue(null)
      await expect(use(file)).resolves.toEqual({ status: 'cancelled' })
    })
  })

  it('answers for a missing file, a folder and a relative path', async () => {
    await expect(use(path.join(base, 'gone.md'))).resolves.toEqual({ status: 'missing' })
    await expect(use(base)).resolves.toEqual({ status: 'refused' })
    await expect(use('a.md')).resolves.toEqual({ status: 'refused' })
  })

  it('reveals without a warning, and that opens nothing', async () => {
    await expect(use(secret, 'reveal')).resolves.toEqual({ status: 'done' })
    expect(showItemInFolder).toHaveBeenCalledWith(secret)
    expect(ask).not.toHaveBeenCalled()
    await expect(reach(secret)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
  })

  it('refuses an untrusted sender', async () => {
    trusted.value = false
    await expect(use(inside)).resolves.toEqual({ status: 'refused' })
  })
})
