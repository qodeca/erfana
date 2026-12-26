// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Who hears Cmd+R / Ctrl+R for a preview tab (`usePreviewReloadKey.ts`). */
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isMacOS } from '../../../../utils/platform'
import { usePreviewReloadKey } from './usePreviewReloadKey'

vi.mock('../../../../utils/platform', () => ({ isMacOS: vi.fn(), isWindows: vi.fn() }))

/** Press a key on the body; `true` when somebody took it, so the menu never sees it. */
function press(init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true, ...init })
  document.body.dispatchEvent(event)
  return event.defaultPrevented
}

describe('usePreviewReloadKey', () => {
  beforeEach(() => void vi.mocked(isMacOS).mockReturnValue(true))

  it('reloads the active tab and keeps the key from the menu', () => {
    const reload = vi.fn()
    renderHook(() => usePreviewReloadKey({ isActive: true }, reload))
    expect(press({ metaKey: true })).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Cmd+R', { key: 'r', metaKey: true }, false],
    ['Cmd+Shift+R', { key: 'R', metaKey: true, shiftKey: true }, true]
  ])('%s says whether to go past the cache, as Reload and Force Reload do', (_name, init, ignoreCache) => {
    const reload = vi.fn()
    renderHook(() => usePreviewReloadKey({ isActive: true }, reload))
    expect(press(init)).toBe(true)
    expect(reload).toHaveBeenCalledExactlyOnceWith(ignoreCache)
  })

  it('reads the platform: Ctrl+R off macOS', () => {
    vi.mocked(isMacOS).mockReturnValue(false)
    const reload = vi.fn()
    renderHook(() => usePreviewReloadKey({ isActive: true }, reload))
    expect(press({ metaKey: true })).toBe(false)
    expect(press({ ctrlKey: true })).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('one press reloads one page: a tab behind the active one stays out, and is asked at key time', () => {
    const [front, behind] = [{ isActive: true }, { isActive: false }]
    const [reloadFront, reloadBehind] = [vi.fn(), vi.fn()]
    renderHook(() => usePreviewReloadKey(front, reloadFront))
    renderHook(() => usePreviewReloadKey(behind, reloadBehind))
    press({ metaKey: true })
    expect(reloadFront).toHaveBeenCalledTimes(1)
    expect(reloadBehind).not.toHaveBeenCalled()

    front.isActive = false
    behind.isActive = true
    press({ metaKey: true })
    expect(reloadFront).toHaveBeenCalledTimes(1)
    expect(reloadBehind).toHaveBeenCalledTimes(1)
  })

  it('leaves a key that somebody handled, as the terminal does with Ctrl+R', () => {
    const reload = vi.fn()
    renderHook(() => usePreviewReloadKey({ isActive: true }, reload))
    const take = (event: Event): void => event.preventDefault()
    document.body.addEventListener('keydown', take)
    press({ metaKey: true })
    document.body.removeEventListener('keydown', take)
    expect(reload).not.toHaveBeenCalled()
  })

  it('calls the latest reload, and hears nothing once the tab is closed', () => {
    const [first, latest] = [vi.fn(), vi.fn()]
    const api = { isActive: true }
    const { rerender, unmount } = renderHook(({ reload }) => usePreviewReloadKey(api, reload), { initialProps: { reload: first } })
    rerender({ reload: latest })
    press({ metaKey: true })
    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledTimes(1)

    unmount()
    expect(press({ metaKey: true })).toBe(false)
    expect(latest).toHaveBeenCalledTimes(1)
  })
})
