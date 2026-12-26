// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Whether Linux's `safeStorage` really protects what it encrypts.
 *
 * With no keyring running, Chromium encrypts with a password that is public
 * ("peanuts"), and marks such data `v10`; with a keyring it writes `v11` (or
 * `v12`, through a portal). `getSelectedStorageBackend()` cannot tell: it names
 * the keyring the desktop SHOULD have (`gnome_libsecret`), also when nothing
 * answers there. The mark on the data is the only sure sign.
 *
 * On macOS and Windows `v10` is the normal, protected form.
 */
import { safeStorage } from 'electron'
import { logger } from '../services/LoggingService'

const PUBLIC_PASSWORD_MARK = Buffer.from('v10')

/** Linux data anyone can decrypt. */
export function isPubliclyReadable(encrypted: Buffer): boolean {
  return process.platform === 'linux' && encrypted.subarray(0, PUBLIC_PASSWORD_MARK.length).equals(PUBLIC_PASSWORD_MARK)
}

type LinuxBackend = ReturnType<typeof safeStorage.getSelectedStorageBackend>

let publicPasswordInUse = false
let detection: Promise<void> | null = null

/**
 * Encrypt a sample, once per run (Chromium asks the keyring once too), so
 * {@link linuxStorageBackend} can answer without waiting. Call after `app` is
 * ready. Never rejects: a failed sample leaves Electron's own answer standing.
 */
export function detectPublicPassword(): Promise<void> {
  if (process.platform !== 'linux') return Promise.resolve()
  detection ??= (async () => {
    try {
      publicPasswordInUse = isPubliclyReadable(await safeStorage.encryptStringAsync('probe'))
    } catch (error) {
      logger.warn('The keyring check failed', { error: error instanceof Error ? error.message : 'unknown' })
    }
  })()
  return detection
}

/** Linux's storage backend, corrected: `basic_text` whenever the public password is in use. */
export function linuxStorageBackend(): LinuxBackend {
  return publicPasswordInUse ? 'basic_text' : safeStorage.getSelectedStorageBackend()
}
