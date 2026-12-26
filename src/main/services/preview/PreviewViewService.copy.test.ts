// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `preview:copySelection` (#463), `preview:selectAll` and View > Reload through the whole service: the HTML preview
 * menu's Copy selection runs the page's own Copy command, on the right page,
 * and never on a page that is gone or belongs to another window.
 *
 * Over the shared navigation harness, so the view under test is a real
 * `PreviewLiveView` with a real registry behind it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { makeHarness, removeProjects } from './__test-helpers__/previewViewServiceNavHarness'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  removeProjects()
})

describe('PreviewViewService.copySelection', () => {
  it("runs Copy in the live page of the asking window's panel", async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')

    expect(h.service.copySelection('panel-A', h.window.id)).toBe(true)
    expect(page.contents.copy).toHaveBeenCalledTimes(1)
  })

  it('copies while the view is hidden: the menu that asks hides the page behind its still frame', async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')

    await h.service.setVisibility('panel-A', false, 'menu')

    expect(h.service.copySelection('panel-A', h.window.id)).toBe(true)
    expect(page.contents.copy).toHaveBeenCalledTimes(1)
  })

  it('copies on the panel named, not on another live one', async () => {
    const h = makeHarness()
    const first = await h.openCommitted('a.html')
    const second = await h.openCommitted('b.html', 'panel-B')

    expect(h.service.copySelection('panel-B', h.window.id)).toBe(true)
    expect(second.contents.copy).toHaveBeenCalledTimes(1)
    expect(first.contents.copy).not.toHaveBeenCalled()
  })

  it('refuses a panel whose view belongs to another window', async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')

    // Panel ids are path-derived, so a second window previewing the same file
    // mints the SAME id; a copy must never act on the other window's page.
    expect(h.service.copySelection('panel-A', h.window.id + 1)).toBe(false)
    expect(page.contents.copy).not.toHaveBeenCalled()
  })

  it('refuses a panel with no live view at all', async () => {
    const h = makeHarness()
    await h.openCommitted('a.html')

    expect(h.service.copySelection('panel-unknown', h.window.id)).toBe(false)
  })

  it('refuses a closed panel', async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')

    await h.service.close('panel-A')

    expect(h.service.copySelection('panel-A', h.window.id)).toBe(false)
    expect(page.contents.copy).not.toHaveBeenCalled()
  })

  it('refuses a panel suspended by the live-view budget', async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')

    await h.suspendByBudget('panel-A')

    expect(h.service.copySelection('panel-A', h.window.id)).toBe(false)
    expect(page.contents.copy).not.toHaveBeenCalled()
  })
})

describe('PreviewViewService.selectAll', () => {
  it("runs Select all in the live page of the asking window's panel only", async () => {
    const h = makeHarness()
    const first = await h.openCommitted('a.html')
    const second = await h.openCommitted('b.html', 'panel-B')

    expect(h.service.selectAll('panel-B', h.window.id)).toBe(true)
    expect(second.contents.selectAll).toHaveBeenCalledTimes(1)
    expect(first.contents.selectAll).not.toHaveBeenCalled()
    expect(h.service.selectAll('panel-A', h.window.id + 1)).toBe(false)
    expect(first.contents.selectAll).not.toHaveBeenCalled()
  })

  it('refuses a closed panel', async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')
    await h.service.close('panel-A')
    expect(h.service.selectAll('panel-A', h.window.id)).toBe(false)
    expect(page.contents.selectAll).not.toHaveBeenCalled()
  })
})

describe('PreviewViewService.reloadShown', () => {
  it('takes the reload while the page is on screen, and not once its tab is behind another', async () => {
    const h = makeHarness()
    await h.openCommitted('a.html')
    await h.service.setVisibility('panel-A', true, 'active-tab')
    expect(h.service.reloadShown(h.window.id, false)).toBe(true)

    await h.service.setVisibility('panel-A', false, 'active-tab')
    expect(h.service.reloadShown(h.window.id, false)).toBe(false)
  })

  it("reloads the active tab's page while it is hidden, and is taken once that page is closed too", async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')
    await h.service.setVisibility('panel-A', false, 'failed')
    const loads = page.contents.reload.mock.calls.length + page.contents.loadURL.mock.calls.length
    expect(h.service.reloadShown(h.window.id, false, 'panel-A')).toBe(true)
    await vi.waitFor(() => expect(page.contents.reload.mock.calls.length + page.contents.loadURL.mock.calls.length).toBe(loads + 1))

    await h.service.close('panel-A')
    expect(h.service.reloadShown(h.window.id, false, 'panel-A')).toBe(true)
  })

  it('takes the reload for a hidden page that has the focus', async () => {
    const h = makeHarness()
    const page = await h.openCommitted('a.html')
    await h.service.setVisibility('panel-A', false, 'dialog')
    page.contents.isFocused.mockReturnValue(true)
    expect(h.service.reloadShown(h.window.id, false)).toBe(true)
  })

  it('takes nothing for another window, or once the panel is closed', async () => {
    const h = makeHarness()
    await h.openCommitted('a.html')
    await h.service.setVisibility('panel-A', true, 'active-tab')
    expect(h.service.reloadShown(h.window.id + 1, false)).toBe(false)
    await h.service.close('panel-A')
    expect(h.service.reloadShown(h.window.id, false)).toBe(false)
  })
})
