// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The exact list of channels that also take a file outside the project
 * (ADR 0015, rule 5). A new one is a decision: change this list, the ADR,
 * `docs/ipc-patterns.md` and `docs/api-services.md` together.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const { optedIn } = vi.hoisted(() => ({ optedIn: [] as string[] }))

vi.mock('electron', () => ({
  app: { getPath: () => '/nowhere', getVersion: () => '0', on: vi.fn(), isPackaged: false },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  dialog: {},
  shell: {}
}))
vi.mock('./confinement/registerConfinedHandle', () => ({
  registerConfinedHandle: (channel: string, { paths, optionalPaths }: Record<string, Record<string, { outside?: string }> | undefined>) => {
    const bindings = Object.values({ ...paths, ...optionalPaths })
    if (bindings.some((binding) => binding.outside === 'opened')) optedIn.push(channel)
  }
}))
vi.mock('../services/ProjectService', () => ({
  ProjectService: class {
    session = { current: () => null, require: () => null, onChange: () => () => {} }
  }
}))
vi.mock('../services/ProjectLockService', () => ({ projectLockService: {} }))
vi.mock('../services/LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { projectService, registerFileHandlers } from './file-handlers'
import { registerFileWatcherHandlers } from './file-watcher-handlers'

/** Modules that name the opt-in in code, and are registered below. */
const REGISTRARS = ['file-handlers.ts', 'file-watcher-handlers.ts']

describe('files outside the project', () => {
  it('are taken by exactly these channels', () => {
    registerFileHandlers()
    registerFileWatcherHandlers(projectService.session)
    expect(optedIn.sort()).toEqual([
      'file-watch:probe',
      'file-watch:readText',
      'file-watch:subscribe',
      'file-watch:writeText',
      'file:readFile',
      'file:readImage'
    ])
  })

  it('are named by no other module that registers channels', () => {
    const naming = readdirSync(__dirname, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .filter((file) => /^(?!\s*(?:\*|\/\/)).*\boutside: 'opened'/m.test(readFileSync(path.join(__dirname, file), 'utf8')))
    expect(naming.sort()).toEqual(REGISTRARS)
  })
})
