// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { transcriptionGateway } from '../../services/transcriptionGateway'
import { useApiKeyField } from './useApiKeyField'

vi.mock('../../services/transcriptionGateway', () => ({
  transcriptionGateway: { hasApiKey: vi.fn(), setApiKey: vi.fn(), clearApiKey: vi.fn() }
}))

function Row({ isShown = true }: { isShown?: boolean }): JSX.Element {
  const { hasApiKey, error, removeButtonRef, onFieldKey, onRemoveKey, clearError, save, clear } = useApiKeyField(isShown)
  return (
    <>
      {hasApiKey ? (
        <button ref={removeButtonRef} onClick={clear} onKeyDown={onRemoveKey}>Remove key</button>
      ) : (
        <input aria-label="key" onKeyDown={onFieldKey} onChange={clearError} onBlur={save} />
      )}
      {error && <p role="alert">{error}</p>}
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

/** Types into the empty field and leaves it. */
async function enter(value: string): Promise<void> {
  const field = screen.getByLabelText('key')
  fireEvent.change(field, { target: { value } })
  await act(async () => fireEvent.blur(field))
}

const message = (): string | null => screen.queryByRole('alert')?.textContent ?? null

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

  describe('Enter in the field', () => {
    /** Types a key and presses Enter; the save is still running afterwards. */
    async function pressEnter(init: object = {}) {
      let finish: (result: { success: boolean; error?: string }) => void = () => {}
      vi.mocked(transcriptionGateway.setApiKey).mockReturnValue(new Promise((resolve) => { finish = resolve }))
      render(<Row />)
      await act(async () => {})
      const field = screen.getByLabelText('key')
      act(() => field.focus())
      fireEvent.change(field, { target: { value: 'sk-12345678' } })
      fireEvent.keyDown(field, { key: 'Enter', ...init })
      return { field, finish: (result: { success: boolean; error?: string }) => act(async () => finish(result)) }
    }

    it('saves the key and goes on to Remove key', async () => {
      const { finish } = await pressEnter()
      expect(transcriptionGateway.setApiKey).toHaveBeenCalledExactlyOnceWith('sk-12345678')
      await finish({ success: true })
      expect(screen.getByText('Remove key')).toHaveFocus()
    })

    it.each([['a held key', { repeat: true }], ['a composition', { isComposing: true }]])('does nothing for %s', async (_name, init) => {
      await pressEnter(init)
      expect(transcriptionGateway.setApiKey).not.toHaveBeenCalled()
    })

    it('stays in the field when the save fails, and a second Enter tries again', async () => {
      const { field, finish } = await pressEnter()
      await finish({ success: false, error: 'No key store' })
      expect(message()).toBe('No key store')
      expect(field).toHaveFocus()
      fireEvent.keyDown(field, { key: 'Enter' })
      expect(transcriptionGateway.setApiKey).toHaveBeenCalledTimes(2)
    })

    it('saves once when the user leaves the field during the save, and leaves the focus where it went', async () => {
      const { finish } = await pressEnter()
      act(() => screen.getByText('Last').focus())
      expect(transcriptionGateway.setApiKey).toHaveBeenCalledTimes(1)
      await finish({ success: true })
      expect(screen.getByText('Last')).toHaveFocus()
    })

    it('still held on Remove key, does not remove the key', async () => {
      const { finish } = await pressEnter()
      await finish({ success: true })
      // `false`: the default action, a click on the button, is prevented
      expect(fireEvent.keyDown(screen.getByText('Remove key'), { key: 'Enter', repeat: true })).toBe(false)
      expect(fireEvent.keyDown(screen.getByText('Remove key'), { key: 'Enter' })).toBe(true)
    })
  })

  describe('messages', () => {
    const renderRow = async (hasKey = false) => {
      vi.mocked(transcriptionGateway.hasApiKey).mockResolvedValue(hasKey)
      const view = render(<Row />)
      await act(async () => {})
      return view
    }

    it('says that a short text is no key, until the text changes or is gone', async () => {
      await renderRow()
      await enter('sk-1234')
      expect(message()).toMatch(/too short/)
      expect(transcriptionGateway.setApiKey).not.toHaveBeenCalled()

      fireEvent.change(screen.getByLabelText('key'), { target: { value: 'sk-12345' } })
      expect(message()).toBeNull()
    })

    it('says nothing about a field that is left empty', async () => {
      await renderRow()
      await enter('   ')
      expect(message()).toBeNull()
    })

    it('gives the reason of a refused save', async () => {
      vi.mocked(transcriptionGateway.setApiKey).mockResolvedValue({ success: false, error: 'No key store' })
      await renderRow()
      await enter('sk-12345678')
      expect(message()).toBe('No key store')
    })

    it('says so when the save breaks off, and a later save clears it', async () => {
      vi.mocked(transcriptionGateway.setApiKey).mockRejectedValueOnce(new Error('ipc')).mockResolvedValueOnce({ success: true })
      await renderRow()
      await enter('sk-12345678')
      expect(message()).toBe('The key could not be saved.')

      await act(async () => fireEvent.blur(screen.getByLabelText('key')))
      expect(message()).toBeNull()
      expect(screen.getByText('Remove key')).toBeInTheDocument()
    })

    it.each([
      ['is refused', () => vi.mocked(transcriptionGateway.clearApiKey).mockResolvedValueOnce({ success: false })],
      ['breaks off', () => vi.mocked(transcriptionGateway.clearApiKey).mockRejectedValueOnce(new Error('ipc'))]
    ])('says that the key is still there when the removal %s, until it works', async (_name, fail) => {
      fail()
      await renderRow(true)
      await act(async () => fireEvent.click(screen.getByText('Remove key')))
      expect(message()).toBe('The key could not be removed.')
      expect(screen.getByText('Remove key')).toBeInTheDocument()

      vi.mocked(transcriptionGateway.clearApiKey).mockResolvedValueOnce({ success: true })
      await act(async () => fireEvent.click(screen.getByText('Remove key')))
      expect(message()).toBeNull()
      expect(screen.getByLabelText('key')).toBeInTheDocument()
    })

    it('starts without the old message when the row comes back', async () => {
      const view = await renderRow()
      await enter('short')
      view.rerender(<Row isShown={false} />)
      view.rerender(<Row />)
      await act(async () => {})
      expect(message()).toBeNull()
    })
  })
})
