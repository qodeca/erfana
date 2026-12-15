// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LEASE_FILE, acquire, check, createLeaseStore, isHeld, main, release, renew, transfer, withLock } from './lead-lease.mjs'

const T0 = Date.parse('2026-12-15T10:00:00Z')
const TTL = 10 * 60_000
const MIN = 60_000

describe('lease decisions', () => {
  it('a free lease is taken with generation 1', () => {
    const r = acquire(null, 'lead/a', T0, TTL)
    expect(r.ok).toBe(true)
    expect(r.lease).toMatchObject({ holder: 'lead/a', generation: 1, released: false, expiresAt: '2026-12-15T10:10:00.000Z' })
  })

  it('a live lease held by another session refuses, naming the holder', () => {
    const { lease } = acquire(null, 'lead/a', T0, TTL)
    const r = acquire(lease, 'lead/b', T0 + 5 * MIN, TTL)
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/lead\/a holds the lead lease until/)
  })

  it('a dead holder frees the lease once it expires; the taker gets a higher generation', () => {
    const { lease } = acquire(null, 'lead/a', T0, TTL)
    expect(isHeld(lease, T0 + TTL - 1)).toBe(true)
    expect(isHeld(lease, T0 + TTL)).toBe(false)
    const r = acquire(lease, 'lead/b', T0 + TTL, TTL)
    expect(r).toMatchObject({ ok: true, lease: { holder: 'lead/b', generation: 2 } })
  })

  it('renewing extends the lease; only the holder may renew', () => {
    const { lease } = acquire(null, 'lead/a', T0, TTL)
    expect(renew(lease, 'lead/a', T0 + 5 * MIN, TTL).lease.expiresAt).toBe('2026-12-15T10:15:00.000Z')
    expect(renew(lease, 'lead/b', T0 + 5 * MIN, TTL).ok).toBe(false)
    // Acquiring again as the holder is a renewal, not a new generation.
    expect(acquire(lease, 'lead/a', T0 + MIN, TTL).lease.generation).toBe(1)
  })

  it('the holder may renew after expiry only while nobody else took the lease', () => {
    const { lease } = acquire(null, 'lead/a', T0, TTL)
    expect(renew(lease, 'lead/a', T0 + 20 * MIN, TTL).ok).toBe(true)
    const taken = acquire(lease, 'lead/b', T0 + 20 * MIN, TTL).lease
    expect(renew(taken, 'lead/a', T0 + 21 * MIN, TTL).ok).toBe(false)
  })

  it('check fails after expiry even if nobody took the lease, so a stale lead stops acting', () => {
    const { lease } = acquire(null, 'lead/a', T0, TTL)
    expect(check(lease, 'lead/a', T0 + MIN).ok).toBe(true)
    expect(check(lease, 'lead/a', T0 + TTL).reason).toMatch(/expired .* stop acting as lead/)
    expect(check(lease, 'lead/b', T0 + MIN).ok).toBe(false)
    expect(check(null, 'lead/a', T0).ok).toBe(false)
  })

  it('transfer hands the lease to a replacement and fences the old holder out', () => {
    const { lease } = acquire(null, 'lead/a', T0, TTL)
    const r = transfer(lease, 'lead/a', 'lead/b', T0 + 20 * MIN, TTL)
    expect(r.lease).toMatchObject({ holder: 'lead/b', generation: 2 })
    expect(check(r.lease, 'lead/a', T0 + 20 * MIN).ok).toBe(false)
    expect(transfer(r.lease, 'lead/a', 'lead/c', T0, TTL).ok).toBe(false)
  })

  it('release frees the lease at once; a stranger cannot release it', () => {
    const { lease } = acquire(null, 'lead/a', T0, TTL)
    expect(release(lease, 'lead/b', T0).ok).toBe(false)
    const freed = release(lease, 'lead/a', T0).lease
    expect(isHeld(freed, T0)).toBe(false)
    expect(acquire(freed, 'lead/b', T0, TTL).lease.generation).toBe(2)
    expect(transfer(freed, 'lead/a', 'lead/c', T0, TTL).ok).toBe(false)
  })
})

describe('lease file', () => {
  let dir
  let now
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-lease-'))
    now = T0
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('persists acquire, renew and release across store instances', () => {
    const a = createLeaseStore(dir, { ttlMs: TTL, now: () => now })
    expect(a.acquire('lead/a').ok).toBe(true)
    const b = createLeaseStore(dir, { ttlMs: TTL, now: () => now })
    expect(b.acquire('lead/b').ok).toBe(false)
    now += TTL
    expect(b.acquire('lead/b').ok).toBe(true)
    expect(a.check('lead/a').ok).toBe(false)
    expect(b.release('lead/b').ok).toBe(true)
    expect(a.read()).toMatchObject({ holder: 'lead/b', released: true })
  })

  it('refuses to treat a corrupt lease file as free', () => {
    fs.writeFileSync(path.join(dir, LEASE_FILE), '{ not json')
    const store = createLeaseStore(dir, { now: () => now })
    expect(() => store.acquire('lead/a')).toThrow(/unreadable/)
  })

  it('waits for a live lock and fails when it does not clear', () => {
    const lock = path.join(dir, 'x.lock')
    fs.writeFileSync(lock, '1')
    expect(() => withLock(lock, () => 1, { waitMs: 50 })).toThrow(/locked by another process/)
    expect(fs.existsSync(lock)).toBe(true)
  })

  it('breaks a stale lock left by a killed process and removes its own lock', () => {
    const lock = path.join(dir, 'x.lock')
    fs.writeFileSync(lock, '1')
    const old = new Date(Date.now() - 60_000)
    fs.utimesSync(lock, old, old)
    expect(withLock(lock, () => 42, { waitMs: 50 })).toBe(42)
    expect(fs.existsSync(lock)).toBe(false)
  })
})

describe('lead-lease CLI', () => {
  let dir
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-lease-cli-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('takes the holder from ERFANA_AGENT_SESSION and reports refusals with exit 1', () => {
    const lines = []
    const log = (l) => lines.push(l)
    expect(main(['acquire', '--dir', dir], { ERFANA_AGENT_SESSION: 'lead/a' }, log)).toBe(0)
    expect(main(['check', '--dir', dir], { ERFANA_AGENT_SESSION: 'lead/a' }, log)).toBe(0)
    expect(main(['acquire', '--dir', dir, '--holder', 'lead/b'], {}, log)).toBe(1)
    expect(main(['status', '--dir', dir], {}, log)).toBe(0)
    expect(lines.at(-1)).toMatch(/^lead\/a holds the lead lease \(generation 1\)/)
  })

  it('needs a holder and a known command', () => {
    const log = () => {}
    expect(main(['check', '--dir', dir], {}, log)).toBe(2)
    expect(main(['steal', '--dir', dir], { ERFANA_AGENT_SESSION: 'x' }, log)).toBe(2)
    expect(() => main(['check', '--bogus', 'x'], {}, log)).toThrow(/unknown option/)
  })
})
