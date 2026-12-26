// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * file-handlers.validatePath.test.ts
 *
 * Tests for file:validatePath IPC handler
 *
 * Test groups:
 * - Input validation
 * - Security: system path blocking, Windows network paths
 * - Files inside and outside the open project (the renderer cannot name one)
 * - File existence checks
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import path from 'node:path'

/** A rooted path on the host: `/x` is not absolute on Windows. */
const abs = (value: string): string => path.resolve(value)

// Capture registered handlers
const handlers: Record<string, (...args: unknown[]) => unknown> = {}

// Use vi.hoisted for mocks
const { mockStat, mockRealpath, sessionState } = vi.hoisted(() => ({
  mockStat: vi.fn(),
  /** Resolves nothing unless a test says where a name leads. */
  mockRealpath: vi.fn(async (_path: string): Promise<string> => { throw new Error('not resolved') }),
  sessionState: { snapshot: null as null | Record<string, unknown> }
}))

// Mock electron
vi.mock('./senderValidation', () => ({ isTrustedSender: () => true,
    isTrustedAppSender: () => true }))

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers[channel] = handler
    })
  },
  dialog: {
    showOpenDialog: vi.fn()
  },
  BrowserWindow: {
    getAllWindows: vi.fn(() => [])
  }
}))

// Mock ProjectService as a class
vi.mock('../services/ProjectService', () => ({
  ProjectService: class MockProjectService {
    switchProject = vi.fn()
    session = { current: () => sessionState.snapshot, require: () => { throw new Error('no project') }, onChange: () => () => {} }
  }
}))

// Mock other services
vi.mock('../services/FileService', () => ({
  fileService: {
    getProjectPath: vi.fn(() => null),
    setProjectPath: vi.fn()
  }
}))

vi.mock('../services/FileWatcherService', () => ({
  fileWatcherService: { bindSession: vi.fn(), suspendAll: vi.fn(async () => {}), resumeSuspended: vi.fn(async () => {}), endSuspended: vi.fn(async () => {}) }
}))

vi.mock('../services/DirectoryWatcherService', () => ({
  directoryWatcherService: {
    stopAll: vi.fn(),
    setProjectPath: vi.fn()
  }
}))

vi.mock('../services/SettingsService', () => ({
  settingsService: {
    setLastProjectPath: vi.fn(),
    getLastProjectPath: vi.fn(),
    clearLastProjectPath: vi.fn(),
    addRecentProject: vi.fn()
  }
}))

vi.mock('fs/promises', () => ({
  stat: mockStat,
  realpath: mockRealpath
}))

// Mock ProjectLockService to avoid app.getPath dependency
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

// Import after mocks
import { registerFileHandlers } from './file-handlers'
import { registerValidatePathHandler } from './validate-path-handler'
import { defaultConfinementDeps } from './confinement/resolveConfinedPath'

