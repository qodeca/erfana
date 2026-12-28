// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The word count leaves out the comments Erfana keeps in the file, and nothing else. */
import { expect, it } from 'vitest'
import { calculateStats } from './fileTabPanel.logic'

const BLOCK = `<!-- erfana:comment v1 id=c-1\nstatus: open\n${'note '.repeat(300)}\n-->`

it('one comment does not change the words or the reading time', () => {
  const page = 'One two\n\nthree four\n'
  const commented = `One two\n\n${BLOCK}\nthree four\n`
  const { words, readingTimeMinutes } = calculateStats(commented)
  expect({ words, readingTimeMinutes }).toEqual({ words: 4, readingTimeMinutes: 1 })
  expect(calculateStats(page).words).toBe(4)
  // The file's own size stays
  expect(calculateStats(commented).characters).toBe(commented.length)
})

it('a block between two words does not join them; an own comment and a block with no end count', () => {
  expect(calculateStats(`one${BLOCK}two`).words).toBe(2)
  expect(calculateStats('a <!-- my note --> b').words).toBe(6)
  expect(calculateStats('a <!-- erfana:comment v1 b').words).toBe(5)
})
