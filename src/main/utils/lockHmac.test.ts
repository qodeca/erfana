// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Randomized like Windows DPAPI: the same plaintext encrypts differently each call.
const randomizedEncrypt = (s: string): Buffer =>
  Buffer.from(`${Math.random().toString(36).slice(2)}|${s}`)
const randomizedDecrypt = (b: Buffer): string => b.toString().split('|').slice(1).join('|')

// Async-only, like Electron 46's `safeStorage`; tests of the Electron 44/45
// shape add the sync methods themselves (see `withSyncMethods`).
const mockSafeStorage = vi.hoisted(() => ({
  isAsyncEncryptionAvailable: vi.fn<() => Promise<boolean>>(async () => true),
  encryptStringAsync: vi.fn<(...args: [string]) => Promise<Buffer>>(),
  decryptStringAsync: vi.fn<(...args: [Buffer]) => Promise<{ result: string; shouldReEncrypt: boolean }>>(),
  getSelectedStorageBackend: vi.fn<() => string>(() => 'gnome_libsecret')
}))

type SyncMethods = { encryptString?: (s: string) => Buffer; decryptString?: (b: Buffer) => string }

/** Give the mock the sync methods Electron 44 and 45 still have. */
function withSyncMethods(methods: Required<SyncMethods>): void {
  Object.assign(mockSafeStorage, methods)
}

vi.mock('electron', () => ({
  safeStorage: mockSafeStorage
}))

// In-memory stand-in for the secret file
const files = vi.hoisted(() => new Map<string, Buffer>())

// Hook that lets a test act "between" our read and our link (the race window)
const beforeLink = vi.hoisted(() => ({ fn: null as (() => void) | null }))

vi.mock('node:fs', () => ({
  mkdirSync: vi.fn(),
  readFileSync: vi.fn((path: string) => {
    const data = files.get(path)
    if (!data) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    return data
  }),
  writeFileSync: vi.fn((path: string, data: Buffer) => {
    files.set(path, data)
  }),
  linkSync: vi.fn((from: string, to: string) => {
    beforeLink.fn?.()
    if (files.has(to)) throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' })
    files.set(to, files.get(from)!)
  }),
  unlinkSync: vi.fn((path: string) => {
    files.delete(path)
  })
}))

