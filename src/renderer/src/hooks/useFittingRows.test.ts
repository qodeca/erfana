// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { rowsThatFit } from './useFittingRows'

// The hook itself is held by WelcomePanel.fit.test.tsx, on the real panel.
describe('rowsThatFit', () => {
  it.each([
    [109, 1],
    [110, 2],
    [209, 3], // 3 × 50 + 2 × 10 = 170, a 4th needs 230
    [229, 3],
    [230, 4]
  ])('counts whole rows of 50 with gaps of 10 in %i px', (space, rows) => {
    expect(rowsThatFit(space, 50, 10)).toBe(rows)
  })

  it('never answers fewer than one', () => {
    expect(rowsThatFit(-80, 50, 10)).toBe(1)
  })
})
