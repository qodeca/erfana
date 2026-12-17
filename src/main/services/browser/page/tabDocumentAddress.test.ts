// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { trackDocumentAddress } from './tabDocumentAddress'

function contents(): EventEmitter & { on: EventEmitter['on'] } {
  return new EventEmitter()
}

describe('trackDocumentAddress (#530 QG-7 S4)', () => {
  it('is null until the first cross-document navigation commits', () => {
    expect(trackDocumentAddress(contents() as never).current()).toBeNull()
  })

  it('follows did-navigate and ignores in-page navigations (pushState, fragments)', () => {
    const page = contents()
    const address = trackDocumentAddress(page as never)
    page.emit('did-navigate', {}, 'http://127.0.0.1:5000/site/page.html')
    page.emit('did-navigate-in-page', {}, 'http://127.0.0.1:5000/site/other.html', true)
    expect(address.current()).toBe('http://127.0.0.1:5000/site/page.html')
    page.emit('did-navigate', {}, 'http://127.0.0.1:5000/site/other.html')
    expect(address.current()).toBe('http://127.0.0.1:5000/site/other.html')
  })
})
