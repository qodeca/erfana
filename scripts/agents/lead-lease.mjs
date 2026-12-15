// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Lead lease (operating model v4, M0, finding G10; Claims item 4, F21).
 *
 * At most one session acts as lead. The lease names its holder and expires
 * `ttl` after its last renewal, so a dead holder frees it on its own.
 *
 *   - acquire:  free, released or expired lease → the caller holds it, with
 *               a new `generation` (a fencing number: a later holder always
 *               has a higher one). A live lease held by someone else refuses.
 *   - renew:    only the named holder. Renewing after expiry is allowed while
 *               the file still names the caller, because then no one else
 *               took it in between.
 *   - transfer: the holder (or the supervisor for it) passes the lease to a
 *               replacement session – a restart after a crash, a full
 *               context or a rate limit. The generation goes up.
 *   - release:  the holder gives it up; the next acquire takes it at once.
 *   - check:    a lead session runs this before each lead action. It fails
 *               once the lease has expired, even if nobody took it, so a
 *               session that lost its supervisor stops acting as lead.
 *
 * Storage (M0): one JSON file in the supervisor's state folder, written
 * under a lock file. Agents run on one Windows machine in M0 (plan section
 * 9, decision 44), so a local file is enough; plan A4's
 * `refs/claims/role-lead`, written by `erfana-ci`, replaces it in M5.
 *
 *   node scripts/agents/lead-lease.mjs <status|check|acquire|renew|release> [--holder <id>] [--dir <folder>]
 *
 * The holder defaults to ERFANA_AGENT_SESSION (the supervisor sets it), the
 * folder to ERFANA_AGENT_LEASE_DIR, then `.local/agents`.
 * Exit 0 = done / holds it; exit 1 = refused; exit 2 = error.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPO_ROOT } from './config.mjs'

export const LEASE_FILE = 'lead-lease.json'
export const DEFAULT_TTL_MS = 10 * 60_000
/** A lock file older than this is left over from a killed process. */
export const LOCK_STALE_MS = 30_000

const iso = (ms) => new Date(ms).toISOString()
const expired = (lease, now) => now >= Date.parse(lease.expiresAt)
const ok = (lease, reason) => ({ ok: true, lease, reason })
const refuse = (lease, reason) => ({ ok: false, lease, reason })
const fresh = (holder, generation, now, ttl) => ({
  holder,
  generation,
  acquiredAt: iso(now),
  renewedAt: iso(now),
  expiresAt: iso(now + ttl),
  released: false,
})

/** Whether `lease` is held by anyone at `now`. */
export function isHeld(lease, now) {
  return Boolean(lease) && !lease.released && !expired(lease, now)
}

const namesHolder = (lease, holder) => Boolean(lease) && !lease.released && lease.holder === holder

export function renew(lease, holder, now, ttl = DEFAULT_TTL_MS) {
  if (!namesHolder(lease, holder)) return refuse(lease, `${holder} does not hold the lead lease (holder: ${lease?.released ? 'none' : (lease?.holder ?? 'none')})`)
  return ok({ ...lease, renewedAt: iso(now), expiresAt: iso(now + ttl) }, `${holder} renewed the lead lease until ${iso(now + ttl)}`)
}

export function acquire(lease, holder, now, ttl = DEFAULT_TTL_MS) {
  if (namesHolder(lease, holder)) return renew(lease, holder, now, ttl)
  if (isHeld(lease, now)) return refuse(lease, `${lease.holder} holds the lead lease until ${lease.expiresAt}`)
  const next = fresh(holder, (lease?.generation ?? 0) + 1, now, ttl)
  return ok(next, `${holder} took the lead lease (generation ${next.generation}) until ${next.expiresAt}`)
}

export function transfer(lease, from, to, now, ttl = DEFAULT_TTL_MS) {
  if (!namesHolder(lease, from)) return refuse(lease, `${from} cannot pass on a lead lease it does not hold`)
  const next = fresh(to, lease.generation + 1, now, ttl)
  return ok(next, `${from} passed the lead lease to ${to} (generation ${next.generation})`)
}

export function release(lease, holder, now) {
  if (!namesHolder(lease, holder)) return refuse(lease, `${holder} does not hold the lead lease; nothing to release`)
  return ok({ ...lease, released: true, releasedAt: iso(now) }, `${holder} released the lead lease`)
}

