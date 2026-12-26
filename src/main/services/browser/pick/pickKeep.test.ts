// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { keepSelected } from './pickKeep'
import type { SelectedTarget } from './pickSelected'

const TARGET = { node: { backendNodeId: 7 }, viewPoint: { x: 3, y: 4 } } as unknown as SelectedTarget

describe('keepSelected', () => {
  it.each([['clears selected words first', 'some words', ['clear', 'select']], ['leaves the page alone with no words selected', null, ['select']]])('%s', async (_name, text, expected) => {
    const calls: string[] = []
    const select = vi.fn(async () => void calls.push('select'))
    const target = await keepSelected({ text, clear: () => void calls.push('clear') }, { select }, TARGET)
    expect(calls).toEqual(expected)
    expect(select).toHaveBeenCalledWith(TARGET.node, TARGET.viewPoint)
    expect(target).toBe(TARGET)
  })
})
