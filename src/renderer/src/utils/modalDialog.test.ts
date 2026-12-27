// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it } from 'vitest'
import { isModalDialogOpen } from './modalDialog'

describe('isModalDialogOpen', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it.each([
    ['no dialog', '<main></main>', false],
    ['a dialog that leaves the window usable', '<div role="dialog" aria-modal="false"></div>', false],
    ['a modal dialog', '<div role="dialog" aria-modal="true"></div>', true]
  ])('%s', (_name, html, expected) => {
    document.body.innerHTML = html
    expect(isModalDialogOpen()).toBe(expected)
  })
})