export function check(lease, holder, now) {
  if (namesHolder(lease, holder) && !expired(lease, now)) return ok(lease, `${holder} holds the lead lease until ${lease.expiresAt}`)
  if (namesHolder(lease, holder)) return refuse(lease, `${holder}'s lead lease expired at ${lease.expiresAt}; stop acting as lead`)
  return refuse(lease, `${holder} does not hold the lead lease; do not act as lead`)
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** Run `fn` while holding `lockPath` (created exclusively). A stale lock is broken. */
export function withLock(lockPath, fn, { waitMs = 2000, staleMs = LOCK_STALE_MS } = {}) {
  const deadline = Date.now() + waitMs
  for (;;) {
    try {
      fs.writeFileSync(lockPath, String(process.pid), { flag: 'wx' })
      break
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
      let age = 0
      try {
        age = Date.now() - fs.statSync(lockPath).mtimeMs
      } catch {
        continue // removed between the two calls; try again at once
      }
      if (age > staleMs) {
        fs.rmSync(lockPath, { force: true })
        continue
      }
      if (Date.now() >= deadline) throw new Error(`the lead lease is locked by another process (${lockPath}); try again`)
      sleepMs(25)
    }
  }
  try {
    return fn()
  } finally {
    fs.rmSync(lockPath, { force: true })
  }
}

/**
 * The lease file in `dir`. Every operation reads, decides and writes under
 * the lock, so two processes cannot both take a free lease.
 */
export function createLeaseStore(dir, { ttlMs = DEFAULT_TTL_MS, now = Date.now, lockWaitMs = 2000 } = {}) {
  const file = path.join(dir, LEASE_FILE)
  const read = () => {
    let text
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch (err) {
      if (err.code === 'ENOENT') return null
      throw err
    }
    try {
      return JSON.parse(text)
    } catch {
      // Never treat an unreadable lease as free: that could make a second lead.
      throw new Error(`${file} is unreadable; fix or delete it by hand once no lead session runs`)
    }
  }
  const write = (lease) => {
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, `${JSON.stringify(lease, null, 2)}\n`)
    fs.renameSync(tmp, file)
  }
  const update = (decide) => {
    fs.mkdirSync(dir, { recursive: true })
    return withLock(
      `${file}.lock`,
      () => {
        const current = read()
        const result = decide(current, now())
        if (result.ok && result.lease !== current) write(result.lease)
        return result
      },
      { waitMs: lockWaitMs },
    )
  }
  return {
    file,
    read,
    acquire: (holder) => update((l, t) => acquire(l, holder, t, ttlMs)),
    renew: (holder) => update((l, t) => renew(l, holder, t, ttlMs)),
    transfer: (from, to) => update((l, t) => transfer(l, from, to, t, ttlMs)),
    release: (holder) => update((l, t) => release(l, holder, t)),
    check: (holder) => check(read(), holder, now()),
  }
}

function describe(lease, now) {
  if (!lease) return 'The lead lease is free (never taken).'
  if (lease.released) return `The lead lease is free (released by ${lease.holder} at ${lease.releasedAt}).`
  if (expired(lease, now)) return `The lead lease is free (${lease.holder}'s lease expired at ${lease.expiresAt}).`
  return `${lease.holder} holds the lead lease (generation ${lease.generation}) until ${lease.expiresAt}.`
}

function parseArgs(argv, env) {
  const opts = { command: argv[0], holder: env.ERFANA_AGENT_SESSION, dir: env.ERFANA_AGENT_LEASE_DIR || path.join(REPO_ROOT, '.local', 'agents') }
  for (let i = 1; i < argv.length; i += 2) {
    if (argv[i] === '--holder') opts.holder = argv[i + 1]
    else if (argv[i] === '--dir') opts.dir = argv[i + 1]
    else throw new Error(`unknown option ${argv[i]}`)
  }
  return opts
}

const USAGE = 'usage: node scripts/agents/lead-lease.mjs <status|check|acquire|renew|release> [--holder <id>] [--dir <folder>]'

/** Run the CLI; returns the exit code. */
export function main(argv = process.argv.slice(2), env = process.env, log = console.log) {
  const opts = parseArgs(argv, env)
  const store = createLeaseStore(opts.dir)
  if (opts.command === 'status') {
    log(describe(store.read(), Date.now()))
    return 0
  }
  if (!['check', 'acquire', 'renew', 'release'].includes(opts.command)) {
    log(USAGE)
    return 2
  }
  if (!opts.holder) {
    log('no holder: pass --holder <id> or run inside a supervised session (ERFANA_AGENT_SESSION)')
    return 2
  }
  const result = store[opts.command](opts.holder)
  log(result.reason)
  return result.ok ? 0 : 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main()
  } catch (err) {
    console.error(`lead lease: ${err.message}`)
    process.exitCode = 2
  }
}
