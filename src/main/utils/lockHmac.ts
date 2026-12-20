// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * HMAC sign/verify for project-lock authenticity (lens-review F6).
 *
 * Threat model: a process running as the same user on the same machine can
 * write a forged lock file (denying us the project, or planting a fake
 * "stale" lock to trigger a steal). HMAC over the lock body with a key only
 * Erfana can produce defeats both: forged locks fail verification and are
 * treated as if the file didn't exist (so we proceed to acquire normally).
 *
 * How strong that is depends on the platform. Only on macOS is the secret tied
 * to the app (Keychain item owned by Erfana). On Windows (DPAPI) and Linux
 * (secret-service) any other program running as the same user can decrypt the
 * secret, so there the HMAC catches accidental or corrupted locks and naive
 * forgeries, not a determined same-user program.
 *
 * Key derivation:
 *   - A random 32-byte secret is generated once and stored encrypted with
 *     Electron `safeStorage` in `~/.erfana/lock-hmac-secret.enc`. Every launch
 *     (and every Erfana instance of the same user) decrypts the SAME secret, so
 *     signatures are stable even where `encryptString` output is randomized
 *     (Windows DPAPI / AES-GCM).
 *   - Earlier versions used `encryptString('erfana-lock-hmac-v1')` itself as the
 *     key. `verifyLock` still accepts that legacy key (verify only, never sign)
 *     so locks written by an older build keep working until they are rewritten.
 *     The legacy key only matches where `encryptString` is deterministic
 *     (macOS); on Windows it cannot match, so older locks verify as 'invalid'
 *     there and are re-acquired once.
 *   - Only the async `safeStorage` methods are used (the sync ones are gone
 *     in Electron 46), so the key is loaded once per run by
 *     `loadLockHmacKey()` and cached in-process. The legacy key is the one
 *     exception that still uses the sync `encryptString` where it exists.
 *   - The secret file is published with a hard link of a fully written temp
 *     file (create-if-absent), so a second instance never sees a partial file
 *     and an existing secret is never overwritten.
 *   - If safeStorage is unavailable (e.g. Linux without secret-service, or the
 *     Linux `basic_text` backend, which has no real protection), we
 *     skip signing — `signLock` returns `undefined`, `verifyLock` returns
 *     `'no-key'`. The caller treats no-key as "accept for backward compat".
 */

import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { safeStorage } from 'electron'
import type { LockInfo } from '../../shared/ipc/project-lock-schema'
import { logger } from '../services/LoggingService'
import { syncSafeStorage } from './legacySafeStorage'

/** Label whose ciphertext was the HMAC key before the random secret (legacy). */
const LEGACY_KEY_LABEL = 'erfana-lock-hmac-v1'
const SECRET_BYTES = 32
const SECRET_FILE_NAME = 'lock-hmac-secret.enc'

/** The key load of this run; `null` until {@link loadLockHmacKey} first runs. */
let keyLoad: Promise<Buffer | null> | null = null
/** The loaded key: `undefined` while not loaded yet, `null` for "no key this run". */
let loadedKey: Buffer | null | undefined
let legacyKeyLoad: Promise<Buffer | null> | null = null
let noKeyLoggedOnce = false
let earlyUseLoggedOnce = false

function secretDir(): string {
  return join(homedir(), '.erfana')
}

function secretPath(): string {
  return join(secretDir(), SECRET_FILE_NAME)
}

/**
 * Decrypt a stored secret file. The async decrypt reads files written by the
 * sync `encryptString` of older builds; on an Electron that still has the sync
 * method it is tried as well, so nothing changes there if that ever fails.
 * `shouldReEncrypt` is ignored: the file is never rewritten (see the header),
 * and the old ciphertext keeps decrypting.
 */
async function decryptSecretFile(data: Buffer): Promise<string> {
  try {
    return (await safeStorage.decryptStringAsync(data)).result
  } catch (error) {
    const sync = syncSafeStorage()
    if (sync === null) throw error
    return sync.decryptString(data)
  }
}

/** Decrypt the stored secret, or null when absent / unreadable. */
async function readStoredSecret(): Promise<Buffer | null> {
  try {
    const hex = await decryptSecretFile(readFileSync(secretPath()))
    const secret = Buffer.from(hex, 'hex')
    return secret.length === SECRET_BYTES ? secret : null
  } catch {
    return null
  }
}

