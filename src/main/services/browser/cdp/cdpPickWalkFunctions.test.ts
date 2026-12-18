// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// @vitest-environment jsdom
/**
 * Select mode's Down read run for real, against a jsdom document, as
 * `cdpPickFunctions.test.ts` runs the other pinned functions.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { checkCdpCommand, CdpRefusedError } from './cdpAllowList'
import { CDP_PAGE_FUNCTIONS } from './cdpPinned'
import { PICK_FIRST_CHILD } from './cdpPickWalkFunctions'

type PageFn = (this: unknown, ...args: unknown[]) => unknown

const firstChild = (on: unknown): unknown => (new Function(`return (${PICK_FIRST_CHILD.source})`)() as PageFn).call(on)
const byId = (id: string): HTMLElement => document.getElementById(id)!
const drawn = (el: Element, size: number): void => {
  el.getBoundingClientRect = () => ({ x: 0, y: 0, width: size, height: size, top: 0, left: 0, right: size, bottom: size, toJSON: () => ({}) })
}

describe('pickFirstChild (Down, owner decision 2026-12-17)', () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<div id="row">text<style id="css"></style><p id="hidden"></p><p id="a"><em id="deep">a</em></p><p id="b">b</p></div><div id="empty">only text</div><div id="none"><p id="gone"></p></div>'
    for (const id of ['row', 'css', 'a', 'deep', 'b', 'empty', 'none']) drawn(byId(id), 10)
    for (const id of ['hidden', 'gone']) drawn(byId(id), 0)
  })

  it('answers the first drawn element child, by reference: a style and an element with no box are stepped over', () => {
    expect(firstChild(byId('row'))).toBe(byId('a'))
    expect(firstChild(byId('a'))).toBe(byId('deep'))
  })

  it('answers null when nothing inside is drawn; it never goes deeper than one level', () => {
    expect(firstChild(byId('empty'))).toBeNull()
    expect(firstChild(byId('none'))).toBeNull()
    expect(firstChild(byId('deep'))).toBeNull()
  })

  it('is pinned read-only, by its exact source, on a tab only', () => {
    expect(PICK_FIRST_CHILD.throwOnSideEffect).toBe(true)
    expect(Object.isFrozen(PICK_FIRST_CHILD)).toBe(true)
    expect(CDP_PAGE_FUNCTIONS.filter((fn) => fn.source === PICK_FIRST_CHILD.source)).toEqual([PICK_FIRST_CHILD])
    const call = { functionDeclaration: PICK_FIRST_CHILD.source, objectId: 'obj-1', throwOnSideEffect: true, returnByValue: false, silent: true, objectGroup: 'erfana-pick', userGesture: false, awaitPromise: false }
    expect(checkCdpCommand('tab', 'Runtime.callFunctionOn', call)).toEqual(call)
    expect(() => checkCdpCommand('tab', 'Runtime.callFunctionOn', { ...call, throwOnSideEffect: false })).toThrow(CdpRefusedError)
    expect(() => checkCdpCommand('popup', 'Runtime.callFunctionOn', call)).toThrow(CdpRefusedError)
    expect(() => checkCdpCommand('tab', 'Runtime.callFunctionOn', { ...call, functionDeclaration: `${PICK_FIRST_CHILD.source} ` })).toThrow(CdpRefusedError)
  })
})
