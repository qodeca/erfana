// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** {@link listFileNames}: catches a question that grows with the number of open tabs. */
import { expect, it } from 'vitest'
import { listFileNames } from './fileNameList'

const names = (count: number): string[] => Array.from({ length: count }, (_, index) => `${index + 1}.md`)

it.each([
  [0, ''],
  [1, '1.md'],
  [4, '1.md, 2.md, 3.md, 4.md'],
  [5, '1.md, 2.md, 3.md and 2 more'],
  [30, '1.md, 2.md, 3.md and 27 more']
])('%i names', (count, text) => {
  expect(listFileNames(names(count))).toBe(text)
})
