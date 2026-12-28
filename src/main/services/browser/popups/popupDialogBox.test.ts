// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A popup page's message box (025-FR-011, 025-FR-058): the tab's words on the
 * popup's own window, one answer each, closed when the page or the popup goes.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { createManualClock } from '../../../../shared/clock'
import type { DialogContents } from '../dialogs/pageDialogQueue'
import { FakeDialogContents } from '../dialogs/__test-helpers__/fakeDialogContents'
import { attachPopupDialogBox, type PopupBoxOptions } from './popupDialogBox'

function setup() {
  const contents = new FakeDialogContents()
  const boxes: Array<{ options: PopupBoxOptions; press: (button: number, checked?: boolean) => Promise<void>; fail: () => Promise<void> }> = []
  const link = attachPopupDialogBox({
    contents: contents as unknown as DialogContents,
    clock: createManualClock(10_000),
    resolveDomain: (host) => host,
    show: (options) =>
      new Promise((resolve, reject) => {
        boxes.push({
          options,
          press: async (button, checked = false) => {
            resolve({ button, checked })
            await Promise.resolve()
          },
          fail: async () => {
            reject(new Error('window closed'))
            await Promise.resolve()
            await Promise.resolve()
          }
        })
      })
  })
  return { contents, boxes, link }
}

describe('attachPopupDialogBox', () => {
  it('says who asks and what, with the row’s words; the button that grants is never first', () => {
    const { contents, boxes } = setup()
    contents.ask('confirm', 'Delete it?')
    expect(contents.native).not.toHaveBeenCalled()
    expect(boxes[0]?.options).toMatchObject({ title: 'app.test says', text: 'Delete it?', buttons: ['Decline', 'Confirm'] })
    expect(boxes[0]?.options).not.toHaveProperty('checkbox')
  })

  it('names no site for a page without one, and an alert has one button', () => {
    const { contents, boxes } = setup()
    contents.ask('alert', 'Hi', { url: 'about:blank' })
    expect(boxes[0]?.options).toMatchObject({ title: 'The page says', buttons: ['Close'] })
  })

  it.each([
    [0, false],
    [1, true]
  ])('button %i of a confirm answers %s', async (button, accepted) => {
    const { contents, boxes } = setup()
    const callback = contents.ask('confirm', 'Delete it?')
    await boxes[0]?.press(button)
    expect(callback).toHaveBeenCalledExactlyOnceWith(accepted, '')
  })

  it('OD-8 offers the stop from the third box; ticked, no box follows', async () => {
    const { contents, boxes } = setup()
    for (let i = 0; i < 3; i++) {
      contents.ask('alert', 'Again')
      await boxes[i]?.press(0, i === 2)
    }
    expect(boxes.map((box) => box.options.checkbox)).toEqual([undefined, undefined, "Don't let this page show more dialogs"])
    expect(contents.ask('alert', 'Again')).toHaveBeenCalledExactlyOnceWith(false, '')
    expect(boxes).toHaveLength(3)
  })

  it.each([
    ['the page goes', (t: ReturnType<typeof setup>) => t.contents.emit('-cancel-dialogs')],
    ['the popup closes', (t: ReturnType<typeof setup>) => t.link.detach()]
  ])('closes the box and answers the page once when %s', async (_name, go) => {
    const t = setup()
    const callback = t.contents.ask('confirm', 'Stay?')
    go(t)
    expect(t.boxes[0]?.options.signal.aborted).toBe(true)
    // Electron then resolves the closed box as if its first button was pressed.
    await t.boxes[0]?.press(1)
    expect(callback).toHaveBeenCalledExactlyOnceWith(false, '')
  })

  it('a box that cannot open answers the page, and the next one still shows', async () => {
    const { contents, boxes } = setup()
    const first = contents.ask('confirm', 'one')
    contents.ask('confirm', 'two')
    await boxes[0]?.fail()
    expect(first).toHaveBeenCalledExactlyOnceWith(false, '')
    expect(boxes[1]?.options.text).toBe('two')
  })
})