const EXISTING_READ_ATTEMPTS = 5
const EXISTING_READ_WAIT_MS = 20

/**
 * Load the stored secret, creating it on first use. Returns null (no key for
 * this run) when a secret file exists but cannot be read; an existing secret is
 * never overwritten.
 */
async function loadOrCreateSecret(): Promise<Buffer | null> {
  const existing = await readStoredSecret()
  if (existing) return existing

  const secret = randomBytes(SECRET_BYTES)
  mkdirSync(secretDir(), { recursive: true, mode: 0o700 })
  const encrypted = await safeStorage.encryptStringAsync(secret.toString('hex'))
  const tempPath = join(secretDir(), `.${randomUUID()}.tmp`)
  try {
    writeFileSync(tempPath, encrypted, { mode: 0o600, flag: 'wx' })
    // linkSync fails with EEXIST instead of replacing, and the file it publishes
    // is already complete.
    linkSync(tempPath, secretPath())
    return secret
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    // Another instance won the race: use its secret.
    for (let attempt = 0; attempt < EXISTING_READ_ATTEMPTS; attempt++) {
      const winner = await readStoredSecret()
      if (winner) return winner
      await delay(EXISTING_READ_WAIT_MS)
    }
    return null
  } finally {
    try {
      unlinkSync(tempPath)
    } catch {
      // Temp file may not exist
    }
  }
}

function warnNoKeyOnce(message: string): void {
  if (noKeyLoggedOnce) return
  noKeyLoggedOnce = true
  logger.warn(message)
}

/** Derive this run's key; never rejects (any failure is "no key"). */
async function deriveKey(): Promise<Buffer | null> {
  try {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      warnNoKeyOnce('lockHmac: safeStorage encryption not available; HMAC disabled')
      return null
    }
    if (
      process.platform === 'linux' &&
      safeStorage.getSelectedStorageBackend() === 'basic_text'
    ) {
      warnNoKeyOnce('lockHmac: safeStorage uses basic_text backend; HMAC disabled')
      return null
    }
    return await loadOrCreateSecret()
  } catch (err) {
    logger.warn('lockHmac: failed to derive key', {
      error: err instanceof Error ? err.message : String(err)
    })
    return null
  }
}

/**
 * Load this run's signing key (once; later calls share the first load).
 * `safeStorage` is async-only from Electron 46, so the key cannot be derived
 * on demand inside a sync call. `signLock` / `verifyLock` await this
 * themselves; the sync purpose functions only read its result, so a caller of
 * those awaits this first (`PurposeSigner.ready`). Call after `app` is ready.
 *
 * @returns whether a key exists for this run; never rejects
 */
export async function loadLockHmacKey(): Promise<boolean> {
  keyLoad ??= deriveKey().then((key) => {
    loadedKey = key
    return key
  })
  return (await keyLoad) !== null
}

async function getKey(): Promise<Buffer | null> {
  await loadLockHmacKey()
  return loadedKey ?? null
}

/**
 * The key for the sync purpose functions. Before {@link loadLockHmacKey} has
 * finished there is none yet: that is a caller bug, logged once and answered
 * as "no key" (the load is started so later calls get it).
 */
function getLoadedKey(): Buffer | null {
  if (loadedKey !== undefined) return loadedKey
  if (!earlyUseLoggedOnce) {
    earlyUseLoggedOnce = true
    logger.warn('lockHmac: purpose key used before loadLockHmacKey() finished; treated as no key')
  }
  void loadLockHmacKey()
  return null
}

/**
 * Key used by older builds; only ever used to verify existing locks. It was
 * the ciphertext of a fixed label, which only matches where encryption is
 * deterministic (macOS). Where the sync `encryptString` exists (Electron 45
 * and older) it is used exactly as before; on Electron 46 the async encrypt is
 * the only way left – if its output differs, an old lock verifies as
 * 'invalid' and is re-acquired once, as on Windows today.
 */
function getLegacyKey(): Promise<Buffer | null> {
  legacyKeyLoad ??= (async () => {
    try {
      const sync = syncSafeStorage()
      if (sync !== null) return sync.encryptString(LEGACY_KEY_LABEL)
      return await safeStorage.encryptStringAsync(LEGACY_KEY_LABEL)
    } catch {
      return null
    }
  })()
  return legacyKeyLoad
}

function hmacHex(key: Buffer, body: string): string {
  return createHmac('sha256', key).update(body).digest('hex')
}

