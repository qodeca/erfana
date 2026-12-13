// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import * as logic from './pickPanel.logic'
import { anchorOnStill } from './pickPanel.logic'

const AREA = { width: 800, height: 600 }

describe('anchorOnStill (a key confirm opens the Select menu at the outline, plan D12)', () => {
  it('scales by the zoom and centres a page narrower than the area', () => {
    expect(anchorOnStill({ x: 10, y: 20, width: 100, height: 50 }, 100, 800, AREA)).toEqual({ x: 10, y: 20, width: 100, height: 50 })
    expect(anchorOnStill({ x: 10, y: 20, width: 100, height: 50 }, 200, 400, AREA)).toEqual({ x: 220, y: 40, width: 200, height: 100 })
  })

  it('shrinks a page wider than the area to fit, and survives a zero width', () => {
    expect(anchorOnStill({ x: 100, y: 100, width: 100, height: 100 }, 100, 1600, AREA)).toEqual({ x: 50, y: 50, width: 50, height: 50 })
    expect(anchorOnStill({ x: 1, y: 1, width: 1, height: 1 }, 100, 0, AREA)).toEqual({ x: 401, y: 1, width: 1, height: 1 })
  })

  it('keeps no panel placement or ancestor path: the panel is gone (#509)', () => {
    expect(Object.keys(logic).sort()).toEqual(['anchorOnStill'])
  })
})
