// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { transcriptionGateway } from '../../services/transcriptionGateway'
import { useApiKeyField } from './useApiKeyField'

vi.mock('../../services/transcriptionGateway', () => ({
  transcriptionGateway: { hasApiKey: vi.fn(), setApiKey: vi.fn(), clearApiKey: vi.fn() }
}))

function Row(): JSX.Element {
  const { hasApiKey, removeButtonRef, noteTab, save, clear } = useApiKeyField(true)
  return (
    <>
      {hasApiKey ? (
        <button ref={removeButtonRef} onClick={clear}>Remove key</button>
      ) : (
        <input aria-label="key" onKeyDown={noteTab} onBlur={save} />
      )}
      <button>Later</button>
      <button>Last</button>
    </>
  )
}

/** Type a key, then leave the field for **Later**; the save is still running afterwards. */
async function leaveField(key: string): Promise<(result: { success: boolean; error?: string }) => Promise<void>> {
  let finish: (result: { success: boolean; error?: string }) => void = () => {}
  vi.mocked(transcriptionGateway.setApiKey).mockReturnValue(new Promise((resolve) => { finish = resolve }))
  render(<Row />)
  await act(async () => {})
  const field = screen.getByLabelText('key')
  act(() => field.focus())
  fireEvent.change(field, { target: { value: 'sk-12345678' } })
  fireEvent.keyDown(field, { key })
  act(() => screen.getByText('Later').focus())
  return (result) => act(async () => finish(result))
}

describe('useApiKeyField', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(transcriptionGateway.hasApiKey).mockResolvedValue(false)
  })

  it('brings a Tab out of the field to Remove key once the key is saved', async () => {
    const finish = await leaveField('Tab')
    await finish({ success: true })
    expect(screen.getByText('Remove key')).toHaveFocus()
  })

  it('leaves the focus alone when the user moved on during the save', async () => {
    const finish = await leaveField('Tab')
    act(() => screen.getByText('Last').focus())
    await finish({ success: true })
    expect(screen.getByText('Last')).toHaveFocus()
  })

  it('leaves the focus alone after a click elsewhere', async () => {
    const finish = await leaveField('8')
    await finish({ success: true })
    expect(screen.getByText('Later')).toHaveFocus()
  })

  it('leaves the focus alone when the save fails', async () => {
    const finish = await leaveField('Tab')
    await finish({ success: false, error: 'No key store' })
    expect(screen.getByText('Later')).toHaveFocus()
    expect(screen.queryByText('Remove key')).toBeNull()
  })
})
