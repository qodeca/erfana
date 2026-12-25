// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Reload brings back a page that hangs (`previewHangRecovery.ts`). */
import { describe, expect, it, vi } from 'vitest'

import { createPreviewHangRecovery } from './previewHangRecovery'

function setup() {
  const contents = { forcefullyCrashRenderer: vi.fn() }
  return { contents, recovery: createPreviewHangRecovery(contents), start: vi.fn() }
}

describe('createPreviewHangRecovery', () => {
  it('reloads a page that answers at once, and ends nothing', () => {
    const { contents, recovery, start } = setup()
    recovery.reload(start)
    expect(start).toHaveBeenCalledTimes(1)
    expect(contents.forcefullyCrashRenderer).not.toHaveBeenCalled()
  })

  it('ends the process of a hung page first, and reloads once it is gone', () => {
    const { contents, recovery, start } = setup()
    recovery.unresponsive()
    recovery.reload(start)
    expect(contents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    expect(start).not.toHaveBeenCalled()

    expect(recovery.processGone()).toBe(true)
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('a second press while the process ends does not end it twice, and loads the page once', () => {
    const { contents, recovery, start } = setup()
    const second = vi.fn()
    recovery.unresponsive()
    recovery.reload(start)
    recovery.reload(second)
    recovery.processGone()
    expect(contents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    expect(start).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('a process that ends by itself is a crash to report, and the next reload is a plain one', () => {
    const { contents, recovery, start } = setup()
    recovery.unresponsive()
    expect(recovery.processGone()).toBe(false)
    recovery.reload(start)
    expect(start).toHaveBeenCalledTimes(1)
    expect(contents.forcefullyCrashRenderer).not.toHaveBeenCalled()
  })

  it('a page that answers again is told once, and is reloaded like any other', () => {
    const { contents, recovery, start } = setup()
    expect(recovery.responsive()).toBe(false)
    recovery.unresponsive()
    expect(recovery.responsive()).toBe(true)
    expect(recovery.responsive()).toBe(false)
    recovery.reload(start)
    expect(start).toHaveBeenCalledTimes(1)
    expect(contents.forcefullyCrashRenderer).not.toHaveBeenCalled()
  })

  it('an answer that comes while the process is being ended changes nothing', () => {
    const { recovery, start } = setup()
    recovery.unresponsive()
    recovery.reload(start)
    expect(recovery.responsive()).toBe(false)
    expect(recovery.processGone()).toBe(true)
    expect(start).toHaveBeenCalledTimes(1)
  })
})
