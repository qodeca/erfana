// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ safeStorage: {} }))

import { decryptStringCompat, syncSafeStorage } from './legacySafeStorage'

describe('syncSafeStorage', () => {
  it('gives the sync pair, bound to safeStorage, where Electron still has it (44, 45)', () => {
    const storage = {
      prefix: 'enc:',
      encryptString(this: { prefix: string }, text: string): Buffer {
        return Buffer.from(`${this.prefix}${text}`)
      },
      decryptString(this: { prefix: string }, data: Buffer): string {
        return data.toString().slice(this.prefix.length)
      }
    }
    const sync = syncSafeStorage(storage)
    expect(sync).not.toBeNull()
    const encrypted = sync!.encryptString('secret')
    expect(encrypted.toString()).toBe('enc:secret')
    expect(sync!.decryptString(encrypted)).toBe('secret')
  })

  it('is null where Electron removed it (46)', () => {
    expect(syncSafeStorage({ encryptStringAsync: vi.fn(), decryptStringAsync: vi.fn() })).toBeNull()
  })

  it('is null when only one of the pair is there', () => {
    expect(syncSafeStorage({ decryptString: vi.fn() })).toBeNull()
    expect(syncSafeStorage({ encryptString: vi.fn() })).toBeNull()
  })

  it('reads the real safeStorage by default', () => {
    expect(syncSafeStorage()).toBeNull()
  })
})

describe('decryptStringCompat', () => {
  const data = Buffer.from('cipher')

  it('returns the async result when the async decrypt works', async () => {
    const decryptString = vi.fn()
    const storage = { decryptStringAsync: async () => ({ result: 'plain' }), encryptString: vi.fn(), decryptString }
    expect(await decryptStringCompat(storage, data)).toBe('plain')
    expect(decryptString).not.toHaveBeenCalled()
  })

  it('falls back to the sync decrypt where it exists (44, 45)', async () => {
    const storage = {
      decryptStringAsync: () => Promise.reject(new Error('async failed')),
      encryptString: vi.fn(),
      decryptString: vi.fn(() => 'plain')
    }
    expect(await decryptStringCompat(storage, data)).toBe('plain')
    expect(storage.decryptString).toHaveBeenCalledWith(data)
  })

  it("rethrows the async error where there is no sync decrypt (46)", async () => {
    const storage = { decryptStringAsync: () => Promise.reject(new Error('async failed')) }
    await expect(decryptStringCompat(storage, data)).rejects.toThrow('async failed')
  })

  it('rethrows the sync error when both fail', async () => {
    const storage = {
      decryptStringAsync: () => Promise.reject(new Error('async failed')),
      encryptString: vi.fn(),
      decryptString: vi.fn(() => {
        throw new Error('sync failed')
      })
    }
    await expect(decryptStringCompat(storage, data)).rejects.toThrow('sync failed')
  })
})