describe('file:validatePath', () => {
  let validatePath: (event: unknown, request: unknown) => Promise<unknown>

  beforeEach(() => {
    vi.clearAllMocks()
    // Clear handlers
    Object.keys(handlers).forEach((key) => delete handlers[key])
    // Register handlers
    registerFileHandlers()
    validatePath = handlers['file:validatePath'] as typeof validatePath
  })

  describe('input validation', () => {
    it('returns error for null filePath', async () => {
      const result = await validatePath({}, { filePath: null as unknown as string })
      expect(result).toEqual({ exists: false, error: 'Invalid file path' })
    })

    it('returns error for undefined filePath', async () => {
      const result = await validatePath({}, { filePath: undefined as unknown as string })
      expect(result).toEqual({ exists: false, error: 'Invalid file path' })
    })

    it('returns error for non-string filePath', async () => {
      const result = await validatePath({}, { filePath: 123 as unknown as string })
      expect(result).toEqual({ exists: false, error: 'Invalid file path' })
    })

    it('returns error for empty string', async () => {
      const result = await validatePath({}, { filePath: '' })
      expect(result).toEqual({ exists: false, error: 'Invalid file path' })
    })

    it('returns error for whitespace-only string', async () => {
      const result = await validatePath({}, { filePath: '   ' })
      expect(result).toEqual({ exists: false, error: 'Empty file path' })
    })
  })

  describe('security: system path blocking', () => {
    const isWindows = process.platform === 'win32'

    if (isWindows) {
      it('blocks C:\\Windows paths', async () => {
        const result = await validatePath({}, { filePath: 'C:\\Windows\\System32\\cmd.exe' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })

      it('blocks C:\\Program Files paths', async () => {
        const result = await validatePath({}, { filePath: 'C:\\Program Files\\app\\file.exe' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })

      it('blocks paths case-insensitively on Windows', async () => {
        const result = await validatePath({}, { filePath: 'c:\\windows\\system32\\file.dll' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })
    } else {
      it('blocks /etc paths', async () => {
        const result = await validatePath({}, { filePath: '/etc/passwd' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })

      it('blocks /usr paths', async () => {
        const result = await validatePath({}, { filePath: '/usr/bin/node' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })

      it('blocks /bin paths', async () => {
        const result = await validatePath({}, { filePath: '/bin/bash' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })

      it('blocks /sbin paths', async () => {
        const result = await validatePath({}, { filePath: '/sbin/init' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })

      it('blocks /System paths (macOS)', async () => {
        const result = await validatePath({}, { filePath: '/System/Library/file' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })

      it('blocks /Library paths (macOS)', async () => {
        const result = await validatePath({}, { filePath: '/Library/Application Support/file' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })

      it('blocks /private/var paths (macOS)', async () => {
        const result = await validatePath({}, { filePath: '/private/var/log/system.log' })
        expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
      })

      it('allows user home directory paths', async () => {
        mockStat.mockResolvedValue({ isFile: () => true })
        const result = await validatePath({}, { filePath: '/Users/test/project/file.ts' })
        expect(result).toHaveProperty('exists', true)
      })

      it('allows project paths', async () => {
        mockStat.mockResolvedValue({ isFile: () => true })
        const result = await validatePath({}, { filePath: '/home/user/projects/myapp/src/index.ts' })
        expect(result).toHaveProperty('exists', true)
      })
    }
  })

  describe('security: Windows network paths', () => {
    it.each([
      '\\\\server\\share\\a.md',
      '//server/share/a.md',
      '\\\\?\\UNC\\server\\share\\a.md',
      '\\\\.\\pipe\\x'
    ])('refuses %s before any file system call', async (filePath) => {
      const session = { current: () => null, require: () => { throw new Error('no project') }, onChange: () => () => {} }
      registerValidatePathHandler(session, { ...defaultConfinementDeps, path: path.win32, platform: 'win32' })
      mockStat.mockResolvedValue({ isFile: () => true })
      const result = await handlers['file:validatePath']({}, { filePath })
      expect(result).toMatchObject({ exists: false })
      expect(mockStat).not.toHaveBeenCalled()
    })
  })

  describe('and the open project', () => {
    const projectRoot = abs('/project')

    beforeEach(() => {
      sessionState.snapshot = {
        generation: 1,
        root: projectRoot,
        realRoot: projectRoot,
        caseSensitive: process.platform === 'linux',
        ownerWebContentsId: null
      }
      mockStat.mockResolvedValue({ isFile: () => true })
    })

    afterEach(() => {
      sessionState.snapshot = null
    })

    it.each(['/project/src/file.ts', '/other/file.ts'])('finds %s, inside the project or not', async (file) => {
      const result = await validatePath({}, { filePath: abs(file) })
      expect(result).toEqual({ exists: true, absolutePath: abs(file), isFile: true })
    })

    it('resolves .. before it decides', async () => {
      const up = `${projectRoot}${path.sep}..${path.sep}`
      await expect(validatePath({}, { filePath: `${up}other` })).resolves.toHaveProperty('exists', true)
      expect(mockStat).toHaveBeenCalledWith(abs('/other'))
      // The tests may run from another drive than C:, and only C: holds the Windows folder
      const system = process.platform === 'win32' ? 'C:\\project\\..\\Windows\\x' : `${up}etc/passwd`
      await expect(validatePath({}, { filePath: system })).resolves.toEqual({
        exists: false,
        error: 'Access to system paths not allowed'
      })
    })

    it('never calls a file of the open project a system file, wherever the project lies', async () => {
      const systemFolder = process.platform === 'win32' ? 'C:\\Boot' : '/usr'
      const root = path.join(systemFolder, 'app')
      sessionState.snapshot = { ...sessionState.snapshot, root, realRoot: root }
      await expect(validatePath({}, { filePath: path.join(root, 'a.md') })).resolves.toHaveProperty('exists', true)
      for (const outside of ['app-evil', 'other']) {
        await expect(validatePath({}, { filePath: path.join(systemFolder, outside, 'a.md') })).resolves.toEqual({
          exists: false,
          error: 'Access to system paths not allowed'
        })
      }
    })

    it.each([
      ['an ordinary place, wherever the project lies', abs('/other/a.md'), true],
      ['a system folder', process.platform === 'win32' ? 'C:\\Windows\\a.md' : '/etc/a.md', false]
    ])('follows a project link to %s', async (_where, real, exists) => {
      const root = path.join(process.platform === 'win32' ? 'C:\\Boot' : '/usr', 'app')
      sessionState.snapshot = { ...sessionState.snapshot, root, realRoot: root }
      mockRealpath.mockResolvedValueOnce(real)
      await expect(validatePath({}, { filePath: path.join(root, 'link.md') })).resolves.toMatchObject({ exists })
    })

    it('refuses a request that names a project root, so the renderer cannot say where the project is', async () => {
      const lying = await validatePath(
        {},
        { filePath: abs('/other/file.ts'), projectRoot: abs('/other') }
      )
      expect(lying).toMatchObject({ exists: false, error: expect.stringContaining('projectRoot') })
    })

    it('refuses a bare string in place of the request object', async () => {
      const result = await validatePath({}, abs('/project/src/file.ts'))
      expect(result).toMatchObject({ exists: false })
    })

    it('finds a file when no project is open', async () => {
      sessionState.snapshot = null
      const result = await validatePath({}, { filePath: abs('/project/src/file.ts') })
      expect(result).toHaveProperty('exists', true)
    })

    it('still blocks system paths whatever the project', async () => {
      if (process.platform === 'win32') return
      const result = await validatePath({}, { filePath: '/etc/passwd' })
      expect(result).toEqual({ exists: false, error: 'Access to system paths not allowed' })
    })
  })

  describe('file existence', () => {
    it('returns exists: true for existing file', async () => {
      mockStat.mockResolvedValue({ isFile: () => true })
      const result = await validatePath({}, { filePath: abs('/home/user/file.ts') })
      expect(result).toEqual({
        exists: true,
        absolutePath: abs('/home/user/file.ts'),
        isFile: true
      })
    })

    it('returns exists: false for directories', async () => {
      mockStat.mockResolvedValue({ isFile: () => false })
      const result = await validatePath({}, { filePath: abs('/home/user/folder') })
      expect(result).toEqual({ exists: false, error: 'Path is not a file' })
    })

    it('returns exists: false for non-existent paths (ENOENT)', async () => {
      const error = new Error('ENOENT') as NodeJS.ErrnoException
      error.code = 'ENOENT'
      mockStat.mockRejectedValue(error)
      const result = await validatePath({}, { filePath: abs('/home/user/missing.ts') })
      expect(result).toEqual({ exists: false })
    })

    it('returns error message for permission errors', async () => {
      const error = new Error('Permission denied') as NodeJS.ErrnoException
      error.code = 'EACCES'
      mockStat.mockRejectedValue(error)
      const result = await validatePath({}, { filePath: abs('/home/user/protected.ts') })
      expect(result).toEqual({ exists: false, error: 'Permission denied' })
    })
  })
})
