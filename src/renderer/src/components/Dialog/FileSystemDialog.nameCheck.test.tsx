// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The disk check of a name before the dialog closes: a taken name stays in the dialog, an old answer does nothing. */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../utils/logger', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))

import { FileSystemDialog } from './FileSystemDialog'

const TAKEN = 'A file with this name already exists'

describe('FileSystemDialog – the check on the disk', () => {
  const onSubmit = vi.fn()
  let answer: { yes: () => Promise<void>; no: () => Promise<void>; fail: () => Promise<void> }
  const isNameTaken = vi.fn(
    (_name: string) =>
      new Promise<boolean>((resolve, reject) => {
        answer = {
          yes: () => act(async () => resolve(true)),
          no: () => act(async () => resolve(false)),
          fail: () => act(async () => reject(new Error('EIO')))
        }
      })
  )

  beforeEach(() => {
    vi.clearAllMocks()
    document.body.appendChild(Object.assign(document.createElement('div'), { id: 'portal-root' }))
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  const field = (): HTMLElement => screen.getByRole('textbox')
  const button = (): HTMLElement => screen.getByRole('button', { name: 'Create' })

  /** Opens the dialog, types a name and presses Enter: the check runs now. */
  async function submitName() {
    const view = render(
      <FileSystemDialog id="d" title="New" icon={null} itemType="file" operation="create" parentPath="/" zIndex={1}
        isNameTaken={isNameTaken} onSubmit={onSubmit} onCancel={vi.fn()} />
    )
    await userEvent.type(field(), 'a.md{Enter}')
    expect(isNameTaken).toHaveBeenCalledExactlyOnceWith('a.md')
    return view
  }

  it('keeps the button off while the check runs, and submits a free name once', async () => {
    await submitName()
    expect(button()).toBeDisabled()
    await userEvent.keyboard('{Enter}')
    expect(isNameTaken).toHaveBeenCalledOnce()

    await answer.no()
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('a.md')
  })

  it('says that the name is taken, keeps it, and goes back to the field', async () => {
    await submitName()
    await answer.yes()

    expect(screen.getByText(TAKEN)).toBeInTheDocument()
    expect(field()).toHaveValue('a.md')
    expect(field()).toHaveFocus()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it.each(['yes', 'no'] as const)('drops the answer "%s" when the name changed meanwhile', async (late) => {
    await submitName()
    const lateAnswer = answer[late]
    await userEvent.type(field(), 'x')
    expect(button()).toBeEnabled()

    await lateAnswer()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.queryByText(TAKEN)).toBeNull()

    await userEvent.keyboard('{Enter}')
    expect(isNameTaken).toHaveBeenLastCalledWith('a.mdx')
  })

  it('makes nothing when the dialog closed meanwhile', async () => {
    const view = await submitName()
    view.unmount()
    await answer.no()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('lets the name through when the check fails', async () => {
    await submitName()
    await answer.fail()
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('a.md')
  })
})
