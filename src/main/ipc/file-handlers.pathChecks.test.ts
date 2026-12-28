// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Path checks for every `file:*` channel, end to end through the real
 * handlers and the real `FileService` on a temp tree:
 *
 * - coverage: each registered `file:*` channel is confined or on an explicit
 *   allow-list, and each lists every path argument it takes;
 * - ordering: a path outside the project is refused before the service's first `stat`;
 * - negative contract: every channel refuses outside paths and links that lead
 *   out, and touches nothing;
 * - positive contract: inside paths work, and answers keep the spelling the
 *   caller used.
 *
 * Split from file-handlers.test.ts because the `fs/promises` mock hoists to
 * module scope.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const { handlers, showItemInFolder, trashItem, statSpy, realStat } = vi.hoisted(() => ({
  handlers: {} as Record<string, (...args: any[]) => any>,
  showItemInFolder: vi.fn(),
  // The project tree's Delete goes to the trash (#486); the mock moves nothing
  trashItem: vi.fn(async (_path: string) => {}),
  statSpy: vi.fn(),
  realStat: { current: undefined as unknown as (...args: any[]) => Promise<unknown> }
}))

vi.mock('./senderValidation', () => ({
  isTrustedSender: () => true,
  isTrustedAppSender: () => true
}))

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
  ipcMain: {
    handle: (channel: string, fn: (...args: any[]) => any) => {
      handlers[channel] = fn
    }
  },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  shell: { showItemInFolder, trashItem }
}))

vi.mock('electron-store', () => {
  class MockStore {
    constructor(_opts?: any) {}
    get(_key: string, _def?: any): any {
      return null
    }
    set(_key: string, _val: any): void {}
    delete(_key: string): void {}
  }
  return { default: MockStore }
})

vi.mock('../services/ProjectLockService', () => ({
  projectLockService: {
    acquireLock: vi.fn(async () => ({ status: 'acquired' })),
    releaseLock: vi.fn(async () => {}),
    checkLock: vi.fn(async () => ({ status: 'unlocked' })),
    requestFocus: vi.fn(async () => true),
    cleanupStaleLocks: vi.fn(async () => 0),
    dispose: vi.fn(async () => {})
  }
}))

// Records every `stat` the services make, and still performs it
vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>()
  realStat.current = actual.stat as never
  return { ...actual, stat: statSpy }
})

import { registerFileHandlers } from './file-handlers'
import { getConfinedChannelDeps, getConfinedChannels } from './confinement/registerConfinedHandle'
import { defaultConfinementDeps } from './confinement/resolveConfinedPath'
import { fileService } from '../services/FileService'
import { logger } from '../services/LoggingService'
import { outsideFiles } from '../services/outsideFiles'
import { openTestProject } from './__test-helpers__/openTestProject'

const event = { sender: { id: 1 } }

/**
 * The request fields of each channel, in the order the cases below list them as
 * arguments: every `file:*` channel takes ONE strict request object, and the
 * cases read better as a list of values.
 */
const REQUEST_FIELDS: Readonly<Record<string, readonly string[]>> = {
  'file:openProjectByPath': ['projectPath'],
  'file:readDirectory': ['dirPath'],
  'file:findByName': ['dirPath', 'name'],
  'file:readFile': ['filePath'],
  'file:readImage': ['filePath', 'knownVersion'],
  'file:writeFile': ['filePath', 'content', '...options'],
  'file:getStats': ['filePath'],
  'file:exists': ['filePath'],
  'file:createFile': ['dirPath', 'name'],
  'file:createFolder': ['dirPath', 'name'],
  'file:deleteFile': ['filePath', 'permanent'],
  'file:deleteFolder': ['filePath', 'permanent'],
  'file:rename': ['oldPath', 'newName'],
  'file:moveItem': ['sourcePath', 'targetParentPath', 'newName', 'replaceExisting'],
  'file:copyItem': ['sourcePath', 'targetParentPath', 'newName'],
  'file:checkConflict': ['targetParentPath', 'itemName'],
  'file:revealInFileManager': ['filePath'],
  'file:validatePath': ['filePath']
}

const toRequest = (channel: string, args: unknown[]): Record<string, unknown> => {
  const request: Record<string, unknown> = {}
  REQUEST_FIELDS[channel].forEach((field, index) => {
    if (args[index] === undefined) return
    if (field === '...options') Object.assign(request, args[index])
    else request[field] = args[index]
  })
  return request
}

/** Call a channel with positional values, sent as the request object the wire takes. */
const invoke = (channel: string, ...args: unknown[]) =>
  handlers[channel](event, toRequest(channel, args))
/** Call a channel with exactly the arguments given. */
const invokeRaw = (channel: string, ...args: unknown[]) => handlers[channel](event, ...args)

/** Channels that take no path argument, or whose path comes from a native dialog. */
const UNCONFINED_ALLOW_LIST: Readonly<Record<string, string>> = {
  'file:openProject': 'dialog: the path comes from the native folder picker in main',
  'file:getSession': 'takes no argument',
  'file:getProjectPath': 'takes no argument',
  'file:closeProject': 'takes a generation number, not a path'
}

