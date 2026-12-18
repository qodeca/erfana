// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The menu-layer model of a menu's items (#530 QG F13; QG-6 M1): an item drawn
 * with an icon in the DOM but no `iconName` would lose its icon in the layer,
 * so the model says so in development.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const log = vi.hoisted(() => ({ logger: { warn: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('../../utils/logger', () => log)

import { toMenuModel } from './menuModel'
import { menuIcon, menuIconFields } from './menuIcons'
import { promptMenuItems } from '../Comments/overlay/selectMenuItems'

const OPTIONS = { revision: 0, initialFocus: 'first', dismissible: true } as const

afterEach(() => {
  log.logger.warn.mockReset()
})

describe('toMenuModel', () => {
  it('carries an item\'s icon name, and logs nothing when every icon has one', () => {
    const model = toMenuModel([{ label: 'Explain', ...menuIconFields('lightbulb'), action: () => undefined }], OPTIONS)
    expect(model?.items[0]).toMatchObject({ label: 'Explain', icon: 'lightbulb' })
    expect(log.logger.warn).not.toHaveBeenCalled()
  })

  it('logs in development when an item has an icon but no iconName (it would draw without it in the layer)', () => {
    const model = toMenuModel([{ label: 'notes.md', icon: menuIcon('lightbulb'), action: () => undefined, testId: 'item-explain' }], OPTIONS)
    expect(model?.items[0]).not.toHaveProperty('icon')
    // Named by its test id, never its label (a label may hold a file name).
    expect(log.logger.warn).toHaveBeenCalledWith(expect.stringContaining('no iconName'), { testId: 'item-explain' })
  })
})

describe('promptMenuItems (QG-6 M1)', () => {
  it('gives every prompt item its drawn icon and, for a layer name, its iconName', () => {
    const action = (): void => undefined
    const items = promptMenuItems([
      { label: 'Explain', iconName: 'lightbulb', action, testId: 'explain' },
      { label: 'Odd', iconName: 'not-a-layer-icon', action, disabled: true }
    ])
    expect(items[0]).toMatchObject({ label: 'Explain', iconName: 'lightbulb', testId: 'explain' })
    expect(items[0].icon).toBeTruthy()
    expect(items[1]).toMatchObject({ label: 'Odd', disabled: true })
    expect(items[1]).not.toHaveProperty('iconName')
  })
})
