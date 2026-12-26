// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Which data Linux's `safeStorage` really protects, and the storage backend the browser is told. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const safeStorage = vi.hoisted(() => ({
  encryptStringAsync: vi.fn<(text: string) => Promise<Buffer>>(),
  getSelectedStorageBackend: vi.fn(() => 'gnome_libsecret')
}))
vi.mock('electron', () => ({ safeStorage }))
vi.mock('../services/LoggingService', () => ({ logger: { warn: vi.fn() } }))

/** A fresh module each time: the check runs once per run of the app. */
async function on(platform: NodeJS.Platform) {
  vi.resetModules()
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)
  return import('./linuxKeyring')
}

beforeEach(() => {
  vi.restoreAllMocks()
  safeStorage.encryptStringAsync.mockReset()
  safeStorage.getSelectedStorageBackend.mockReset().mockReturnValue('gnome_libsecret')
})

describe('linuxStorageBackend', () => {
  // Regression: Electron names a keyring that does not answer, and sign-ins are then saved with a public password.
  it('is basic_text when the sample was encrypted with the public password', async () => {
    safeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('v10sample'))
    const keyring = await on('linux')
    await keyring.detectPublicPassword()
    expect(keyring.linuxStorageBackend()).toBe('basic_text')
  })

  it("is Electron's own answer when a keyring encrypted the sample, and asks only once", async () => {
    safeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('v11sample'))
    const keyring = await on('linux')
    await Promise.all([keyring.detectPublicPassword(), keyring.detectPublicPassword()])
    expect(keyring.linuxStorageBackend()).toBe('gnome_libsecret')
    expect(safeStorage.encryptStringAsync).toHaveBeenCalledTimes(1)
  })

  it("keeps Electron's own answer when the sample failed", async () => {
    safeStorage.encryptStringAsync.mockRejectedValue(new Error('no'))
    const keyring = await on('linux')
    await expect(keyring.detectPublicPassword()).resolves.toBeUndefined()
    expect(keyring.linuxStorageBackend()).toBe('gnome_libsecret')
  })
})

describe('other systems', () => {
  it.each(['darwin', 'win32'] as const)('%s: v10 is the protected form, and no sample is made', async (platform) => {
    const keyring = await on(platform)
    await keyring.detectPublicPassword()
    expect(safeStorage.encryptStringAsync).not.toHaveBeenCalled()
    expect(keyring.isPubliclyReadable(Buffer.from('v10x'))).toBe(false)
  })
})
