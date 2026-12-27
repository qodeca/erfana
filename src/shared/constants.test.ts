// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { expect, it } from 'vitest'
import { MAX_RECENT_PROJECTS } from './constants'

it('Erfana remembers 50 recent projects, as the user guide says', () => {
  expect(MAX_RECENT_PROJECTS).toBe(50)
})
