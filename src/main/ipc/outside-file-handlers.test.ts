// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Files outside the project, over real files and the real confinement: closed
 * until the user accepts the warning, then open per file, never per folder.
 */
import { execFileSync } from 'child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs'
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
import { defaultConfinementDeps } from './confinement/resolveConfinedPath'
import { describeOutsideFile, registerOutsideFileHandlers, type NamedFile } from './outside-file-handlers'

describe('file:useFromTerminal', () => {
  let base: string
  let inside: string
  let secret: string
  let other: string
  let system: string
  let session: ProjectSession
  let generation: number
  let root: string
  let isProjectOpen: boolean
  const ask = vi.fn<(sender: unknown, file: NamedFile) => Promise<boolean>>()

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
    root = path.join(base, 'proj')
    isProjectOpen = true
    mkdirSync(root)
    inside = path.join(root, 'a.md')
    secret = path.join(base, 'secret file.md')
    other = path.join(base, 'other.md')
    system = path.join(base, 'system')
    mkdirSync(system)
    for (const file of [inside, secret, other, path.join(system, 'hosts')]) writeFileSync(file, path.basename(file))
    generation = 1
    session = {
      current: () => (isProjectOpen ? { root, realRoot: root, caseSensitive: true, ownerWebContentsId: null, generation } : null)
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
    expect(ask).toHaveBeenCalledWith({ id: 1 }, { requested: secret, real: secret })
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

  it('closes the file with its project, and does not ask again in the next one', async () => {
    await use(secret)
    generation = 2
    await expect(reach(secret)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    await expect(inspectTarget(secret, session.current(), undefined, 'opened')).resolves.toBe('outside-project')
    await expect(use(secret)).resolves.toEqual({ status: 'done' })
    await expect(reach(secret)).resolves.toBe(secret)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it.skipIf(process.platform === 'win32')('names the real file when the clicked name is a link, also after the question was answered', async () => {
    const link = path.join(path.dirname(inside), 'notes.md')
    symlinkSync(secret, link)
    await expect(use(link)).resolves.toEqual({ status: 'done', linkTo: secret })
    expect(ask).toHaveBeenCalledWith({ id: 1 }, { requested: link, real: secret })
    await expect(use(link)).resolves.toEqual({ status: 'done', linkTo: secret })
    expect(ask).toHaveBeenCalledTimes(1)
  })

  describe('the text of the question', () => {
    const detail = (requested: string, real: string): string => describeOutsideFile({ requested, real }).detail

    it('shows a plain file once', () => {
      expect(detail('/h/a.md', '/h/a.md')).toMatch(/^\/h\/a\.md\n\nIt opens like a project file/)
    })

    it('shows the real file behind a link, without characters that change the text', () => {
      expect(detail('/p/notes.md', '/h/.zsh\u202Erc')).toContain('/p/notes.md\n\nThis name is a link. The file is:\n/h/.zsh\uFFFDrc\n\n')
    })

    it.each([
      ['macOS', 'darwin', '/H/Notes/za\u017C.md', '/h/notes/zaz\u0307.md', false],
      ['macOS, through /private', 'darwin', '/TMP/a.md', '/private/tmp/a.md', false],
      ['Windows', 'win32', 'c:\\Work\\A.md', 'C:\\work\\a.md', false],
      ['Linux, where they are two files', 'linux', '/h/A.md', '/h/a.md', true]
    ] as const)('another spelling of the name on %s', (_os, platform, requested, real, isLink) => {
      const shown = describeOutsideFile({ requested, real }, { path: platform === 'win32' ? path.win32 : path.posix, platform }).detail
      expect(shown.includes('This name is a link')).toBe(isLink)
    })

    it('does not call the macOS detour through /private a link', () => {
      expect(detail('/tmp/a.md', '/private/tmp/a.md')).not.toContain('link')
    })

    it('keeps the file name of a very long path', () => {
      const shown = detail(`/${'d'.repeat(2000)}/.zshrc`, '/x')
      expect(shown.split('\n')[0]).toMatch(/^\u2026d+\/\.zshrc$/)
      expect(shown.split('\n')[0]).toHaveLength(301)
    })
  })

  it('an answer given after the project changed opens nothing', async () => {
    ask.mockImplementationOnce(async () => {
      generation = 2
      return true
    })
    await expect(use(secret)).resolves.toEqual({ status: 'cancelled' })
    await expect(reach(secret)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
  })

  it.each([
    ['\\\\server\\share\\a.md', 'network'],
    ['//server/share/a.md', 'network'],
    ['\\\\?\\UNC\\server\\share\\a.md', 'refused'],
    ['\\\\.\\C:\\a.md', 'refused']
  ])('Windows: refuses %s without asking the user, as %s', async (filePath, status) => {
    const confinementDeps = { ...defaultConfinementDeps, path: path.win32, platform: 'win32' as const }
    registerOutsideFileHandlers(session, { ask, isBlocked: () => false, confinementDeps })
    // `missing` would mean that the disk was asked
    await expect(use(filePath)).resolves.toEqual({ status })
    await expect(use(filePath, 'reveal')).resolves.toEqual({ status })
    expect(ask).not.toHaveBeenCalled()
  })

  it('may be watched once opened', async () => {
    const watch = (file: string) => inspectTarget(file, session.current(), undefined, 'opened')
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
    await expect(use(hosts)).resolves.toEqual({ status: 'system' })
    await expect(use(hosts, 'reveal')).resolves.toEqual({ status: 'system' })
    // Not even whether it exists
    await expect(use(path.join(system, 'gone'))).resolves.toEqual({ status: 'system' })
    expect(ask).not.toHaveBeenCalled()
    expect(showItemInFolder).not.toHaveBeenCalled()
  })

  it('never calls a file of the open project a system file, wherever the project lies', async () => {
    root = path.join(system, 'build')
    mkdirSync(root)
    const file = path.join(root, 'a.md')
    writeFileSync(file, 'a')
    await expect(use(file)).resolves.toEqual({ status: 'done' })
    await expect(use(file, 'reveal')).resolves.toEqual({ status: 'done' })
    await expect(use(path.join(root, 'gone.md'))).resolves.toEqual({ status: 'missing' })
    // Its neighbours are
    await expect(use(path.join(system, 'hosts'))).resolves.toEqual({ status: 'system' })
    await expect(use(path.join(root, '..', 'hosts'))).resolves.toEqual({ status: 'system' })
  })

  it.skipIf(process.platform === 'win32')('refuses a link in the project that leads into a system folder', async () => {
    const link = path.join(root, 'hosts.md')
    symlinkSync(path.join(system, 'hosts'), link)
    await expect(use(link)).resolves.toEqual({ status: 'system' })
  })

  it.skipIf(process.platform === 'win32')('opens a link to an ordinary place from a project in a system folder', async () => {
    root = path.join(system, 'build')
    mkdirSync(root)
    const link = path.join(root, 'notes.md')
    symlinkSync(secret, link)
    await expect(use(link)).resolves.toEqual({ status: 'done', linkTo: secret })
  })

  it('with no project open: says that opening needs one, and reveals', async () => {
    isProjectOpen = false
    await expect(use(secret)).resolves.toEqual({ status: 'no-project' })
    expect(ask).not.toHaveBeenCalled()
    await expect(use(secret, 'reveal')).resolves.toEqual({ status: 'done' })
    expect(showItemInFolder).toHaveBeenCalledWith(secret)
  })

  it.skipIf(process.platform === 'win32')('refuses a pipe: reading one never ends', async () => {
    const pipe = path.join(base, 'pipe')
    execFileSync('mkfifo', [pipe])
    await expect(use(pipe)).resolves.toEqual({ status: 'refused' })
    await expect(use(pipe, 'reveal')).resolves.toEqual({ status: 'refused' })
    expect(ask).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform === 'win32')('refuses a link that leads into a system folder', async () => {
    const link = path.join(base, 'link.md')
    symlinkSync(path.join(system, 'hosts'), link)
    await expect(use(link)).resolves.toEqual({ status: 'system' })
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
      await expect(use('/etc/hosts')).resolves.toEqual({ status: 'system' })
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

  it('says why: missing, a folder, or a path it cannot use', async () => {
    await expect(use(path.join(base, 'gone.md'))).resolves.toEqual({ status: 'missing' })
    // A file in the middle of the path (ENOTDIR on macOS and Linux)
    await expect(use(path.join(secret, 'a.md'))).resolves.toEqual({ status: 'missing' })
    await expect(use(base)).resolves.toEqual({ status: 'folder' })
    await expect(use('a.md')).resolves.toEqual({ status: 'refused' })
    expect(ask).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform === 'win32')('a link that leads to itself is refused, not missing', async () => {
    const loop = path.join(base, 'loop.md')
    symlinkSync(loop, loop)
    await expect(use(loop)).resolves.toEqual({ status: 'refused' })
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('says that a folder may not be read', async () => {
    const locked = path.join(base, 'locked')
    mkdirSync(locked)
    writeFileSync(path.join(locked, 'a.md'), 'a')
    chmodSync(locked, 0o000)
    try {
      await expect(use(path.join(locked, 'a.md'))).resolves.toEqual({ status: 'denied' })
    } finally {
      chmodSync(locked, 0o700)
    }
  })

  it('reveals a folder', async () => {
    await expect(use(base, 'reveal')).resolves.toEqual({ status: 'done' })
    expect(showItemInFolder).toHaveBeenCalledWith(base)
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
