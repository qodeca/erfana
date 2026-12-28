// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Each confirm in Select mode leaves one log line that says what became of it (issue #720). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockLogger = vi.hoisted(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { BrowserTabInput } from './BrowserTabInput'
import { FakeInputContents, keyDown } from './__test-helpers__/fakeInputContents'

let now = 10_000
let contents: FakeInputContents
let input: BrowserTabInput

beforeEach(() => {
  vi.clearAllMocks()
  now = 10_000
  contents = new FakeInputContents()
  input = new BrowserTabInput({
    tabId: 'browser-tab-7',
    contents,
    platform: 'darwin',
    clock: { now: () => now },
    events: { forwardedKey: vi.fn(), pageFocus: vi.fn(), pick: vi.fn() },
    macAppKeys: { quit: vi.fn(), hide: vi.fn(), hideOthers: vi.fn(), minimize: vi.fn() }
  })
  contents.emit('did-navigate', {}, 'https://a.test/')
  contents.focused = true
  contents.emit('focus')
  contents.press(keyDown('e', ['meta']))
  input.dispatch({ type: 'hover', element: true })
})

describe('confirm log', () => {
  it('names the step a taken key started', () => {
    contents.press(keyDown('Enter'))
    expect(mockLogger.info).toHaveBeenCalledWith('Browser pick: confirm taken', { tabId: 'browser-tab-7', by: 'enter', step: 'startCapture' })
  })

  it('the second Cmd+E dropped because a row moved the page says so; past the guard it is taken', () => {
    contents.mouse('mouseMove', 'left', { x: 5, y: 5 })
    input.recordRowShift()
    contents.press(keyDown('e', ['meta']))
    expect(mockLogger.info).toHaveBeenCalledWith('Browser pick: confirm dropped', { tabId: 'browser-tab-7', by: 'enter', reason: 'the page moved' })
    expect(input.state().capturing).toBe(false)
    now += 501
    contents.press(keyDown('e', ['meta']))
    expect(input.state().capturing).toBe(true)
  })

  it('a key while a capture is being taken is a drop too', () => {
    contents.press(keyDown('Enter'))
    contents.press(keyDown('Enter'))
    expect(mockLogger.info).toHaveBeenLastCalledWith('Browser pick: confirm dropped', { tabId: 'browser-tab-7', by: 'enter', reason: 'a capture is being taken' })
  })

  it('the page stopped answering and ended Select mode: the key is the page\'s, with no confirm line', () => {
    input.dispatch({ type: 'endSilently' })
    expect(contents.key(keyDown('Enter')).prevented).toBe(false)
    expect(mockLogger.info).not.toHaveBeenCalled()
  })
})