/** Constant-time comparison of two hex digests. */
function digestsMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(actual)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Canonicalize the lock body (all fields except `hmac` itself) for signing.
 * Field order is fixed so signer and verifier produce identical bytes.
 */
function canonicalize(lock: Omit<LockInfo, 'hmac'>): string {
  return JSON.stringify({
    instanceId: lock.instanceId,
    pid: lock.pid,
    timestamp: lock.timestamp,
    hostname: lock.hostname,
    path: lock.path,
    focus_request: lock.focus_request,
    requester_pid: lock.requester_pid,
    lastHeartbeat: lock.lastHeartbeat
  })
}

/**
 * Sign a lock body and return the HMAC-SHA-256 hex digest, or undefined
 * if safeStorage is unavailable. Caller attaches the result as `lock.hmac`.
 * Never rejects.
 */
export async function signLock(lock: Omit<LockInfo, 'hmac'>): Promise<string | undefined> {
  const key = await getKey()
  if (!key) return undefined
  return createHmac('sha256', key).update(canonicalize(lock)).digest('hex')
}

/**
 * Verify the HMAC. Outcomes:
 *   - 'valid'   : `hmac` present and matches the canonicalized body
 *   - 'missing' : `hmac` absent (legacy lock — caller decides)
 *   - 'invalid' : `hmac` present but does not match (forged or corrupted)
 *   - 'no-key'  : safeStorage unavailable; treat as 'missing' for legacy compat
 */
export async function verifyLock(lock: LockInfo): Promise<'valid' | 'missing' | 'invalid' | 'no-key'> {
  if (!lock.hmac) return 'missing'
  const key = await getKey()
  if (!key) return 'no-key'
  const body = canonicalize(lock)
  if (digestsMatch(hmacHex(key, body), lock.hmac)) return 'valid'
  // Lock written by an older build: signed with the legacy key.
  const legacyKey = await getLegacyKey()
  if (legacyKey && digestsMatch(hmacHex(legacyKey, body), lock.hmac)) {
    return 'valid'
  }
  return 'invalid'
}

/**
 * Label mixed into every purpose sub-key. A sub-key is
 * `HMAC(secret, label + NUL + purpose)`, so a digest made for one purpose (a
 * project lock, a browser profile marker, a pending delete) never verifies as
 * another, and the secret itself never signs anything but locks.
 */
const PURPOSE_KEY_LABEL = 'erfana-hmac-purpose-v1'

function purposeKey(key: Buffer, purpose: string): Buffer {
  return createHmac('sha256', key).update(`${PURPOSE_KEY_LABEL}\0${purpose}`).digest()
}

/**
 * Whether a signing key exists for this run. False where `safeStorage` is
 * unavailable or is Linux's `basic_text` backend (spec 025, ADR 0009
 * decision 7): callers keep trust decisions in memory only there. Await
 * {@link loadLockHmacKey} first; before it finishes this is false.
 */
export function hasHmacKey(): boolean {
  return getLoadedKey() !== null
}

/**
 * HMAC-SHA-256 hex digest of `body` under the sub-key for `purpose`, or
 * `undefined` when there is no key for this run ({@link hasHmacKey}).
 *
 * @param purpose a fixed, code-defined name – never user input
 */
export function signForPurpose(purpose: string, body: string): string | undefined {
  const key = getLoadedKey()
  if (!key) return undefined
  return hmacHex(purposeKey(key, purpose), body)
}

/**
 * Verify a digest made by {@link signForPurpose}. Same outcomes as
 * {@link verifyLock}, without the legacy key: `'missing'` (no digest),
 * `'no-key'` (nothing to verify with this run), `'valid'` or `'invalid'`.
 */
export function verifyForPurpose(
  purpose: string,
  body: string,
  digest: string | undefined
): 'valid' | 'missing' | 'invalid' | 'no-key' {
  if (!digest) return 'missing'
  const key = getLoadedKey()
  if (!key) return 'no-key'
  return digestsMatch(hmacHex(purposeKey(key, purpose), body), digest) ? 'valid' : 'invalid'
}

/**
 * Reset cached state — exported for tests only. Production never calls this.
 */
export function _resetForTesting(): void {
  keyLoad = null
  loadedKey = undefined
  legacyKeyLoad = null
  noKeyLoggedOnce = false
  earlyUseLoggedOnce = false
}
