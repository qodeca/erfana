// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The synchronous `safeStorage` methods, only where this Electron still has
 * them.
 *
 * Electron 45 deprecates `encryptString` / `decryptString` and Electron 46
 * removes them (docs/engine/electron-46-breaking-changes.md). Erfana encrypts
 * and decrypts with the async methods everywhere; the sync pair is kept only
 * for read-old-data paths that must not change behaviour on Electron 44:
 *
 * - `ApiKeyService` – a key file the async decrypt rejects is tried once with
 *   the sync decrypt before it is read as legacy plain text;
 * - `lockHmac` – the legacy lock key is the deterministic ciphertext of a
 *   fixed label, which only the sync `encryptString` is known to reproduce.
 *
 * - stored ciphertext (lock secret, browser keyring canary, saved sign-ins)
 *   that the async decrypt rejects is tried once with the sync decrypt
 *   ({@link decryptStringCompat}), so a failure of the async↔sync interop on
 *   Electron 44 (unverified on Windows and Linux) never loses data.
 *
 * On Electron 46 and later the sync methods are gone and these paths go
 * without them. Delete this module once no supported Electron line has them.
 */
import { safeStorage } from 'electron'

/** The two sync methods, bound to `safeStorage`. */
export interface SyncSafeStorage {
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

/**
 * The sync methods of `storage`, or `null` when this Electron has removed them.
 *
 * @param storage - `safeStorage` (injectable for tests)
 */
export function syncSafeStorage(storage: object = safeStorage): SyncSafeStorage | null {
  const candidate = storage as Partial<SyncSafeStorage>
  const encrypt = candidate.encryptString
  const decrypt = candidate.decryptString
  if (typeof encrypt !== 'function' || typeof decrypt !== 'function') return null
  return {
    encryptString: (plainText) => encrypt.call(storage, plainText),
    decryptString: (encrypted) => decrypt.call(storage, encrypted)
  }
}

/** The async decrypt, as far as {@link decryptStringCompat} needs it. */
export interface AsyncDecrypt {
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string }>
}

/**
 * Decrypt with `decryptStringAsync`; when that rejects and `storage` still has
 * the sync methods (Electron 44, 45), try `decryptString` before giving up.
 *
 * @param storage - `safeStorage`, or an injected stand-in for it
 * @throws the async decrypt's error when there is no sync fallback, or the
 *   sync decrypt's error when that fails too
 */
export async function decryptStringCompat(storage: AsyncDecrypt, encrypted: Buffer): Promise<string> {
  try {
    return (await storage.decryptStringAsync(encrypted)).result
  } catch (error) {
    const sync = syncSafeStorage(storage)
    if (sync === null) throw error
    return sync.decryptString(encrypted)
  }
}
