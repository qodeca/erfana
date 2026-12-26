// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A page that hangs, through the whole service: the Reload on its message
 * brings it back. A plain reload never does – the stuck page does not answer it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PREVIEW } from '../../../shared/constants'
import { makeHarness, removeProjects } from './__test-helpers__/previewViewServiceNavHarness'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  removeProjects()
})

/** One open page that hangs; its load-state calls so far are cleared. */
async function hungPage() {
  const h = makeHarness()
  const page = await h.openCommitted('a.html')
  page.emit('unresponsive')
  await vi.advanceTimersByTimeAsync(PREVIEW.FAILURE_COALESCE_MS)
  return { h, page }
}

describe('PreviewViewService – a hung page', () => {
  it('Reload ends the stuck process, then loads the page once', async () => {
    const { h, page } = await hungPage()

    h.service.reload('panel-A')
    expect(page.contents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    expect(page.contents.reload).not.toHaveBeenCalled()

    page.emit('render-process-gone', {}, { reason: 'killed' })
    expect(page.contents.reload).toHaveBeenCalledTimes(1)
  })

  it('the process Erfana ended itself is not one more failure in the badge', async () => {
    const { h, page } = await hungPage()
    expect(h.lastSnapshot()).toHaveLength(1)

    h.service.reload('panel-A')
    page.emit('render-process-gone', {}, { reason: 'killed' })
    await vi.advanceTimersByTimeAsync(PREVIEW.FAILURE_COALESCE_MS)
    expect(h.lastSnapshot()).toHaveLength(1)
  })

  it('a page that only was slow is shown again by itself', async () => {
    const { h, page } = await hungPage()
    expect(h.emit.loadStateChanged).toHaveBeenLastCalledWith('panel-A', 'failed', 0)

    page.emit('responsive')
    expect(h.emit.loadStateChanged).toHaveBeenLastCalledWith('panel-A', 'ready', 0)
  })

  it('Reload revives it also when a move is on its way: a stuck page never lets that move land', async () => {
    const { h, page } = await hungPage()
    await h.move('b.html')

    await h.service.reload('panel-A')
    expect(page.contents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    page.emit('render-process-gone', {}, { reason: 'killed' })
    await vi.advanceTimersByTimeAsync(PREVIEW.RELOAD_MIN_INTERVAL_MS)
    expect(page.contents.reload).toHaveBeenCalledTimes(1)
  })

  it('that Reload covers one that waited for the move since before the hang: the page loads once', async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')
    await h.move('b.html')
    await h.service.reload('panel-A')
    expect(page.contents.reload).not.toHaveBeenCalled()

    page.emit('unresponsive')
    await h.service.reload('panel-A')
    page.emit('render-process-gone', {}, { reason: 'killed' })
    await vi.advanceTimersByTimeAsync(PREVIEW.RELOAD_MIN_INTERVAL_MS)
    expect(page.contents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    expect(page.contents.reload).toHaveBeenCalledTimes(1)
  })

  it('the page of a file deleted during the hang stays failed when it answers again', async () => {
    const { h, page } = await hungPage()
    h.entryWatchers[0].onUnlink()

    page.emit('responsive')
    expect(h.loadStates().at(-1)).toBe('failed')
  })

  it('a page that hung before its load ended is still loading when it answers again', async () => {
    const h = makeHarness()
    await h.service.open(h.request('panel-A', 'a.html'), h.window)
    const page = h.pages[0]
    page.emit('unresponsive')

    page.emit('responsive')
    expect(h.loadStates()).toEqual(['loading', 'failed', 'loading'])
  })

  it('a closed tab does not go on waiting for the process to end', async () => {
    const { h } = await hungPage()
    await h.service.reload('panel-A')
    await h.service.close('panel-A')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a host approved during the hang: the stuck process ends, then the page loads with the new hosts', async () => {
    const { h, page } = await hungPage()

    await h.service.applyApprovedHosts('panel-A', ['cdn.example'])
    expect(page.contents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    expect(page.contents.reloadIgnoringCache).not.toHaveBeenCalled()

    page.emit('render-process-gone', {}, { reason: 'killed' })
    expect(page.contents.reloadIgnoringCache).toHaveBeenCalledTimes(1)
  })

  it('a healthy page is reloaded in place', async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')
    h.service.reload('panel-A')
    expect(page.contents.reload).toHaveBeenCalledTimes(1)
    expect(page.contents.forcefullyCrashRenderer).not.toHaveBeenCalled()
  })

  it('Reload answers whether there was a page: none before an open, none once it is gone', async () => {
    const h = makeHarness()
    expect(await h.service.reload('panel-A')).toBe(false)
    const page = await h.openCommitted('a.html')
    expect(await h.service.reload('panel-A')).toBe(true)
    page.contents.destroy()
    expect(await h.service.reload('panel-A')).toBe(false)
  })
})
