// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The channels that reach files outside the project, by name: a lost one breaks its feature with no other sign. */
import { expect, it, vi } from 'vitest'

const { channels } = vi.hoisted(() => ({ channels: [] as string[] }))
vi.mock('electron', () => ({ BrowserWindow: {}, dialog: {}, shell: {} }))
vi.mock('./registry', () => ({ registerHandle: (channel: string) => channels.push(channel) }))

import type { ProjectSession } from '../services/session/ProjectSession'
import { registerBeyondProjectHandlers } from './beyond-project-handlers'

it('registers each channel once', () => {
  registerBeyondProjectHandlers({ onChange: () => () => {}, current: () => null } as unknown as ProjectSession)
  expect(channels.sort()).toEqual([
    'file:copyFromExternal',
    'file:moveBatchFromExternal',
    'file:moveFromExternal',
    'file:selectExternalFiles',
    'file:useFromTerminal',
    'file:validateExternal',
    'terminal:confirmHyperlink',
    'terminal:resolveFileLink'
  ])
})