/** The path arguments each confined channel must list. */
const EXPECTED_PATH_ARGS: Readonly<Record<string, readonly string[]>> = {
  'file:openProjectByPath': ['projectPath'],
  'file:readDirectory': ['dirPath'],
  'file:findByName': ['dirPath'],
  'file:readFile': ['filePath'],
  'file:readImage': ['filePath'],
  'file:writeFile': ['filePath'],
  'file:getStats': ['filePath'],
  'file:exists': ['filePath'],
  'file:createFile': ['dirPath'],
  'file:createFolder': ['dirPath'],
  'file:deleteFile': ['filePath'],
  'file:deleteFolder': ['folderPath'],
  'file:rename': ['oldPath'],
  'file:moveItem': ['sourcePath', 'targetParentPath'],
  'file:copyItem': ['sourcePath', 'sourceEntry', 'targetParentPath'],
  'file:checkConflict': ['targetParentPath'],
  'file:revealInFileManager': ['filePath'],
  'file:validatePath': ['filePath']
}

describe('file:* path checks', () => {
  let base: string
  let root: string
  let outside: string

  const listOutside = (): string[] => readdirSync(outside).sort()

  beforeEach(async () => {
    for (const key of Object.keys(handlers)) delete handlers[key]
    statSpy.mockReset()
    statSpy.mockImplementation((...args: any[]) => realStat.current(...args))
    showItemInFolder.mockClear()
    trashItem.mockClear()
    base = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'erfana-path-checks-')))
    root = path.join(base, 'proj')
    outside = path.join(base, 'outside')
    mkdirSync(path.join(root, 'sub'), { recursive: true })
    mkdirSync(path.join(outside, 'folder'), { recursive: true })
    writeFileSync(path.join(root, 'a.md'), 'inside')
    writeFileSync(path.join(root, 'pic.png'), 'png')
    writeFileSync(path.join(outside, 'secret.txt'), 'secret')
    writeFileSync(path.join(outside, 'pic.png'), 'png')
    writeFileSync(path.join(outside, 'folder', 'keep.txt'), 'keep')
    if (process.platform !== 'win32') {
      symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'link.md'))
      symlinkSync(outside, path.join(root, 'dirlink'))
    }
    // Refusals and failures are logged by design; keep the suite output readable
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
    await openTestProject(root)
    registerFileHandlers()
  })

  afterEach(() => {
    rmSync(base, { recursive: true, force: true })
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  describe('coverage', () => {
    it('every registered file:* channel is confined or on the explicit allow-list', () => {
      const confined = getConfinedChannels()
      const registered = Object.keys(handlers).filter((channel) => channel.startsWith('file:'))
      expect(registered.length).toBeGreaterThan(Object.keys(UNCONFINED_ALLOW_LIST).length)
      const unaccounted = registered.filter(
        (channel) => !confined.has(channel) && !(channel in UNCONFINED_ALLOW_LIST)
      )
      expect(unaccounted).toEqual([])
    })

    it('the allow-list holds no channel that is gone or already confined', () => {
      const confined = getConfinedChannels()
      for (const channel of Object.keys(UNCONFINED_ALLOW_LIST)) {
        expect(handlers[channel], channel).toBeDefined()
        expect(confined.has(channel), channel).toBe(false)
      }
    })

    it('every confined channel registered by production code checks the real file system', async () => {
      // The Markdown image and file-watch channels take an injectable seam for
      // their tests; the production registrations must not use it
      const { projectService } = await import('./file-handlers')
      const { registerMarkdownImageHandlers } = await import('./markdown-image-handlers')
      const { registerFileWatcherHandlers } = await import('./file-watcher-handlers')
      registerMarkdownImageHandlers(projectService.session)
      registerFileWatcherHandlers(projectService.session)
      const deps = getConfinedChannelDeps()
      expect(deps.has('markdown-image:read')).toBe(true)
      for (const channel of ['subscribe', 'probe', 'readText', 'writeText']) {
        expect(deps.has(`file-watch:${channel}`), channel).toBe(true)
      }
      for (const [channel, used] of deps) {
        expect(used, channel).toBe(defaultConfinementDeps)
      }
    })

    it('each confined channel lists exactly the path arguments it takes', () => {
      const confined = getConfinedChannels()
      for (const [channel, names] of confined) {
        if (!channel.startsWith('file:')) continue
        expect(EXPECTED_PATH_ARGS[channel], `${channel} is missing from the expected table`).toBeDefined()
        expect([...names].sort(), channel).toEqual([...EXPECTED_PATH_ARGS[channel]].sort())
      }
      for (const channel of Object.keys(EXPECTED_PATH_ARGS)) {
        expect(confined.has(channel), channel).toBe(true)
      }
    })
  })

  describe('ordering: the check runs before the first stat', () => {
    it.each([
      ['file:deleteFile', () => [path.join(outside, 'secret.txt')]],
      ['file:deleteFolder', () => [path.join(outside, 'folder')]],
      ['file:rename', () => [path.join(outside, 'secret.txt'), 'renamed.txt']],
      ['file:moveItem', () => [path.join(outside, 'secret.txt'), path.join(root, 'sub')]],
      ['file:moveItem', () => [path.join(root, 'a.md'), path.join(outside, 'folder')]],
      ['file:copyItem', () => [path.join(root, 'a.md'), path.join(outside, 'folder')]],
      ['file:createFile', () => [outside, 'new.md']]
    ])('%s with an outside path never calls stat', async (channel, args) => {
      await expect(invoke(channel, ...args())).rejects.toThrow('outside the project directory')
      expect(statSpy).not.toHaveBeenCalled()
    })

    it('an outside path that does not exist is refused the same way as one that does', async () => {
      const existing = await invoke('file:deleteFile', path.join(outside, 'secret.txt')).catch((e) => e.message)
      const missing = await invoke('file:deleteFile', path.join(outside, 'no-such.txt')).catch((e) => e.message)
      expect(missing).toBe(existing)
      expect(statSpy).not.toHaveBeenCalled()
    })

    it('control: a path inside the project does reach stat', async () => {
      await invoke('file:deleteFile', path.join(root, 'a.md'))
      expect(statSpy).toHaveBeenCalled()
    })
  })

  describe('negative contract: outside paths are refused and nothing is touched', () => {
    const refused = (channel: string, args: () => unknown[]) =>
      expect(invoke(channel, ...args())).rejects.toThrow('outside the project directory')

    it.each([
      ['file:readDirectory', () => [outside]],
      ['file:findByName', () => [outside, 'secret.txt']],
      ['file:readFile', () => [path.join(outside, 'secret.txt')]],
      ['file:readImage', () => [path.join(outside, 'pic.png')]],
      ['file:writeFile', () => [path.join(outside, 'secret.txt'), 'overwritten']],
      ['file:writeFile', () => [path.join(outside, 'new.md'), 'x']],
      ['file:writeFile', () => [path.join(outside, 'deep', 'er', 'new.md'), 'x', { createParentDirs: true }]],
      ['file:createFile', () => [outside, 'created']],
      ['file:createFolder', () => [outside, 'created']],
      ['file:deleteFile', () => [path.join(outside, 'secret.txt')]],
      ['file:deleteFolder', () => [path.join(outside, 'folder')]],
      ['file:rename', () => [path.join(outside, 'secret.txt'), 'renamed']],
      ['file:moveItem', () => [path.join(outside, 'secret.txt'), path.join(root, 'sub')]],
      ['file:moveItem', () => [path.join(root, 'a.md'), path.join(outside, 'folder')]],
      ['file:copyItem', () => [path.join(outside, 'secret.txt'), path.join(root, 'sub')]],
      ['file:copyItem', () => [path.join(root, 'a.md'), path.join(outside, 'folder')]],
      ['file:checkConflict', () => [outside, 'secret.txt']]
    ])('%s', async (channel, args) => {
      await refused(channel, args)
      expect(listOutside()).toEqual(['folder', 'pic.png', 'secret.txt'])
      expect(readFileSync(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret')
      expect(readdirSync(path.join(outside, 'folder'))).toEqual(['keep.txt'])
      expect(readFileSync(path.join(root, 'a.md'), 'utf8')).toBe('inside')
    })

    it('a file the user opened can be read, and nothing else can be done to it here (it is saved through file-watch:writeText)', async () => {
      const opened = path.join(outside, 'secret.txt')
      const picture = path.join(outside, 'pic.png')
      outsideFiles.allow(1, opened, opened)
      outsideFiles.allow(1, picture, picture)
      try {
        await expect(invoke('file:readFile', opened)).resolves.toBe('secret')
        await expect(invoke('file:readImage', picture)).resolves.toBeDefined()
        for (const [channel, args] of [
          ['file:writeFile', [opened, 'edited']],
          ['file:deleteFile', [opened]],
          ['file:rename', [opened, 'n']],
          ['file:moveItem', [opened, path.join(root, 'sub')]],
          ['file:copyItem', [opened, path.join(root, 'sub')]],
          ['file:readDirectory', [outside]],
          ['file:createFile', [outside, 'n']],
          ['file:readFile', [path.join(outside, 'folder', 'keep.txt')]]
        ] as Array<[string, unknown[]]>) {
          await expect(invoke(channel, ...args), channel).rejects.toThrow('outside the project directory')
        }
        expect(listOutside()).toEqual(['folder', 'pic.png', 'secret.txt'])
      } finally {
        outsideFiles.clear()
      }
    })

    it.skipIf(process.platform === 'win32')('a project link to a file the user opened stays closed, until the user opens that link', async () => {
      const secret = path.join(outside, 'secret.txt')
      const picture = path.join(outside, 'pic.png')
      const link = path.join(root, 'link.md')
      const pictureLink = path.join(root, 'link.png')
      symlinkSync(picture, pictureLink)
      outsideFiles.allow(1, secret, secret)
      outsideFiles.allow(1, picture, picture)
      try {
        for (const [channel, args] of [
          ['file:readFile', [link]],
          ['file:readFile', [path.join(root, 'dirlink', 'secret.txt')]],
          ['file:readImage', [pictureLink]],
          ['file:writeFile', [link, 'stolen']]
        ] as Array<[string, unknown[]]>) {
          await expect(invoke(channel, ...args), channel).rejects.toThrow('outside the project directory')
        }
        expect(readFileSync(secret, 'utf8')).toBe('secret')

        outsideFiles.allow(1, link, secret)
        await expect(invoke('file:readFile', link)).resolves.toBe('secret')
      } finally {
        outsideFiles.clear()
      }
    })

    it('a file opened in another project session is closed again', async () => {
      const opened = path.join(outside, 'secret.txt')
      outsideFiles.allow(1, opened, opened)
      try {
        await expect(invoke('file:readFile', opened)).resolves.toBe('secret')
        await openTestProject(root, { generation: 2 })
        await expect(invoke('file:readFile', opened)).rejects.toThrow('outside the project directory')
        await expect(invoke('file:writeFile', opened, 'x')).rejects.toThrow('outside the project directory')
        expect(readFileSync(opened, 'utf8')).toBe('secret')
      } finally {
        outsideFiles.clear()
      }
    })

    it.skipIf(process.platform === 'win32')('file:validatePath reads ~/ as the home folder', async () => {
      vi.stubEnv('HOME', '/etc')
      await expect(invoke('file:validatePath', '~/hosts')).resolves.toMatchObject({
        error: 'Access to system paths not allowed'
      })
    })

    it('read channels keep the read wording; channels that change things name a link as a reason', async () => {
      const outsideFile = path.join(outside, 'secret.txt')
      await expect(invoke('file:readFile', outsideFile)).rejects.toThrow(
        'Cannot read files outside the project directory'
      )
      for (const [channel, args] of [
        ['file:writeFile', [outsideFile, 'x']],
        ['file:createFile', [outside, 'n']],
        ['file:deleteFile', [outsideFile]],
        ['file:rename', [outsideFile, 'n']],
        ['file:moveItem', [path.join(root, 'a.md'), outside]],
        ['file:copyItem', [path.join(root, 'a.md'), outside]]
      ] as Array<[string, unknown[]]>) {
        await expect(invoke(channel, ...args), channel).rejects.toThrow(
          'Cannot change files outside the project directory, or through a link that leads outside it'
        )
      }
    })

    it('a missing target reads as "not found"', async () => {
      await expect(invoke('file:createFile', path.join(root, 'nope'), 'n')).rejects.toThrow('Item not found')
    })

    it('file:revealInFileManager answers with a message and never opens the file manager', async () => {
      await expect(invoke('file:revealInFileManager', path.join(outside, 'secret.txt'))).resolves.toBe(
        'Cannot reveal items outside the project'
      )
      expect(showItemInFolder).not.toHaveBeenCalled()
    })

    it('file:exists answers false for a value that is not a usable absolute path', async () => {
      await expect(invoke('file:exists', 'relative/path.md')).resolves.toBe(false)
      await expect(invoke('file:exists', '')).resolves.toBe(false)
      await expect(invoke('file:exists', path.join(outside, 'secret.txt'))).resolves.toBe(true)
      if (process.platform !== 'win32') {
        // A link inside the project that leads out does not answer as an existing file
        await expect(invoke('file:exists', path.join(root, 'link.md'))).resolves.toBe(false)
        await expect(invoke('file:exists', path.join(root, 'a.md'))).resolves.toBe(true)
      }
    })

    it('file:openProjectByPath refuses a value that is not an absolute path', async () => {
      await expect(invoke('file:openProjectByPath', 'relative/project')).rejects.toThrow('Invalid file path')
    })

    it.skipIf(process.platform === 'win32')(
      'file:validatePath checks the system folders on the canonical path',
      async () => {
        const blocked = { exists: false, error: 'Access to system paths not allowed' }
        await expect(invoke('file:validatePath', '/etc/hosts')).resolves.toEqual(blocked)
        if (process.platform === 'darwin') {
          await expect(invoke('file:validatePath', '/private/etc/hosts')).resolves.toEqual(blocked)
        }
        // A link in the project that leads into a system folder is judged by where it leads
        symlinkSync('/etc', path.join(root, 'sysetc'))
        await expect(invoke('file:validatePath', path.join(root, 'sysetc', 'hosts'))).resolves.toEqual(blocked)
      }
    )

    it('file:validatePath answers a path that is not absolute as invalid', async () => {
      await expect(invoke('file:validatePath', 'relative.md')).resolves.toEqual({
        exists: false,
        error: 'Invalid file path'
      })
    })

    it('a project-relative value is not resolved against anything', async () => {
      await expect(invoke('file:readFile', 'a.md')).rejects.toThrow('Invalid file path')
      await expect(invoke('file:createFile', 'sub', 'x')).rejects.toThrow('Invalid file path')
    })

    describe.skipIf(process.platform === 'win32')('through a link inside the project that leads out', () => {
      it.each([
        ['file:readDirectory', () => [path.join(root, 'dirlink')]],
        ['file:readFile', () => [path.join(root, 'link.md')]],
        ['file:readImage', () => [path.join(root, 'dirlink', 'pic.png')]],
        ['file:writeFile', () => [path.join(root, 'link.md'), 'overwritten']],
        ['file:writeFile', () => [path.join(root, 'dirlink', 'new.md'), 'x']],
        ['file:writeFile', () => [path.join(root, 'dirlink', 'er', 'new.md'), 'x', { createParentDirs: true }]],
        ['file:createFile', () => [path.join(root, 'dirlink'), 'created']],
        ['file:createFolder', () => [path.join(root, 'dirlink'), 'created']],
        ['file:deleteFile', () => [path.join(root, 'dirlink', 'secret.txt')]],
        ['file:deleteFolder', () => [path.join(root, 'dirlink', 'folder')]],
        ['file:rename', () => [path.join(root, 'dirlink', 'secret.txt'), 'renamed']],
        ['file:moveItem', () => [path.join(root, 'a.md'), path.join(root, 'dirlink')]],
        ['file:moveItem', () => [path.join(root, 'dirlink', 'secret.txt'), path.join(root, 'sub')]],
        ['file:copyItem', () => [path.join(root, 'link.md'), path.join(root, 'sub')]],
        ['file:copyItem', () => [path.join(root, 'a.md'), path.join(root, 'dirlink')]],
        ['file:checkConflict', () => [path.join(root, 'dirlink'), 'secret.txt']]
      ])('%s', async (channel, args) => {
        await refused(channel, args)
        expect(listOutside()).toEqual(['folder', 'pic.png', 'secret.txt'])
        expect(readFileSync(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret')
        expect(readdirSync(path.join(outside, 'folder'))).toEqual(['keep.txt'])
      })

      it('file:getStats refuses a path that looks inside and leads out', async () => {
        await expect(invoke('file:getStats', path.join(root, 'link.md'))).rejects.toThrow(
          'outside the project directory'
        )
      })

      it('file:revealInFileManager refuses it with a message', async () => {
        await expect(invoke('file:revealInFileManager', path.join(root, 'dirlink'))).resolves.toBe(
          'Cannot reveal items outside the project'
        )
        expect(showItemInFolder).not.toHaveBeenCalled()
      })
    })

    it('every channel refuses when no project is open', async () => {
      await openTestProject(null)
      for (const [channel, args] of [
        ['file:readDirectory', [root]],
        ['file:readFile', [path.join(root, 'a.md')]],
        ['file:readImage', [path.join(root, 'pic.png')]],
        ['file:writeFile', [path.join(root, 'a.md'), 'x']],
        ['file:createFile', [root, 'n']],
        ['file:createFolder', [root, 'n']],
        ['file:deleteFile', [path.join(root, 'a.md')]],
        ['file:deleteFolder', [path.join(root, 'sub')]],
        ['file:rename', [path.join(root, 'a.md'), 'n']],
        ['file:moveItem', [path.join(root, 'a.md'), path.join(root, 'sub')]],
        ['file:copyItem', [path.join(root, 'a.md'), path.join(root, 'sub')]],
        ['file:checkConflict', [root, 'a.md']]
      ] as Array<[string, unknown[]]>) {
        await expect(invoke(channel, ...args), channel).rejects.toThrow('No project is open')
      }
      expect(readFileSync(path.join(root, 'a.md'), 'utf8')).toBe('inside')
    })

    it.each(['.', '..'])('rejects the dot-segment name %j on every channel that takes a name', async (name) => {
      const before = readdirSync(base).sort()
      await expect(invoke('file:createFile', root, name)).rejects.toThrow('Invalid')
      await expect(invoke('file:createFolder', root, name)).rejects.toThrow('Invalid')
      await expect(invoke('file:rename', path.join(root, 'a.md'), name)).rejects.toThrow('Invalid')
      await expect(
        invoke('file:moveItem', path.join(root, 'a.md'), path.join(root, 'sub'), name)
      ).rejects.toThrow('Invalid')
      await expect(invoke('file:copyItem', path.join(root, 'sub'), root, name)).rejects.toThrow('Invalid')
      expect(readdirSync(base).sort()).toEqual(before)
    })

    it.each(['...', '.. '])('a name such as %j never lands outside the folder it is placed in', async (name) => {
      const before = readdirSync(base).sort()
      await invoke('file:copyItem', path.join(root, 'sub'), root, name).catch(() => undefined)
      expect(readdirSync(base).sort()).toEqual(before)
    })

    it('names with a separator are rejected, not stripped', async () => {
      await expect(invoke('file:createFile', root, 'sub/escape')).rejects.toThrow('Invalid name')
      await expect(invoke('file:createFolder', root, '..\\escape')).rejects.toThrow('Invalid name')
      await expect(invoke('file:rename', path.join(root, 'a.md'), '../b.md')).rejects.toThrow('Invalid name')
      await expect(invoke('file:moveItem', path.join(root, 'a.md'), root, 'x/y')).rejects.toThrow(
        'Invalid new name'
      )
      await expect(invoke('file:copyItem', path.join(root, 'a.md'), root, 'x/y')).rejects.toThrow(
        'Invalid new name'
      )
      expect(readdirSync(root).sort()).toEqual(
        process.platform === 'win32' ? ['a.md', 'pic.png', 'sub'] : ['a.md', 'dirlink', 'link.md', 'pic.png', 'sub']
      )
    })

    it('the root cannot be deleted, renamed, moved or written as a file', async () => {
      await expect(invoke('file:deleteFolder', root)).rejects.toThrow('project root')
      await expect(invoke('file:deleteFile', root)).rejects.toThrow('project root')
      await expect(invoke('file:rename', root, 'other')).rejects.toThrow('project root')
      await expect(invoke('file:moveItem', root, path.join(root, 'sub'))).rejects.toThrow('project root')
      await expect(invoke('file:writeFile', root, 'x')).rejects.toThrow('project root')
      expect(existsSync(root)).toBe(true)
    })
  })

  describe('positive contract: inside paths work and answers keep the caller’s spelling', () => {
    it('reads, lists and stats inside the project', async () => {
      await expect(invoke('file:readFile', path.join(root, 'a.md'))).resolves.toBe('inside')
      const tree = await invoke('file:readDirectory', root)
      expect(tree.map((node: { name: string }) => node.name)).toContain('a.md')
      expect(tree[0].path.startsWith(root)).toBe(true)
      await expect(invoke('file:getStats', path.join(root, 'a.md'))).resolves.toMatchObject({ size: 6 })
      await expect(invoke('file:checkConflict', root, 'A.MD')).resolves.toBe(true)
      await expect(invoke('file:findByName', root, 'A.MD')).resolves.toEqual({
        paths: [path.join(root, 'a.md')],
        truncated: false
      })
      await expect(invoke('file:checkConflict', path.join(root, 'missing-dir'), 'x')).resolves.toBe(false)
    })

    it('passes the generation it checked the request under to the search (round 3, item 4)', async () => {
      const search = vi.spyOn(fileService, 'findByName')
      await invoke('file:findByName', root, 'a.md')
      expect(search).toHaveBeenCalledWith(root, 'a.md', expect.any(String), expect.any(Number))
      search.mockRestore()
    })

    it('searches by name from the project root only (review of #320, item 9)', async () => {
      await expect(invoke('file:findByName', path.join(root, 'sub'), 'a.md')).rejects.toThrow(
        'Path is not the kind of item this action needs'
      )
    })

    it('writes, and restores a missing folder chain only on request', async () => {
      const nested = path.join(root, 'docs', 'deep', 'note.md')
      await expect(invoke('file:writeFile', nested, 'x')).rejects.toMatchObject({ code: 'ENOENT' })
      expect(existsSync(path.join(root, 'docs'))).toBe(false)
      await expect(invoke('file:writeFile', nested, 'x', { createParentDirs: false })).rejects.toThrow()
      await expect(invoke('file:writeFile', nested, 'x', { createParentDirs: true })).resolves.toBe(true)
      expect(readFileSync(nested, 'utf8')).toBe('x')
    })

    it.skipIf(process.platform === 'win32')('creates, renames, copies and moves, and answers with paths built from the request', async () => {
      const aliasRoot = path.join(base, 'alias')
      symlinkSync(root, aliasRoot)
      await openTestProject(aliasRoot)
      // The tree the renderer holds is keyed by the alias spelling
      expect(await invoke('file:createFile', aliasRoot, 'fresh')).toBe(path.join(aliasRoot, 'fresh.md'))
      expect(await invoke('file:createFolder', aliasRoot, 'folder2')).toBe(path.join(aliasRoot, 'folder2'))
      expect(existsSync(path.join(root, 'fresh.md'))).toBe(true)
      expect(await invoke('file:rename', path.join(aliasRoot, 'fresh.md'), 'renamed.md')).toBe(
        path.join(aliasRoot, 'renamed.md')
      )
      expect(await invoke('file:copyItem', path.join(aliasRoot, 'a.md'), path.join(aliasRoot, 'sub'))).toEqual({
        path: path.join(aliasRoot, 'sub', 'a.md')
      })
      expect(
        await invoke('file:moveItem', path.join(aliasRoot, 'renamed.md'), path.join(aliasRoot, 'folder2'))
      ).toMatchObject({ path: path.join(aliasRoot, 'folder2', 'renamed.md') })
      expect(existsSync(path.join(root, 'folder2', 'renamed.md'))).toBe(true)
      // A name search walks the real root and answers in the alias spelling
      expect(await invoke('file:findByName', aliasRoot, 'a.md')).toEqual({
        paths: [path.join(aliasRoot, 'a.md'), path.join(aliasRoot, 'sub', 'a.md')],
        truncated: false
      })
    })

    it.skipIf(process.platform === 'win32')('copying a link inside the project keeps the name the link was given', async () => {
      symlinkSync(path.join(root, 'a.md'), path.join(root, 'alias.md'))
      const copied = await invoke('file:copyItem', path.join(root, 'alias.md'), path.join(root, 'sub'))
      expect(copied.path).toBe(path.join(root, 'sub', 'alias.md'))
      // A file link is copied as the content it resolved to
      expect(lstatSync(path.join(root, 'sub', 'alias.md')).isSymbolicLink()).toBe(false)
      expect(readFileSync(path.join(root, 'sub', 'alias.md'), 'utf8')).toBe('inside')
    })

    // Regression: the service copies a file link's target, so without the handler's own look the answer said nothing
    it.skipIf(process.platform === 'win32')('a copied file link is reported as a link; a plain file and a plain folder are not', async () => {
      symlinkSync(path.join(root, 'a.md'), path.join(root, 'alias.md'))
      mkdirSync(path.join(root, 'plain-folder'))
      const target = path.join(root, 'sub')
      expect(await invoke('file:copyItem', path.join(root, 'alias.md'), target)).toEqual({ path: path.join(target, 'alias.md'), isSymlink: true })
      expect(await invoke('file:copyItem', path.join(root, 'a.md'), target, 'plain.md')).toEqual({ path: path.join(target, 'plain.md') })
      expect(await invoke('file:copyItem', path.join(root, 'plain-folder'), target)).toEqual({ path: path.join(target, 'plain-folder') })
    })

    it.skipIf(process.platform === 'win32')('a copied folder link stays a link and is reported as one', async () => {
      mkdirSync(path.join(root, 'real-folder'))
      writeFileSync(path.join(root, 'real-folder', 'inner.md'), 'inner')
      symlinkSync(path.join(root, 'real-folder'), path.join(root, 'folder-link'))
      const copied = await invoke('file:copyItem', path.join(root, 'folder-link'), path.join(root, 'sub'))
      expect(copied.path).toBe(path.join(root, 'sub', 'folder-link'))
      expect(copied.isSymlink).toBe(true)
      expect(lstatSync(path.join(root, 'sub', 'folder-link')).isSymbolicLink()).toBe(true)
      expect(existsSync(path.join(root, 'sub', 'folder-link', 'inner.md'))).toBe(true)
    })

    it.skipIf(process.platform === 'win32')(
      'deleting or renaming a link removes or renames the link, never what it leads to',
      async () => {
        await invoke('file:rename', path.join(root, 'link.md'), 'renamed-link.md')
        expect(lstatSync(path.join(root, 'renamed-link.md')).isSymbolicLink()).toBe(true)
        // To the trash: the link's own path is handed over, never its target
        await invoke('file:deleteFile', path.join(root, 'renamed-link.md'))
        expect(trashItem).toHaveBeenLastCalledWith(path.join(root, 'renamed-link.md'))
        await invoke('file:deleteFile', path.join(root, 'renamed-link.md'), true)
        expect(existsSync(path.join(root, 'renamed-link.md'))).toBe(false)
        expect(readFileSync(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret')

        await invoke('file:deleteFolder', path.join(root, 'dirlink'))
        expect(trashItem).toHaveBeenLastCalledWith(path.join(root, 'dirlink'))
        await invoke('file:deleteFolder', path.join(root, 'dirlink'), true)
        expect(existsSync(path.join(root, 'dirlink'))).toBe(false)
        expect(readdirSync(path.join(outside, 'folder'))).toEqual(['keep.txt'])
      }
    )

    it('a project folder that is gone is named as such', async () => {
      rmSync(root, { recursive: true })
      await expect(invoke('file:writeFile', path.join(root, 'docs', 'a.md'), 'x', { createParentDirs: true })).rejects.toThrow(
        'The project folder no longer exists'
      )
      expect(existsSync(root)).toBe(false)
    })

    it('reveals an inside item at its canonical path and the root itself', async () => {
      await expect(invoke('file:revealInFileManager', path.join(root, 'a.md'))).resolves.toBe('')
      expect(showItemInFolder).toHaveBeenCalledWith(path.join(realpathSync.native(root), 'a.md'))
      await expect(invoke('file:revealInFileManager', root)).resolves.toBe('')
    })

    it('does not mention paths in the refusal log', async () => {
      await invoke('file:readFile', path.join(outside, 'secret.txt')).catch(() => undefined)
      const logged = JSON.stringify(vi.mocked(logger.warn).mock.calls) + JSON.stringify(vi.mocked(logger.error).mock.calls)
      expect(logged).not.toContain(outside)
      expect(logged).not.toContain('secret.txt')
    })

    it('the service is not asked to read when the path was refused', async () => {
      const read = vi.spyOn(fileService, 'readFile')
      await invoke('file:readFile', path.join(outside, 'secret.txt')).catch(() => undefined)
      expect(read).not.toHaveBeenCalled()
    })
  })

  describe('object payloads: one strict request object per channel', () => {
    /** A valid request for every channel that takes a path, to add a stray key to. */
    const validRequests = (): Array<[string, Record<string, unknown>]> => [
      ['file:readDirectory', { dirPath: root }],
      ['file:readFile', { filePath: path.join(root, 'a.md') }],
      ['file:readImage', { filePath: path.join(root, 'pic.png') }],
      ['file:writeFile', { filePath: path.join(root, 'a.md'), content: 'x' }],
      ['file:getStats', { filePath: path.join(root, 'a.md') }],
      ['file:createFile', { dirPath: root, name: 'n.md' }],
      ['file:createFolder', { dirPath: root, name: 'n' }],
      ['file:deleteFile', { filePath: path.join(root, 'a.md') }],
      ['file:deleteFolder', { filePath: path.join(root, 'sub') }],
      ['file:rename', { oldPath: path.join(root, 'a.md'), newName: 'n.md' }],
      ['file:moveItem', { sourcePath: path.join(root, 'a.md'), targetParentPath: path.join(root, 'sub') }],
      ['file:copyItem', { sourcePath: path.join(root, 'a.md'), targetParentPath: path.join(root, 'sub') }],
      ['file:checkConflict', { targetParentPath: root, itemName: 'a.md' }],
      ['file:openProjectByPath', { projectPath: root }]
    ]

    it('refuses a key that is not part of the request, and touches nothing', async () => {
      for (const [channel, request] of validRequests()) {
        await expect(invokeRaw(channel, { ...request, extra: 1 }), channel).rejects.toThrow('Unrecognized key')
      }
      expect(readdirSync(root).sort()).toEqual(
        process.platform === 'win32' ? ['a.md', 'pic.png', 'sub'] : ['a.md', 'dirlink', 'link.md', 'pic.png', 'sub']
      )
      expect(readFileSync(path.join(root, 'a.md'), 'utf8')).toBe('inside')
    })

    it('refuses positional arguments in place of the request object', async () => {
      for (const [channel, request] of validRequests()) {
        await expect(invokeRaw(channel, ...Object.values(request)), channel).rejects.toThrow()
      }
      expect(readFileSync(path.join(root, 'a.md'), 'utf8')).toBe('inside')
    })

    it('refuses a request that is missing', async () => {
      for (const [channel] of validRequests()) {
        await expect(invokeRaw(channel), channel).rejects.toThrow()
      }
    })

    it('the channels that answer with a value still refuse a stray key', async () => {
      const file = path.join(root, 'a.md')
      await expect(invokeRaw('file:exists', { filePath: file, extra: 1 })).resolves.toBe(false)
      await expect(invokeRaw('file:revealInFileManager', { filePath: file, extra: 1 })).resolves.toBe('Invalid path')
      await expect(invokeRaw('file:validatePath', { filePath: file, extra: 1 })).resolves.toMatchObject({
        exists: false
      })
      expect(showItemInFolder).not.toHaveBeenCalled()
    })

    it('refuses a write option other than a literal true', async () => {
      const file = path.join(root, 'a.md')
      await expect(invokeRaw('file:writeFile', { filePath: file, content: 'x', createParentDirs: false })).rejects.toThrow()
      await expect(invokeRaw('file:writeFile', { filePath: file, content: 'x', createParentDirs: 'yes' })).rejects.toThrow()
      expect(readFileSync(file, 'utf8')).toBe('inside')
    })
  })

  describe('file:writeFile generation', () => {
    const file = (): string => path.join(root, 'a.md')

    it('writes when the generation is the open project’s', async () => {
      await openTestProject(root, { generation: 7 })
      await expect(invoke('file:writeFile', file(), 'fresh', { generation: 7 })).resolves.toBe(true)
      expect(readFileSync(file(), 'utf8')).toBe('fresh')
    })

    it('writes when no generation is named', async () => {
      await openTestProject(root, { generation: 7 })
      await expect(invoke('file:writeFile', file(), 'fresh')).resolves.toBe(true)
      expect(readFileSync(file(), 'utf8')).toBe('fresh')
    })

    it('refuses with PROJECT_CHANGED when the project moved on, and writes nothing', async () => {
      await openTestProject(root, { generation: 8 })
      const write = vi.spyOn(fileService, 'writeFile')
      await expect(invoke('file:writeFile', file(), 'stale', { generation: 7 })).rejects.toThrow(
        'The project changed while the request was running'
      )
      expect(write).not.toHaveBeenCalled()
      expect(readFileSync(file(), 'utf8')).toBe('inside')
    })

    it('refuses when no project is open any more', async () => {
      await openTestProject(null)
      await expect(invoke('file:writeFile', file(), 'stale', { generation: 7 })).rejects.toThrow(
        'The project changed while the request was running'
      )
      expect(readFileSync(file(), 'utf8')).toBe('inside')
    })

    it('refuses before it restores a missing folder', async () => {
      await openTestProject(root, { generation: 9 })
      const deep = path.join(root, 'gone', 'deep', 'a.md')
      await expect(
        invoke('file:writeFile', deep, 'x', { createParentDirs: true, generation: 7 })
      ).rejects.toThrow('The project changed while the request was running')
      expect(existsSync(path.join(root, 'gone'))).toBe(false)
    })

    it('rejects a generation that is not an integer', async () => {
      await expect(invoke('file:writeFile', file(), 'x', { generation: 1.5 })).rejects.toThrow()
      await expect(invoke('file:writeFile', file(), 'x', { generation: '1' })).rejects.toThrow()
      expect(readFileSync(file(), 'utf8')).toBe('inside')
    })
  })
})
