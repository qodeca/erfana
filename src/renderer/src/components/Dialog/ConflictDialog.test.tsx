// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Regression: Replace moves the old file to the Trash (DT-017), so the question must say so before the user answers. */
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { trashCopy } from '../ProjectTree/context-menu/treeDelete'
import { TEST_IDS } from '../../constants/testids'
import { ConflictDialog } from './ConflictDialog'

it('names the file and says where the old item goes on Replace', () => {
  const root = document.createElement('div')
  root.id = 'portal-root'
  document.body.append(root)
  render(<ConflictDialog config={{ id: 'c', fileName: 'notes.md', targetPath: '/p/notes.md' }} onSelect={vi.fn()} onCancel={vi.fn()} zIndex={1} />)
  const dialog = screen.getByTestId(TEST_IDS.CONFLICT_DIALOG)
  expect(dialog.textContent).toContain('"notes.md" already exists in this location.')
  expect(dialog.textContent).toContain(`the old item goes to ${trashCopy().place}.`)
})
