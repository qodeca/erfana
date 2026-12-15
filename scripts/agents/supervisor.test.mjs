// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { normaliseConfig } from './config.mjs'
import { createLeaseStore } from './lead-lease.mjs'
import { FILES, Supervisor, claimPidFile, dryRun } from './supervisor.mjs'

const T0 = Date.parse('2026-12-15T10:00:00Z')
const MIN = 60_000

/** A fake session program: records how it was started and exits when told. */
function fakeProcesses() {
  let nextPid = 1000
  const started = []
  const stopped = []
  const spawn = (command, args, opts) => {
    let exitCb = null
    const h = {
      pid: nextPid++,
      command,
      args,
      opts,
      out: '',
      tail: () => h.out,
      onExit: (cb) => {
        exitCb = cb
      },
      exit: (code, out = '') => {
        h.out = out
        exitCb(code, null)
      },
    }
    started.push(h)
    return h
  }
  // A stopped fake exits the way a killed process does.
  const stop = (h) => {
    stopped.push(h)
    h.exit(1)
  }
  return { spawn, stop, started, stopped }
}

function makeConfig(dir, overrides = {}) {
  return normaliseConfig(
    {
      level: 0,
      stateDir: dir,
      tickSeconds: 30,
      leaseMinutes: 10,
      session: {
        command: 'claude',
        freshArgs: ['-p', '{prompt}', '--session-id', '{sessionId}'],
        resumeArgs: ['-p', '{prompt}', '--resume', '{sessionId}'],
        resumePrompt: 'Continue from {stateFile}.',
        handoffPrompt: 'Read {stateFile} first.',
      },
      sessions: [
        { id: 'lead', role: 'lead', cwd: dir, prompt: 'Lead, state in {stateFile}.' },
        { id: 'builder-1', role: 'builder', cwd: dir, prompt: 'Build as {slot}.' },
      ],
      restart: { maxCrashes: 2, windowMinutes: 60, backoffSeconds: [10, 60], rateLimitWaitMinutes: 30, idleMinutes: 15 },
      detect: { rateLimited: ['usage limit reached'], contextFull: ['prompt is too long'] },
      fingerprintFiles: [path.join(dir, 'managed-settings.json')],
      ...overrides,
    },
    dir,
  )
}

