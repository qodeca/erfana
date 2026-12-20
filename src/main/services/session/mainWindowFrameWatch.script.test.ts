// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// @vitest-environment jsdom
/**
 * The removal script itself (#614), run in a real DOM: it takes its own frame element out of the parent page, and a
 * parent script that patched the parent's prototypes cannot stop it, because the script uses the frame's own
 * built-ins. The `<webview>` case needs a real `<webview>` shadow root, which jsdom cannot make: it is measured on
 * Electron 44, stock 46 and the erfana-engine 46 build (see the module comment).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { REMOVE_SUBFRAME_SCRIPT } from './mainWindowFrameWatch'

function frame(): { element: HTMLIFrameElement; run(): unknown } {
  const element = document.createElement('iframe')
  document.body.appendChild(element)
  const child = element.contentWindow as unknown as { eval(code: string): unknown }
  return { element, run: () => child.eval(REMOVE_SUBFRAME_SCRIPT) }
}

const saved = { remove: Element.prototype.remove, getRootNode: Node.prototype.getRootNode }

afterEach(() => {
  Element.prototype.remove = saved.remove
  Node.prototype.getRootNode = saved.getRootNode
  document.body.replaceChildren()
})

describe('REMOVE_SUBFRAME_SCRIPT (#614)', () => {
  it('removes its own frame element from the parent page', () => {
    const { element, run } = frame()
    expect(run()).toBe('removed')
    expect(element.isConnected).toBe(false)
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
  })

  it("still removes the frame when the parent patched remove() and faked a webview's shadow root", () => {
    const { element, run } = frame()
    Element.prototype.remove = function (): void {}
    Node.prototype.getRootNode = function (): Node {
      return { host: { localName: 'webview' } } as unknown as Node
    }
    expect(run()).toBe('removed')
    expect(element.isConnected).toBe(false)
  })

  it('removes only its own frame, not a sibling', () => {
    const first = frame()
    const second = frame()
    expect(second.run()).toBe('removed')
    expect(first.element.isConnected).toBe(true)
    expect(second.element.isConnected).toBe(false)
  })
})
