// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The synchronous `safeStorage` methods, only where this Electron still has
 * them.
 *
 * Electron 45 deprecates `encryptString` / `decryptString` and Electron 46
 * removes them (docs/engine/electron-46-breaking-changes.md). Erfana encrypts
 * and decrypts with the async methods everywhere; the sync pair is kept only
 * for two read-old-data paths that must not change behaviour on Electron 44:
 *
 * - `ApiKeyService` – a key file the async decrypt rejects is tried once with
 *   the sync decrypt before it is read as legacy plain text;
 * - `lockHmac` – the legacy lock key is the deterministic ciphertext of a
 *   fixed label, which only the sync `encryptString` is known to reproduce.
 *
 * On Electron 46 and later this returns `null` and both paths go without it.
 * Delete this module once no supported Electron line has the sync methods.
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