describe('Supervisor', () => {
  let dir
  let now
  let procs
  let ids
  const make = (overrides) => {
    const config = makeConfig(dir, overrides)
    return new Supervisor({ config, spawn: procs.spawn, stop: procs.stop, now: () => now, newId: () => `id-${String(++ids).padStart(4, '0')}`, env: { PATH: 'x' }, log: () => {} })
  }
  const statePath = (slot) => path.join(dir, 'sessions', slot, 'state.json')
  const writeState = (slot, state) => fs.writeFileSync(statePath(slot), JSON.stringify(state))
  const lease = () => createLeaseStore(dir, { now: () => now }).read()
  const events = () => fs.readFileSync(path.join(dir, FILES.events), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const status = () => JSON.parse(fs.readFileSync(path.join(dir, FILES.status), 'utf8'))
  const startedFor = (slot) => procs.started.filter((h) => h.opts.env.ERFANA_AGENT_SLOT === slot)

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-sup-'))
    fs.writeFileSync(path.join(dir, 'managed-settings.json'), '{}')
    now = T0
    procs = fakeProcesses()
    ids = 0
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('starts the lead with the lead lease and one session per builder slot', () => {
    const sup = make()
    sup.start()
    expect(procs.started).toHaveLength(2)
    const [lead, builder] = procs.started
    expect(lead.command).toBe('claude')
    expect(lead.args).toEqual(['-p', `Lead, state in ${statePath('lead')}.`, '--session-id', 'id-0001'])
    expect(lead.opts.env).toMatchObject({ PATH: 'x', ERFANA_AGENT_ROLE: 'lead', ERFANA_AGENT_STATE: statePath('lead'), ERFANA_AGENT_LEASE_DIR: dir })
    expect(lease()).toMatchObject({ holder: lead.opts.env.ERFANA_AGENT_SESSION, generation: 1 })
    expect(builder.args[1]).toBe('Build as builder-1.')
    expect(status().sessions.map((s) => s.running)).toEqual([true, true])
  })

  it('never starts more builders than the level allows', () => {
    const sessions = ['lead', 'b1', 'b2', 'b3', 'b4'].map((id) => ({ id, role: id === 'lead' ? 'lead' : 'builder', cwd: '.', prompt: 'p' }))
    const sup = make({ sessions })
    sup.start()
    expect(procs.started).toHaveLength(4)
    expect(status().skipped).toEqual([{ id: 'b4', reason: "the level's WIP cap is 3 builders" }])
  })

  it('records the managed-settings fingerprint at every session start and logs a change', () => {
    const sup = make()
    sup.start()
    fs.writeFileSync(path.join(dir, 'managed-settings.json'), '{"changed":true}')
    procs.started[1].exit(1)
    now += 10_000
    sup.tick()
    const lines = fs.readFileSync(path.join(dir, 'fingerprints.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(lines.map((l) => [l.slot, l.changed])).toEqual([['lead', false], ['builder-1', false], ['builder-1', true]])
    expect(events().some((e) => e.type === 'fingerprint-changed')).toBe(true)
  })

  it('renews the lead lease every tick while the lead runs', () => {
    const sup = make()
    sup.start()
    now += 8 * MIN
    sup.tick()
    expect(Date.parse(lease().expiresAt)).toBe(now + 10 * MIN)
  })

  it('restarts a crashed lead from its saved session after the backoff and passes the lease on', () => {
    const sup = make()
    sup.start()
    const first = startedFor('lead')[0]
    first.exit(1)
    sup.tick()
    expect(startedFor('lead')).toHaveLength(1) // still in backoff
    now += 10_000
    sup.tick()
    const second = startedFor('lead')[1]
    expect(second.args).toEqual(['-p', `Continue from ${statePath('lead')}.`, '--resume', 'id-0001'])
    expect(lease()).toMatchObject({ holder: second.opts.env.ERFANA_AGENT_SESSION, generation: 2 })
    expect(second.opts.env.ERFANA_AGENT_SESSION).not.toBe(first.opts.env.ERFANA_AGENT_SESSION)
  })

  it('waits for a rate limit to reset, then resumes; it is not counted as a crash', () => {
    const sup = make()
    sup.start()
    writeState('builder-1', { status: 'rate-limited', retryAt: '2026-12-15T11:00:00Z' })
    startedFor('builder-1')[0].exit(1)
    now = Date.parse('2026-12-15T10:59:00Z')
    sup.tick()
    expect(startedFor('builder-1')).toHaveLength(1)
    now = Date.parse('2026-12-15T11:00:00Z')
    sup.tick()
    expect(startedFor('builder-1')[1].args).toContain('--resume')
    expect(status().sessions[1].crashesInWindow).toBe(0)
  })

  it('starts a fresh session with a hand-over prompt when the context is full', () => {
    const sup = make()
    sup.start()
    writeState('builder-1', { status: 'working', pr: 12, note: 'half done' })
    startedFor('builder-1')[0].exit(1, 'API Error: prompt is too long')
    sup.tick()
    const next = startedFor('builder-1')[1]
    expect(next.args).toEqual(['-p', `Build as builder-1.\n\nRead ${statePath('builder-1')} first.`, '--session-id', expect.not.stringMatching(/^id-0003$/)])
    expect(next.args[3]).not.toBe(startedFor('builder-1')[0].args[3])
  })

  it('wakes a waiting session at its wake time', () => {
    const sup = make()
    sup.start()
    writeState('builder-1', { status: 'waiting', wakeAt: '2026-12-15T10:20:00Z' })
    startedFor('builder-1')[0].exit(0)
    now = Date.parse('2026-12-15T10:19:59Z')
    sup.tick()
    expect(startedFor('builder-1')).toHaveLength(1)
    now = Date.parse('2026-12-15T10:20:00Z')
    sup.tick()
    expect(startedFor('builder-1')).toHaveLength(2)
  })

  it('gives up on a crash loop, releases the lead lease and hands the PR to the lead', () => {
    const sup = make()
    sup.start()
    writeState('lead', { status: 'working', pr: 77, safetySystem: true })
    for (let i = 0; i < 3; i++) {
      startedFor('lead').at(-1).exit(1)
      now += 2 * MIN
      sup.tick()
    }
    expect(startedFor('lead')).toHaveLength(3)
    expect(lease()).toMatchObject({ released: true })
    const s = status()
    expect(s.sessions[0]).toMatchObject({ gaveUp: true, running: false, next: null })
    expect(s.orphanedClaims).toEqual([expect.objectContaining({ slot: 'lead', pr: 77, safetySystem: true })])
  })

  it('stops the lead when another session took its lease, then waits for the lease', () => {
    const sup = make()
    sup.start()
    const lead = startedFor('lead')[0]
    // The supervisor stalled past the lease (machine asleep) and someone else took it.
    now += 11 * MIN
    createLeaseStore(dir, { now: () => now }).acquire('manual/x')
    sup.tick()
    expect(procs.stopped).toEqual([lead])
    expect(startedFor('lead')).toHaveLength(1)
    now += 30_000
    sup.tick()
    expect(startedFor('lead')).toHaveLength(1)
    expect(status().sessions[0].lastReason).toMatch(/waiting for the lead lease: manual\/x holds/)
    createLeaseStore(dir, { now: () => now }).release('manual/x')
    now += 30_000
    sup.tick()
    expect(startedFor('lead')).toHaveLength(2)
  })

  it('on a stop request stops only its own sessions, releases the lease and starts nothing more', () => {
    const sup = make()
    sup.start()
    fs.writeFileSync(path.join(dir, FILES.stop), 'now')
    sup.tick()
    expect(procs.stopped).toEqual(procs.started)
    expect(lease().released).toBe(true)
    expect(fs.existsSync(path.join(dir, FILES.stop))).toBe(false)
    now += 60 * MIN
    sup.tick()
    expect(procs.started).toHaveLength(2)
    expect(status()).toMatchObject({ stopped: true })
  })

  it('treats a program that cannot start as a crash', () => {
    const sup = new Supervisor({
      config: makeConfig(dir),
      spawn: () => {
        throw new Error('spawn claude ENOENT')
      },
      stop: procs.stop,
      now: () => now,
      newId: () => `id-${++ids}`,
      log: () => {},
    })
    sup.start()
    expect(status().sessions[1]).toMatchObject({ running: false, lastEnding: 'crash', crashesInWindow: 1 })
    expect(events().some((e) => e.type === 'session-start-failed')).toBe(true)
  })

  it('warns when two sessions say they hold the safety-system claim', () => {
    const sessions = [
      { id: 'builder-1', role: 'builder', cwd: '.', prompt: 'p' },
      { id: 'builder-2', role: 'builder', cwd: '.', prompt: 'p' },
    ]
    const sup = make({ sessions })
    sup.start()
    writeState('builder-1', { status: 'working', pr: 5, safetySystem: true })
    writeState('builder-2', { status: 'working', pr: 4, safetySystem: true })
    sup.tick()
    expect(status().warnings[0]).toMatch(/#4, #5; only one tier-3 PR may be open/)
    writeState('builder-2', { status: 'working', pr: 4, safetySystem: false })
    sup.tick()
    expect(status().warnings).toEqual([])
  })
})

describe('claimPidFile', () => {
  it('refuses while another live supervisor owns the folder and takes over a dead one', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-pid-'))
    try {
      const file = path.join(dir, FILES.pid)
      claimPidFile(file, () => true, 111)
      expect(() => claimPidFile(file, () => true, 222)).toThrow(/already runs as PID 111/)
      claimPidFile(file, () => false, 222)
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).pid).toBe(222)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('dryRun', () => {
  it('prints the planned sessions and writes nothing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-dry-'))
    try {
      const stateDir = path.join(dir, 'state')
      const lines = []
      dryRun(makeConfig(stateDir), (l) => lines.push(l))
      expect(lines[0]).toMatch(/^Level 0: one lead plus at most 3 builders/)
      expect(lines.some((l) => l.startsWith('would start lead (lead)'))).toBe(true)
      expect(lines.at(-1)).toMatch(/fingerprint .*managed-settings\.json: missing/)
      expect(fs.existsSync(stateDir)).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
