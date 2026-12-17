// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { hideLayerWithPage } from './layerPageWatch'

describe('hideLayerWithPage (#530 QG-6 layer lifecycle)', () => {
  it('hides every layer surface when the main frame starts a new document, or the renderer is gone', () => {
    const contents = new EventEmitter()
    const host = { hideAll: vi.fn() }
    hideLayerWithPage(contents as never, host)

    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(host.hideAll).toHaveBeenCalledTimes(1)
    contents.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(host.hideAll).toHaveBeenCalledTimes(2)
  })

  it('leaves the layer alone for a sub-frame or an in-page navigation', () => {
    const contents = new EventEmitter()
    const host = { hideAll: vi.fn() }
    hideLayerWithPage(contents as never, host)

    contents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
    expect(host.hideAll).not.toHaveBeenCalled()
  })

  it('stops listening when the window closes', () => {
    const contents = new EventEmitter()
    const host = { hideAll: vi.fn() }
    hideLayerWithPage(contents as never, host)()

    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    contents.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(host.hideAll).not.toHaveBeenCalled()
    expect(contents.listenerCount('did-start-navigation') + contents.listenerCount('render-process-gone')).toBe(0)
  })
})
