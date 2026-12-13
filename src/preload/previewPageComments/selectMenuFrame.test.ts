// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Which frame takes the second Cmd/Ctrl+E (#507 D16, QG-4b M24). */
import { describe, expect, it } from 'vitest'
import { SelectMenuFrame } from './selectMenuFrame'

const el = (localName: string): Element => ({ localName }) as Element

describe('SelectMenuFrame', () => {
  it('nothing with the mode off, wherever the pointer is', () => {
    expect(new SelectMenuFrame(true).takes(false, true)).toBe(false)
    expect(new SelectMenuFrame(false).takes(false, true)).toBe(false)
  })

  it('the frame with the pointer takes it; a child frame without it does not', () => {
    expect(new SelectMenuFrame(false).takes(true, true)).toBe(true)
    expect(new SelectMenuFrame(false).takes(true, false)).toBe(false)
  })

  it('the top frame takes it with the pointer nowhere, but not after the pointer left into an iframe or frame', () => {
    const top = new SelectMenuFrame(true)
    expect(top.takes(true, false)).toBe(true)
    top.left(el('iframe'))
    expect(top.takes(true, false)).toBe(false)
    top.moved()
    top.left(el('frame'))
    expect(top.takes(true, false)).toBe(false)
    top.moved()
    top.left(el('div'))
    expect(top.takes(true, false)).toBe(true)
    top.left(null)
    expect(top.takes(true, false)).toBe(true)
  })
})
