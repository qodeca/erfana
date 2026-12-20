// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Saved sign-ins tell the signed file when a save removes something (owner
 * decision 72, security review HIGH): a replaced sign-in, one that no longer
 * decrypts, an eviction past the cap and a clear each retire the file in
 * force before the rename, so a lost save never brings the old sign-in back.
 * A new sign-in alone does not.
 *
 * Split from `credentialStore.test.ts` because the module-scope mock of
 * `signedProfileFile` hoists (docs/windows/contributing.md, test-file split
 * policy). The mock records each call and runs the real write, except while
 * a test fills the store to its cap.
 */
import { rmSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
const hooks = vi.hoisted(() => ({ write: vi.fn(), real: undefined as unknown }))
vi.mock('./signedProfileFile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./signedProfileFile')>()
  hooks.real = actual.writeSignedList
  return { ...actual, writeSignedList: hooks.write }
})

import { BrowserCredentialStore, MAX_SAVED_CREDENTIALS, type CredentialKey } from './credentialStore'
import { tempHome, tempProject, testCrypto, testSigner } from './__test-helpers__/siteFakes'

const KEY: CredentialKey = { scheme: 'https', host: 'staging.test', port: 443, realm: 'Staging' }
const SECRET = { username: 'staging-user', password: 'p4ss-w0rd-secret' }

let root: string
let home: string
let crypto: ReturnType<typeof testCrypto>

beforeEach(() => {
  hooks.write.mockReset()
  hooks.write.mockImplementation(hooks.real as (...args: unknown[]) => Promise<void>)
  root = tempProject('erfana-cred-removes-')
  home = tempHome()
  crypto = testCrypto()
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

const open = (): Promise<BrowserCredentialStore> =>
  BrowserCredentialStore.open(root, { homeDir: home, signer: testSigner('k'), crypto, backend: 'keychain' })

/** The `removes` flag of the last save. */
function lastRemoves(): boolean | undefined {
  const call = hooks.write.mock.calls.at(-1)
  return (call?.[2] as { removes?: boolean } | undefined)?.removes
}

describe('saved sign-ins flag removing saves', () => {
  it('a new sign-in is not a removal', async () => {
    const store = await open()
    await store.set(KEY, SECRET)
    expect(lastRemoves()).toBe(false)
  })

  it('a replaced sign-in is a removal', async () => {
    const store = await open()
    await store.set(KEY, SECRET)
    await store.set(KEY, { ...SECRET, password: 'changed' })
    expect(lastRemoves()).toBe(true)
  })

  it('a sign-in that no longer decrypts is dropped by a removing save', async () => {
    const store = await open()
    await store.set(KEY, SECRET)
    crypto.broken = true
    expect(await store.get(KEY)).toBeUndefined()
    await vi.waitFor(() => expect(lastRemoves()).toBe(true))
  })

  it('an eviction past the cap is a removal, saving below it is not', async () => {
    const store = await open()
    // Filling the store to its cap needs no disk: only the flag of each save is under test.
    hooks.write.mockImplementation(async () => undefined)
    for (let i = 0; i < MAX_SAVED_CREDENTIALS; i++) await store.set({ ...KEY, host: `h${i}.test` }, SECRET)
    expect(lastRemoves()).toBe(false)
    await store.set({ ...KEY, host: 'one-more.test' }, SECRET)
    expect(lastRemoves()).toBe(true)
    expect(store.size()).toBe(MAX_SAVED_CREDENTIALS)
  })

  it('a clear is a removal', async () => {
    const store = await open()
    await store.set(KEY, SECRET)
    await store.clear()
    expect(lastRemoves()).toBe(true)
  })
})
