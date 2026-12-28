// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The test-hook surface (spec 025 solution design § 12, T3): installed once on
 * a global, carrying the sentinel the bundle check looks for, with every hook
 * method deferred off the inspector interrupt (#547). That the sentinel
 * matches `scripts/check-no-test-hooks.mjs` is checked by that script's own
 * test.
 */
import { describe, expect, it, vi } from 'vitest'

// The default dependencies load the browser hook, which imports Electron; these tests pass their own.
vi.mock('./browserHook', () => ({ createBrowserTestHook: vi.fn() }))
vi.mock('../services/browser/browserAppSetup', () => ({ getBrowserRuntime: vi.fn() }))
vi.mock('./menuLayerHook', () => ({ createMenuLayerTestHook: vi.fn(() => ({})) }))
import { realClock, type Clock } from '../../shared/clock'
import { installClockTestHook, type ClockTestHook } from './clockHook'
import type { BrowserTestHook } from './browserHook'
import type { TrashTestHook } from './trashHook'
import type { BrowserDeviceTestHook } from './browserDeviceHook'
import {
  TEST_HOOKS_GLOBAL_KEY,
  TEST_HOOK_SENTINEL,
  createTestHooks,
  installTestHooks,
  type TestHookDependencies
} from './index'

const clockHook: ClockTestHook = {
  now: () => 0,
  advancedMs: () => 0,
  advance: async () => {},
  hold: () => {},
  release: () => {}
}

const browserHook = {} as BrowserTestHook
// The default puts a stub behind the real trash, which only an e2e build allows
const trashHook = {} as TrashTestHook
// The default device hook refuses to be built outside an e2e build
const deviceHook = {} as BrowserDeviceTestHook

function deps(): TestHookDependencies {
  return {
    installClock: vi.fn(() => clockHook),
    createBrowser: vi.fn(() => browserHook),
    createTrash: vi.fn(() => trashHook),
    createDevice: vi.fn(() => deviceHook)
  }
}

describe('test hooks', () => {
  it('carries the sentinel the bundle check searches for', () => {
    expect(createTestHooks(deps()).sentinel).toBe(TEST_HOOK_SENTINEL)
  })

  it('builds every hook into a frozen object', async () => {
    const dependencies = deps()
    const hooks = createTestHooks(dependencies)
    expect(Object.keys(hooks.clock)).toEqual(Object.keys(clockHook))
    await expect(hooks.clock.now()).resolves.toBe(0)
    expect(dependencies.installClock).toHaveBeenCalledTimes(1)
    expect(dependencies.createBrowser).toHaveBeenCalledTimes(1)
    expect(Object.isFrozen(hooks)).toBe(true)
    expect(Object.isFrozen(hooks.clock)).toBe(true)
  })

  it('defers every method of every hook group to a later macrotask (#547)', async () => {
    const calls: string[] = []
    const probe = <T,>(group: string): T => ({ ping: () => calls.push(group) }) as unknown as T
    const hooks = createTestHooks({
      installClock: () => probe('clock'),
      createBrowser: () => probe('browser'),
      createBrowserInput: () => probe('browserInput'),
      createSite: () => probe('site'),
      createPage: () => probe('page'),
      createPopup: () => probe('popup'),
      createPick: () => probe('pick'),
      createDevice: () => probe('device'),
      createFreshness: () => probe('freshness'),
      createTrash: () => probe('trash'),
      createMenuLayer: () => probe('menuLayer')
    })
    const groups = Object.keys(hooks).filter(key => key !== 'sentinel')
    expect(groups).toHaveLength(11)

    const pings = groups.map(group =>
      (hooks as unknown as Record<string, { ping(): Promise<unknown> }>)[group]!.ping()
    )
    await Promise.resolve()
    expect(calls).toEqual([])
    await Promise.all(pings)
    expect(calls.sort()).toEqual([...groups].sort())
  })

  it('leaves the armed base timer alone in the caller’s turn, so an interrupt cannot clear a firing timer (#542, #547)', async () => {
    const clearTimeout = vi.fn(realClock.clearTimeout)
    const base: Clock = { ...realClock, clearTimeout }
    let installed: Clock | undefined
    const hooks = createTestHooks({
      ...deps(),
      installClock: () =>
        installClockTestHook(base, clock => {
          installed = clock
        })
    })
    const fired = vi.fn()
    installed?.setTimeout(fired, 60_000)
    clearTimeout.mockClear()

    const advancing = hooks.clock.advance(60_000)
    await Promise.resolve()
    expect(clearTimeout).not.toHaveBeenCalled()
    expect(fired).not.toHaveBeenCalled()
    await advancing
    expect(clearTimeout).toHaveBeenCalled()
    expect(fired).toHaveBeenCalledTimes(1)
  })

  it('installs the hooks on the target global once and refuses a second install', () => {
    const target: Record<string, unknown> = {}
    const hooks = installTestHooks(target, deps())
    expect(target[TEST_HOOKS_GLOBAL_KEY]).toBe(hooks)

    const second = deps()
    expect(() => installTestHooks(target, second)).toThrow(/already installed/)
    expect(second.installClock).not.toHaveBeenCalled()
    expect(target[TEST_HOOKS_GLOBAL_KEY]).toBe(hooks)
  })
})
