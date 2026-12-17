// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { WindowViewStack, windowViewStack } from './WindowViewStack'

/** A window whose child list behaves like Electron's: a re-add moves the child to the top. */
function fakeHost(destroyed = false) {
  const children: object[] = []
  const host = {
    destroyed,
    isDestroyed: () => host.destroyed,
    contentView: {
      addChildView: vi.fn((view: object) => {
        const at = children.indexOf(view)
        if (at >= 0) children.splice(at, 1)
        children.push(view)
      }),
      removeChildView: vi.fn((view: object) => {
        const at = children.indexOf(view)
        if (at >= 0) children.splice(at, 1)
      })
    }
  }
  return { host, children }
}

describe('WindowViewStack', () => {
  it('adds a page with no layer registered exactly as a direct add did', () => {
    const { host, children } = fakeHost()
    const page = { name: 'page' }
    new WindowViewStack(host).add(page, 'page')
    expect(host.contentView.addChildView).toHaveBeenCalledTimes(1)
    expect(children).toEqual([page])
  })

  it('re-adds every layer last after a page add, in registration order', () => {
    const { host, children } = fakeHost()
    const stack = new WindowViewStack(host)
    const menu = { name: 'menu' }
    const toast = { name: 'toast' }
    stack.add(menu, 'layer')
    stack.add(toast, 'layer')
    const page = { name: 'page' }
    stack.add(page, 'page')
    expect(children).toEqual([page, menu, toast])
    // A re-raise of the page (a preview shown again) keeps the layers on top.
    stack.add(page, 'page')
    expect(children).toEqual([page, menu, toast])
    const second = { name: 'second' }
    stack.add(second, 'page')
    expect(children).toEqual([page, second, menu, toast])
  })

  it('registers a layer once', () => {
    const { host } = fakeHost()
    const stack = new WindowViewStack(host)
    const layer = {}
    stack.add(layer, 'layer')
    stack.add(layer, 'layer')
    expect(stack.layerViews()).toEqual([layer])
  })

  it('removes a page and unregisters a removed layer', () => {
    const { host, children } = fakeHost()
    const stack = new WindowViewStack(host)
    const layer = {}
    const page = {}
    stack.add(layer, 'layer')
    stack.add(page, 'page')
    stack.remove(page)
    expect(children).toEqual([layer])
    stack.remove(layer)
    expect(stack.layerViews()).toEqual([])
    stack.add(page, 'page')
    expect(children).toEqual([page])
  })

  it('does nothing on a destroyed window', () => {
    const { host } = fakeHost(true)
    const stack = new WindowViewStack(host)
    stack.add({}, 'page')
    stack.remove({})
    stack.raiseLayers()
    expect(host.contentView.addChildView).not.toHaveBeenCalled()
    expect(host.contentView.removeChildView).not.toHaveBeenCalled()
  })

  it('#530 owns the window\'s own page and the contents of every view on it – a page inside a stacked clip view too – until it is removed', () => {
    const { host } = fakeHost()
    const own = { name: 'window page' }
    const page = { webContents: { name: 'preview' } }
    const layer = { webContents: { name: 'layer' } }
    const tabPage = { name: 'tab page' }
    const clip = { children: [{ webContents: tabPage }] }
    const stack = new WindowViewStack({ ...host, webContents: own })
    stack.add(page, 'page')
    stack.add(layer, 'layer')
    stack.add(clip, 'page')
    for (const contents of [own, page.webContents, layer.webContents, tabPage]) expect(stack.ownsContents(contents)).toBe(true)
    // Another window's contents – or a view taken off this one – is not this window's.
    expect(stack.ownsContents({ name: 'other window' })).toBe(false)
    stack.remove(page)
    expect(stack.ownsContents(page.webContents)).toBe(false)
  })

  it('gives one stack per window', () => {
    const a = fakeHost().host
    const b = fakeHost().host
    expect(windowViewStack(a)).toBe(windowViewStack(a))
    expect(windowViewStack(a)).not.toBe(windowViewStack(b))
  })

  it('lets a remove throw through, so callers that log a failed remove still see it', () => {
    const { host } = fakeHost()
    host.contentView.removeChildView.mockImplementation(() => {
      throw new Error('Object has been destroyed')
    })
    expect(() => new WindowViewStack(host).remove({})).toThrow('Object has been destroyed')
  })
})
