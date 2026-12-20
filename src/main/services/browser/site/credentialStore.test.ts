// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Saved sign-ins (025-FR-022, ADR 0009 decisions 6–7): per scheme, host,
 * port and realm; encrypted with the key store and signed; memory only on
 * Linux `basic_text`, without encryption or without a signing key.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { homeGenerationsPath } from '../profileGenerations'
import { BrowserCredentialStore, CREDENTIALS_SEGMENTS, MAX_SAVED_CREDENTIALS, type CredentialKey } from './credentialStore'
import { tempHome, tempProject, testCrypto, testSigner } from './__test-helpers__/siteFakes'

const KEY: CredentialKey = { scheme: 'https', host: 'staging.test', port: 443, realm: 'Staging' }
const SECRET = { username: 'staging-user', password: 'p4ss-w0rd-secret' }

let root: string
let home: string
let file: string

beforeEach(() => {
  root = tempProject('erfana-cred-')
  home = tempHome()
  file = join(root, ...CREDENTIALS_SEGMENTS)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

const open = (options: Partial<Parameters<typeof BrowserCredentialStore.open>[1]> = {}): Promise<BrowserCredentialStore> =>
  BrowserCredentialStore.open(root, { homeDir: home, signer: testSigner('k'), crypto: testCrypto(), backend: 'keychain', ...options })

describe('BrowserCredentialStore', () => {
  it('025-AC-022 keeps a remembered sign-in across a restart, never in plain text in the file', async () => {
    const store = await open()
    expect(store.persistence).toBe('saved')
    await store.set(KEY, SECRET)
    const text = readFileSync(file, 'utf8')
    expect(text).not.toContain(SECRET.password)
    expect(text).not.toContain(SECRET.username)
    expect(await (await open()).get(KEY)).toEqual(SECRET)
  })

  it('025-AC-022 uses a sign-in only for the same scheme, host, port and realm', async () => {
    const store = await open()
    await store.set(KEY, SECRET)
    expect(await store.get({ ...KEY, host: 'STAGING.TEST' })).toEqual(SECRET)
    expect(await store.get({ ...KEY, scheme: 'http' })).toBeUndefined()
    expect(await store.get({ ...KEY, port: 8443 })).toBeUndefined()
    expect(await store.get({ ...KEY, realm: 'Other' })).toBeUndefined()
    expect(await store.get({ ...KEY, host: 'other.test' })).toBeUndefined()
  })

  it('025-AC-022 offers no saving on Linux basic_text and keeps sign-ins in memory only', async () => {
    const store = await open({ backend: 'basic_text' })
    expect(store.persistence).toBe('session')
    await store.set(KEY, SECRET)
    expect(await store.get(KEY)).toEqual(SECRET)
    expect(existsSync(file)).toBe(false)
    expect(await (await open({ backend: 'basic_text' })).get(KEY)).toBeUndefined()
  })

  it('keeps sign-ins in memory only without encryption or without a signing key', async () => {
    expect((await open({ crypto: testCrypto(false) })).persistence).toBe('session')
    expect((await open({ signer: testSigner(null) })).persistence).toBe('session')
    const throwing = { ...testCrypto(), isAsyncEncryptionAvailable: () => { throw new Error('no dbus') } }
    expect((await open({ crypto: throwing })).persistence).toBe('session')
  })

  it('does not read a file from a session store, and ignores a file signed by another key', async () => {
    await (await open()).set(KEY, SECRET)
    expect((await open({ backend: 'basic_text' })).size()).toBe(0)
    expect((await open({ signer: testSigner('other') })).size()).toBe(0)
  })

  it('ADR 0009 decision 6 refuses an older signed file put back (a forgotten sign-in restored)', async () => {
    const store = await open()
    await store.set(KEY, SECRET)
    const older = readFileSync(file)
    await store.clear()
    writeFileSync(file, older)
    expect(await (await open()).get(KEY)).toBeUndefined()
  })

  it('refuses an existing file when the home generation record is missing, and takes none without a key store', async () => {
    await (await open()).set(KEY, SECRET)
    rmSync(homeGenerationsPath(home, root))
    expect((await open()).size()).toBe(0)
    await (await open({ backend: 'basic_text' })).set(KEY, SECRET)
    expect(existsSync(homeGenerationsPath(home, root))).toBe(false)
  })

  it('drops an entry that no longer decrypts (the keyring changed)', async () => {
    await (await open()).set(KEY, SECRET)
    const crypto = testCrypto()
    crypto.broken = true
    const store = await open({ crypto })
    expect(store.size()).toBe(1)
    expect(await store.get(KEY)).toBeUndefined()
    expect(store.size()).toBe(0)
  })

  it('does not save when encryption fails, or a field is too long', async () => {
    const failing = { ...testCrypto(), encryptStringAsync: () => Promise.reject(new Error('locked')) }
    const store = await open({ crypto: failing })
    await store.set(KEY, SECRET)
    expect(store.size()).toBe(0)
    await store.set(KEY, { username: 'u', password: 'x'.repeat(2000) })
    expect(store.size()).toBe(0)
  })

  it('025-AC-023 Clear forgets every saved sign-in, in memory and in the file', async () => {
    const store = await open()
    await store.set(KEY, SECRET)
    await store.clear()
    expect(await store.get(KEY)).toBeUndefined()
    expect((await open()).size()).toBe(0)
    const session = await open({ backend: 'basic_text' })
    await session.set(KEY, SECRET)
    await session.clear()
    expect(session.size()).toBe(0)
  })

  it('ignores a file whose secret is not base64 or whose entries do not match', async () => {
    writeFileSync(file, JSON.stringify({ version: 1, entries: [{ ...KEY, secret: 'not base64!' }], hmac: 'a'.repeat(64) }))
    expect((await open()).size()).toBe(0)
  })

  describe('async safeStorage (Electron 46 has no sync methods)', () => {
    /** testCrypto whose encryptions resolve only when the test releases them. */
    function heldCrypto(): { crypto: ReturnType<typeof testCrypto>; release: (index: number) => Promise<void>; held: () => number } {
      const crypto = testCrypto()
      const encrypt = crypto.encryptStringAsync
      const waiting: Array<() => void> = []
      crypto.encryptStringAsync = (text: string) =>
        new Promise<void>((resolve) => waiting.push(resolve)).then(() => encrypt(text))
      return {
        crypto,
        held: () => waiting.length,
        release: async (index) => {
          await vi.waitFor(() => expect(waiting[index]).toBeDefined())
          waiting[index]()
        }
      }
    }

    it('a read right after a save, not awaited, sees it', async () => {
      const store = await open()
      const saved = store.set(KEY, SECRET)
      expect(await store.get(KEY)).toEqual(SECRET)
      await saved
    })

    it('saves are encrypted and recorded in call order, so the last one for a key wins', async () => {
      const { crypto, release } = heldCrypto()
      const store = await open({ crypto })
      const first = store.set(KEY, { username: 'old', password: 'old' })
      const second = store.set(KEY, SECRET)
      await release(0)
      await first
      await release(1)
      await second
      expect(await store.get(KEY)).toEqual(SECRET)
      expect(await (await open()).get(KEY)).toEqual(SECRET)
    })

    it('025-AC-023 a save still encrypting when the user clears is dropped', async () => {
      const { crypto, release, held } = heldCrypto()
      const store = await open({ crypto })
      const saving = store.set(KEY, SECRET)
      await vi.waitFor(() => expect(held()).toBe(1))
      await store.clear()
      await release(0)
      await saving
      expect(await store.get(KEY)).toBeUndefined()
      expect(store.size()).toBe(0)
      expect((await open()).size()).toBe(0)
    })

    it('an entry that fails to decrypt is dropped, but not a newer one saved meanwhile', async () => {
      const crypto = testCrypto()
      const store = await open({ crypto })
      await store.set(KEY, { username: 'old', password: 'old' })
      let fail: (() => void) | null = null
      crypto.decryptStringAsync = () => new Promise((_resolve, reject) => (fail = () => reject(new Error('cannot decrypt'))))
      const reading = store.get(KEY)
      await vi.waitFor(() => expect(fail).not.toBeNull())
      await store.set(KEY, SECRET)
      fail!()
      expect(await reading).toBeUndefined()
      expect(store.size()).toBe(1)
    })

    it('a read racing Clear gives nothing and drops nothing more', async () => {
      const crypto = testCrypto()
      const store = await open({ crypto })
      await store.set(KEY, SECRET)
      const decrypt = crypto.decryptStringAsync
      let release: (() => void) | null = null
      crypto.decryptStringAsync = (data: Buffer) => new Promise<void>((resolve) => (release = resolve)).then(() => decrypt(data))
      const reading = store.get(KEY)
      await vi.waitFor(() => expect(release).not.toBeNull())
      await store.clear()
      release!()
      expect(await reading).toBeUndefined()
      expect(store.size()).toBe(0)
    })

    it('a read racing a failed decrypt and Clear does not log a drop', async () => {
      const crypto = testCrypto()
      const store = await open({ crypto })
      await store.set(KEY, SECRET)
      let fail: (() => void) | null = null
      crypto.decryptStringAsync = () => new Promise((_resolve, reject) => (fail = () => reject(new Error('cannot decrypt'))))
      const reading = store.get(KEY)
      await vi.waitFor(() => expect(fail).not.toBeNull())
      await store.clear()
      const { logger } = await import('../../LoggingService')
      vi.mocked(logger.warn).mockClear()
      fail!()
      expect(await reading).toBeUndefined()
      expect(logger.warn).not.toHaveBeenCalled()
    })

    it('on Electron 44/45, an entry the async decrypt rejects is read with the sync decrypt, not dropped', async () => {
      const crypto = testCrypto()
      const store = await open({ crypto })
      await store.set(KEY, SECRET)
      // The sync pair reads the fake's ciphertext (tag 'ENC1', XOR 0x5a)
      const decryptString = vi.fn((data: Buffer): string => Buffer.from(data.subarray(4).map((b) => b ^ 0x5a)).toString('utf8'))
      Object.assign(crypto, { encryptString: vi.fn(), decryptString })
      crypto.decryptStringAsync = () => Promise.reject(new Error('async/sync interop failed'))
      expect(await store.get(KEY)).toEqual(SECRET)
      expect(decryptString).toHaveBeenCalledTimes(1)
      expect(store.size()).toBe(1)
    })

    it('stays in memory only when the async availability check says no', async () => {
      const store = await open({ crypto: testCrypto(false) })
      expect(store.persistence).toBe('session')
    })
  })

  it('keeps at most the newest sign-ins, in both kinds of store', async () => {
    for (const store of [await open({ backend: 'basic_text' }), await open()]) {
      for (let i = 0; i <= MAX_SAVED_CREDENTIALS; i += 1) void store.set({ ...KEY, host: `h${i}.test` }, SECRET)
      // A read waits for every save made before it (encryption is async), not for the writes to disk
      expect(await store.get({ ...KEY, host: 'h0.test' })).toBeUndefined()
      expect(store.size()).toBe(MAX_SAVED_CREDENTIALS)
    }
  })
})