vi.mock('../services/LoggingService', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { loadLockHmacKey, signLock, verifyLock, _resetForTesting } from './lockHmac'
import type { LockInfo } from '../../shared/ipc/project-lock-schema'

const baseLock: LockInfo = {
  instanceId: '550e8400-e29b-41d4-a716-446655440000',
  pid: 12345,
  timestamp: '2026-06-07T20:00:00.000Z',
  hostname: 'test-machine.local',
  path: '/test/project',
  focus_request: false,
  lastHeartbeat: '2026-06-07T20:00:00.000Z'
}

describe('lockHmac', () => {
  beforeEach(() => {
    _resetForTesting()
    const sync = mockSafeStorage as SyncMethods
    delete sync.encryptString
    delete sync.decryptString
    mockSafeStorage.isAsyncEncryptionAvailable.mockReset()
    mockSafeStorage.encryptStringAsync.mockReset()
    mockSafeStorage.decryptStringAsync.mockReset()
    files.clear()
    beforeLink.fn = null
    mockSafeStorage.getSelectedStorageBackend.mockReturnValue('gnome_libsecret')
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true)
    mockSafeStorage.encryptStringAsync.mockImplementation(async (s) => randomizedEncrypt(s))
    mockSafeStorage.decryptStringAsync.mockImplementation(async (b) => ({ result: randomizedDecrypt(b), shouldReEncrypt: false }))
  })

  it('signLock + verifyLock roundtrip → valid', async () => {
    const hmac = await signLock(baseLock)
    expect(hmac).toBeDefined()
    expect(hmac).toMatch(/^[0-9a-f]{64}$/)
    const result = await verifyLock({ ...baseLock, hmac: hmac! })
    expect(result).toBe('valid')
  })

  it('verifyLock returns invalid when a signed field is tampered', async () => {
    const hmac = (await signLock(baseLock))!
    const tampered: LockInfo = { ...baseLock, pid: 99999, hmac }
    expect(await verifyLock(tampered)).toBe('invalid')
  })

  it('verifyLock returns invalid when path is tampered', async () => {
    const hmac = (await signLock(baseLock))!
    const tampered: LockInfo = { ...baseLock, path: '/other/project', hmac }
    expect(await verifyLock(tampered)).toBe('invalid')
  })

  it('verifyLock returns missing when hmac is absent (legacy lock)', async () => {
    const legacy: LockInfo = { ...baseLock }
    delete (legacy as Partial<LockInfo>).hmac
    expect(await verifyLock(legacy)).toBe('missing')
  })

  it('signLock returns undefined when safeStorage is unavailable', async () => {
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false)
    expect(await signLock(baseLock)).toBeUndefined()
  })

  it('verifyLock returns no-key when safeStorage is unavailable but hmac is present', async () => {
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false)
    const fakeHmac = 'a'.repeat(64)
    expect(await verifyLock({ ...baseLock, hmac: fakeHmac })).toBe('no-key')
  })

  it('safeStorage availability is checked only once (key derivation is cached)', async () => {
    await signLock(baseLock)
    await signLock(baseLock)
    await signLock(baseLock)
    expect(mockSafeStorage.isAsyncEncryptionAvailable).toHaveBeenCalledTimes(1)
    expect(mockSafeStorage.encryptStringAsync).toHaveBeenCalledTimes(1)
  })

  it('signature is stable across calls and restarts with a randomized encrypt mock', async () => {
    const first = await signLock(baseLock)
    // Simulate a restart (or a second instance): fresh in-process cache, same secret file
    _resetForTesting()
    const second = await signLock(baseLock)
    expect(second).toBe(first)
    expect(await verifyLock({ ...baseLock, hmac: first! })).toBe('valid')
  })

  it('race: a secret published by another instance is used, never overwritten', async () => {
    // The other instance publishes its secret after our first read, before our link
    const otherSecret = 'ab'.repeat(32)
    const otherFile = Buffer.from(`other|${otherSecret}`)
    beforeLink.fn = () => {
      beforeLink.fn = null
      // Only our temp file exists so far; the secret lives next to it
      const [tempPath] = [...files.keys()]
      files.set(tempPath.replace(/[^/\\]*\.tmp$/, 'lock-hmac-secret.enc'), otherFile)
    }
    const hmac = (await signLock(baseLock))!

    const [published] = [...files.entries()]
    expect(published[1]).toBe(otherFile)
    // Signed with the other instance's secret, so both instances agree
    _resetForTesting()
    expect(await signLock(baseLock)).toBe(hmac)
    expect(files.size).toBe(1)
  })

  it('never overwrites an existing secret it cannot decrypt (no key for this run)', async () => {
    await signLock(baseLock)
    const [[path, original]] = [...files.entries()]
    mockSafeStorage.decryptStringAsync.mockRejectedValue(new Error('cannot decrypt'))
    _resetForTesting()

    expect(await signLock(baseLock)).toBeUndefined()
    expect(files.get(path)).toBe(original)
    expect(files.size).toBe(1)
  })

  it.skipIf(process.platform !== 'linux')('is disabled on the Linux basic_text backend', async () => {
    mockSafeStorage.getSelectedStorageBackend.mockReturnValue('basic_text')
    expect(await signLock(baseLock)).toBeUndefined()
    expect(await verifyLock({ ...baseLock, hmac: 'a'.repeat(64) })).toBe('no-key')
  })

  // Regression: anyone can decrypt a "v10" secret on Linux, so a signature made with it proves nothing.
  it.skipIf(process.platform !== 'linux')('is disabled when Linux encrypts with the public password', async () => {
    mockSafeStorage.encryptStringAsync.mockImplementation(async (s) => Buffer.from(`v10|${s}`))
    expect(await signLock(baseLock)).toBeUndefined()
    expect(files.size).toBe(0)
  })

  it.skipIf(process.platform !== 'linux')('does not trust a stored secret made with the public password', async () => {
    mockSafeStorage.encryptStringAsync.mockImplementation(async (s) => Buffer.from(`v11|${s}`))
    await signLock(baseLock)
    const [[path, stored]] = [...files.entries()]
    files.set(path, Buffer.from(stored.toString().replace('v11|', 'v10|')))
    _resetForTesting()
    expect(await signLock(baseLock)).toBeUndefined()
  })

  it('rejects a signature of the wrong length without throwing', async () => {
    await signLock(baseLock)
    expect(await verifyLock({ ...baseLock, hmac: 'abc' })).toBe('invalid')
  })

  it('stores the secret encrypted, never as the readable key', async () => {
    await signLock(baseLock)
    const [stored] = [...files.values()]
    expect(stored.toString()).toContain('|')
    expect(mockSafeStorage.encryptStringAsync).toHaveBeenCalledTimes(1)
    expect(mockSafeStorage.encryptStringAsync.mock.calls[0][0]).toMatch(/^[0-9a-f]{64}$/)
  })

  it('regenerates the secret when the stored one cannot be decrypted', async () => {
    await signLock(baseLock)
    mockSafeStorage.decryptStringAsync.mockRejectedValueOnce(new Error('keychain reset'))
    _resetForTesting()
    expect(await signLock(baseLock)).toMatch(/^[0-9a-f]{64}$/)
  })

  /** HMAC of `baseLock` under `key`, as an older build signed it. */
  async function legacySignature(key: Buffer): Promise<string> {
    const { createHmac } = await import('node:crypto')
    return createHmac('sha256', key)
      .update(
        JSON.stringify({
          instanceId: baseLock.instanceId,
          pid: baseLock.pid,
          timestamp: baseLock.timestamp,
          hostname: baseLock.hostname,
          path: baseLock.path,
          focus_request: baseLock.focus_request,
          requester_pid: baseLock.requester_pid,
          lastHeartbeat: baseLock.lastHeartbeat
        })
      )
      .digest('hex')
  }

  it('migration (Electron 44/45): the legacy key is the sync encryptString ciphertext, as before', async () => {
    // Older builds used encryptString('erfana-lock-hmac-v1') itself as the HMAC key
    const legacyKey = Buffer.from('legacy-ciphertext')
    const encryptString = vi.fn((s: string) => (s === 'erfana-lock-hmac-v1' ? legacyKey : randomizedEncrypt(s)))
    withSyncMethods({ encryptString, decryptString: randomizedDecrypt })
    const legacyHmac = await legacySignature(legacyKey)

    expect(await verifyLock({ ...baseLock, hmac: legacyHmac })).toBe('valid')
    expect(encryptString).toHaveBeenCalledWith('erfana-lock-hmac-v1')
    expect(mockSafeStorage.encryptStringAsync).not.toHaveBeenCalledWith('erfana-lock-hmac-v1')
    // New signatures no longer use the legacy key
    expect(await signLock(baseLock)).not.toBe(legacyHmac)
    expect(await verifyLock({ ...baseLock, hmac: 'f'.repeat(64) })).toBe('invalid')
  })

  it('migration (Electron 46): without the sync methods the legacy key comes from encryptStringAsync', async () => {
    // Matches only where the async ciphertext equals the old one (macOS, deterministic) – open question O-7
    const legacyKey = Buffer.from('legacy-ciphertext')
    mockSafeStorage.encryptStringAsync.mockImplementation(async (s) =>
      s === 'erfana-lock-hmac-v1' ? legacyKey : randomizedEncrypt(s)
    )
    expect(await verifyLock({ ...baseLock, hmac: await legacySignature(legacyKey) })).toBe('valid')
  })

  it('migration (Electron 46): a legacy lock whose key cannot be reproduced is invalid, never an error', async () => {
    const legacyHmac = await legacySignature(Buffer.from('legacy-ciphertext'))
    expect(await verifyLock({ ...baseLock, hmac: legacyHmac })).toBe('invalid')
  })

  it('reads a secret file the async decrypt rejects with the sync decrypt where it still exists', async () => {
    const first = await signLock(baseLock)
    _resetForTesting()
    mockSafeStorage.decryptStringAsync.mockRejectedValue(new Error('not readable async'))
    const decryptString = vi.fn(randomizedDecrypt)
    withSyncMethods({ encryptString: randomizedEncrypt, decryptString })
    expect(await signLock(baseLock)).toBe(first)
    expect(decryptString).toHaveBeenCalledTimes(1)
  })

  it('uses only the async safeStorage methods to create and read the secret', async () => {
    const encryptString = vi.fn(randomizedEncrypt)
    const decryptString = vi.fn(randomizedDecrypt)
    withSyncMethods({ encryptString, decryptString })
    const first = await signLock(baseLock)
    _resetForTesting()
    expect(await signLock(baseLock)).toBe(first)
    expect(encryptString).not.toHaveBeenCalled()
    expect(decryptString).not.toHaveBeenCalled()
    expect(mockSafeStorage.isAsyncEncryptionAvailable).toHaveBeenCalled()
  })

  it('loads the key once when many first calls run at the same time', async () => {
    const results = await Promise.all([loadLockHmacKey(), signLock(baseLock), signLock(baseLock), loadLockHmacKey()])
    expect(results[0]).toBe(true)
    expect(results[1]).toBe(results[2])
    expect(mockSafeStorage.isAsyncEncryptionAvailable).toHaveBeenCalledTimes(1)
    expect(mockSafeStorage.encryptStringAsync).toHaveBeenCalledTimes(1)
  })

  it('loadLockHmacKey reports no key and never rejects when safeStorage fails', async () => {
    mockSafeStorage.isAsyncEncryptionAvailable.mockRejectedValue(new Error('dbus'))
    await expect(loadLockHmacKey()).resolves.toBe(false)
  })

  it('handles safeStorage throws gracefully (returns no-key)', async () => {
    mockSafeStorage.encryptStringAsync.mockRejectedValue(new Error('safe-storage failure'))
    expect(await signLock(baseLock)).toBeUndefined()
    // After a throw, getKey caches the failed state — next call won't retry
    expect(await signLock(baseLock)).toBeUndefined()
    expect(mockSafeStorage.encryptStringAsync).toHaveBeenCalledTimes(1)
  })

  it('signs and verifies focus_request changes correctly', async () => {
    const withFocus: LockInfo = { ...baseLock, focus_request: true, requester_pid: 7777 }
    const hmac = (await signLock(withFocus))!
    expect(await verifyLock({ ...withFocus, hmac })).toBe('valid')
    // Tampering focus_request invalidates
    expect(await verifyLock({ ...withFocus, focus_request: false, hmac })).toBe('invalid')
  })
})
