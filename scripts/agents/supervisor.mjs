// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Agent supervisor, first version (operating model v4, M0, finding G9;
 * section 11 "Agent runtime"). A small program, not an AI session. It runs in
 * the agents' Windows user and:
 *
 *   - starts one session per configured slot – one lead plus builders up to
 *     the autonomy level's WIP cap (section 13);
 *   - gives the lead slot the lead lease (lead-lease.mjs) before it starts,
 *     renews it every tick while the lead runs, and stops the lead if the
 *     lease is lost;
 *   - records the managed-settings fingerprint at every session start
 *     (fingerprint.mjs);
 *   - restarts a session that crashed, ran out of context or hit a rate limit,
 *     from its saved state (session-policy.mjs);
 *   - passes a dead lead's lease to its replacement, or releases it when the
 *     slot gives up; a builder that gives up leaves its PR in the status file
 *     as an orphaned claim for the lead;
 *   - warns when two of its sessions both say they hold the safety-system
 *     claim. The claim itself is decided by CI (scripts/safety/safety-claim.mjs).
 *
 * It stops only processes it started, by their PID (project rule).
 *
 *   node scripts/agents/supervisor.mjs start [--config <file>] [--dry-run]
 *   node scripts/agents/supervisor.mjs stop|status [--config <file>]
 *
 * How-to: docs/testing/agent-supervisor.md.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { clearInterval, setInterval } from 'node:timers'
import { pathToFileURL } from 'node:url'
import { DEFAULT_CONFIG, LEVEL_CAPS, fillArgs, loadConfig } from './config.mjs'
import { FINGERPRINT_LOG, fingerprint, recordFingerprints } from './fingerprint.mjs'
import { createLeaseStore } from './lead-lease.mjs'
import { isAlive, spawnSession, stopSession } from './process.mjs'
import { classifyEnd, nextStart, planSlots } from './session-policy.mjs'

export const FILES = { status: 'supervisor-status.json', pid: 'supervisor.pid', stop: 'stop-request', events: 'events.jsonl' }

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null // missing or half-written: treated as "no saved state"
  }
}

export class Supervisor {
  /**
   * @param {object} deps
   * @param {object} deps.config normalised config (config.mjs)
   * @param {Function} [deps.spawn] (command, args, { cwd, env, logPath }) => handle with pid, tail(), onExit(cb)
   * @param {Function} [deps.stop] (handle) => void – stops a handle this supervisor got from `spawn`
   * @param {Function} [deps.now] clock in ms
   * @param {Function} [deps.newId] UUID source
   */
  constructor({ config, spawn = spawnSession, stop = stopSession, now = Date.now, newId = randomUUID, env = process.env, log = console.log }) {
    Object.assign(this, { config, spawn, stopProcess: stop, now, newId, env, log })
    this.dir = config.stateDir
    this.tickMs = config.tickSeconds * 1000
    this.cap = LEVEL_CAPS[config.level]
    this.lease = createLeaseStore(this.dir, { ttlMs: config.leaseMinutes * 60_000, now })
    const { run, skipped } = planSlots(config.sessions, this.cap)
    this.skipped = skipped
    this.slots = run.map((slot) => ({ slot, handle: null, sessionId: null, holder: null, action: 'fresh', nextAt: 0, crashes: [], gaveUp: false, killedFor: null, lastEnding: null, lastReason: null, startedAt: null }))
    this.orphaned = []
    this.warnings = []
    this.stopped = false
  }

  file(name) {
    return path.join(this.dir, name)
  }

  sessionPath(rt, name) {
    return path.join(this.dir, 'sessions', rt.slot.id, name)
  }

  event(type, data = {}) {
    const entry = { at: new Date(this.now()).toISOString(), type, ...data }
    fs.appendFileSync(this.file(FILES.events), `${JSON.stringify(entry)}\n`)
    this.log(`[supervisor] ${type}${data.slot ? ` ${data.slot}` : ''}${data.reason ? `: ${data.reason}` : ''}`)
  }

  start() {
    fs.mkdirSync(this.dir, { recursive: true })
    for (const s of this.skipped) this.event('slot-skipped', { slot: s.id, reason: s.reason })
    this.tick()
  }

  tick() {
    if (this.stopped) return
    if (fs.existsSync(this.file(FILES.stop))) {
      fs.rmSync(this.file(FILES.stop), { force: true })
      this.shutdown('stop requested')
      return
    }
    this.renewLead()
    const now = this.now()
    for (const rt of this.slots) {
      if (!rt.handle && !rt.gaveUp && rt.action !== 'none' && rt.nextAt <= now) this.startSlot(rt)
    }
    this.checkSafetyClaims()
    this.writeStatus()
  }

  renewLead() {
    const rt = this.slots.find((r) => r.slot.role === 'lead' && r.handle && !r.killedFor)
    if (!rt) return
    const r = this.lease.renew(rt.holder)
    if (r.ok) return
    this.event('lease-lost', { slot: rt.slot.id, reason: r.reason })
    rt.killedFor = 'lease-lost'
    rt.holder = null // it no longer holds anything to pass on
    this.stopProcess(rt.handle)
  }

  /** Take the lead lease for `holder`, passing it on from the slot's previous run when that run still holds it. */
  takeLease(rt, holder) {
    if (rt.holder) {
      const passed = this.lease.transfer(rt.holder, holder)
      if (passed.ok) return passed
    }
    return this.lease.acquire(holder)
  }

  startSlot(rt) {
    const { slot } = rt
    const { session } = this.config
    const resume = rt.action === 'resume' && rt.sessionId
    const sessionId = resume ? rt.sessionId : this.newId()
    const holder = `${slot.id}/${this.newId().slice(0, 8)}`
    if (slot.role === 'lead') {
      const r = this.takeLease(rt, holder)
      if (!r.ok) {
        rt.lastReason = `waiting for the lead lease: ${r.reason}`
        rt.nextAt = this.now() + this.tickMs
        return
      }
      this.event('lease-taken', { slot: slot.id, holder, reason: r.reason })
    }
    rt.holder = holder
    fs.mkdirSync(this.sessionPath(rt, ''), { recursive: true })
    const stateFile = this.sessionPath(rt, 'state.json')
    const values = { sessionId, stateFile, role: slot.role, slot: slot.id }
    // A fresh session after an earlier one in this slot is told where that one left off.
    const text = resume ? session.resumePrompt : fs.existsSync(stateFile) ? `${slot.prompt}\n\n${session.handoffPrompt}` : slot.prompt
    const [prompt] = fillArgs([text], values)
    const args = fillArgs(resume ? session.resumeArgs : session.freshArgs, { ...values, prompt })
    this.recordFingerprints(slot.id, sessionId)
    const env = {
      ...this.env,
      ERFANA_AGENT_ROLE: slot.role,
      ERFANA_AGENT_SLOT: slot.id,
      ERFANA_AGENT_SESSION: holder,
      ERFANA_AGENT_STATE: stateFile,
      ERFANA_AGENT_LEASE_DIR: this.dir,
      ERFANA_AGENT_STATUS: this.file(FILES.status),
    }
    Object.assign(rt, { sessionId, startedAt: this.now(), killedFor: null })
    let handle
    try {
      handle = this.spawn(session.command, args, { cwd: slot.cwd, env, logPath: this.sessionPath(rt, 'output.log') })
    } catch (err) {
      this.event('session-start-failed', { slot: slot.id, reason: err.message })
      this.endRun(rt, -1, err.message)
      return
    }
    rt.handle = handle
    this.event('session-started', { slot: slot.id, role: slot.role, sessionId, holder, pid: handle.pid, mode: resume ? 'resume' : 'fresh' })
    handle.onExit((code) => {
      if (rt.handle !== handle) return
      rt.handle = null
      this.endRun(rt, code, handle.tail?.() ?? '')
    })
  }

  recordFingerprints(slot, sessionId) {
    try {
      const records = recordFingerprints({ files: this.config.fingerprintFiles, logPath: this.file(FINGERPRINT_LOG), slot, sessionId, now: this.now() })
      const changed = records.filter((r) => r.changed).map((r) => r.file)
      if (changed.length) this.event('fingerprint-changed', { slot, reason: changed.join(', ') })
    } catch (err) {
      // The record is a deterrent (plan section 5); failing to write it must not stop the team.
      this.event('fingerprint-failed', { slot, reason: err.message })
    }
  }

  endRun(rt, code, tail) {
    const state = readJson(this.sessionPath(rt, 'state.json'))
    const ending = classifyEnd({ code, killedFor: rt.killedFor, state, tail, detect: this.config.detect })
    const next = nextStart(ending, state, rt.crashes, this.now(), this.config.restart, this.tickMs)
    Object.assign(rt, { crashes: next.crashes, action: next.action, nextAt: next.at, lastEnding: ending, lastReason: next.reason, killedFor: null })
    this.event('session-ended', { slot: rt.slot.id, code, ending, reason: next.reason })
    if (next.action === 'give-up') {
      rt.gaveUp = true
      this.releaseClaims(rt, state, next.reason)
    }
    if (!this.stopped) this.writeStatus()
  }

  /** A slot that will not run again gives up its lease; its PR goes to the lead as an orphaned claim. */
  releaseClaims(rt, state, why) {
    if (rt.slot.role === 'lead' && rt.holder) {
      const r = this.lease.release(rt.holder)
      this.event('lease-released', { slot: rt.slot.id, reason: r.reason })
    }
    rt.holder = null
    if (Number.isInteger(state?.pr)) {
      this.orphaned.push({ slot: rt.slot.id, pr: state.pr, safetySystem: state.safetySystem === true, at: new Date(this.now()).toISOString(), why })
      this.event('claim-orphaned', { slot: rt.slot.id, reason: `#${state.pr} has no session; the lead must take it over or close it` })
    }
  }

  checkSafetyClaims() {
    const prs = [...new Set(this.slots.map((rt) => readJson(this.sessionPath(rt, 'state.json'))).filter((s) => s?.safetySystem === true && Number.isInteger(s.pr)).map((s) => s.pr))].sort((a, b) => a - b)
    const warning = prs.length > 1 ? `sessions say they hold the safety-system claim for ${prs.map((n) => `#${n}`).join(', ')}; only one tier-3 PR may be open – CI passes only the oldest` : null
    if (warning && !this.warnings.includes(warning)) this.event('safety-claim-clash', { reason: warning })
    this.warnings = warning ? [warning] : []
  }

  shutdown(reason) {
    if (this.stopped) return
    this.stopped = true
    this.event('supervisor-stopping', { reason })
    for (const rt of this.slots) {
      rt.action = 'none'
      if (rt.handle) {
        rt.killedFor = 'stopped'
        this.stopProcess(rt.handle)
      }
      if (rt.slot.role === 'lead' && rt.holder) {
        const r = this.lease.release(rt.holder)
        this.event('lease-released', { slot: rt.slot.id, reason: r.reason })
        rt.holder = null
      }
    }
    this.writeStatus()
  }

  snapshot() {
    const iso = (ms) => (ms ? new Date(ms).toISOString() : null)
    const now = this.now()
    return {
      pid: process.pid,
      updatedAt: iso(now),
      stopped: this.stopped,
      level: this.config.level,
      builderCap: this.cap,
      lease: this.lease.read(),
      sessions: this.slots.map((rt) => ({
        id: rt.slot.id,
        role: rt.slot.role,
        running: Boolean(rt.handle),
        pid: rt.handle?.pid ?? null,
        sessionId: rt.sessionId,
        holder: rt.holder,
        startedAt: iso(rt.startedAt),
        lastEnding: rt.lastEnding,
        lastReason: rt.lastReason,
        next: rt.handle || rt.gaveUp || rt.action === 'none' ? null : { action: rt.action, at: iso(rt.nextAt) },
        crashesInWindow: rt.crashes.length,
        gaveUp: rt.gaveUp,
      })),
      skipped: this.skipped,
      orphanedClaims: this.orphaned,
      warnings: this.warnings,
    }
  }

  writeStatus() {
    const file = this.file(FILES.status)
    fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(this.snapshot(), null, 2)}\n`)
    fs.renameSync(`${file}.tmp`, file)
  }
}

/** Refuse to start when another supervisor with a live PID owns the state folder; otherwise write ours. */
export function claimPidFile(file, alive = isAlive, pid = process.pid) {
  const other = readJson(file)?.pid
  if (Number.isInteger(other) && other !== pid && alive(other)) {
    throw new Error(`a supervisor already runs as PID ${other} (${file}); stop it first`)
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify({ pid, startedAt: new Date().toISOString() })}\n`)
}

/** Print what `start` would do, without starting, writing or recording anything. */
export function dryRun(config, log = console.log) {
  const cap = LEVEL_CAPS[config.level]
  const { run, skipped } = planSlots(config.sessions, cap)
  log(`Level ${config.level}: one lead plus at most ${cap} builders. State folder: ${config.stateDir}`)
  for (const s of run) {
    const values = { sessionId: '<new-uuid>', stateFile: path.join(config.stateDir, 'sessions', s.id, 'state.json'), role: s.role, slot: s.id }
    const [prompt] = fillArgs([s.prompt], values)
    log(`would start ${s.id} (${s.role}) in ${s.cwd}: ${config.session.command} ${fillArgs(config.session.freshArgs, { ...values, prompt }).map((a) => JSON.stringify(a)).join(' ')}`)
  }
  for (const s of skipped) log(`would skip ${s.id}: ${s.reason}`)
  for (const f of config.fingerprintFiles) {
    const fp = fingerprint(f)
    log(`fingerprint ${f}: ${fp.sha256 ?? fp.error}`)
  }
}

function printStatus(config, log) {
  const status = readJson(path.join(config.stateDir, FILES.status))
  const pid = readJson(path.join(config.stateDir, FILES.pid))?.pid
  if (!status) return log('No supervisor status yet – it has not run with this state folder.')
  const running = Number.isInteger(pid) && isAlive(pid) && !status.stopped
  log(`Supervisor: ${running ? `running as PID ${pid}` : 'not running'}; last update ${status.updatedAt}`)
  log(`Lead lease: ${status.lease && !status.lease.released ? `${status.lease.holder} until ${status.lease.expiresAt}` : 'free'}`)
  for (const s of status.sessions) {
    const state = s.running ? `running (PID ${s.pid})` : s.gaveUp ? 'gave up' : s.next ? `${s.next.action} at ${s.next.at}` : 'stopped'
    log(`  ${s.id} (${s.role}): ${state}${s.lastReason ? ` – ${s.lastReason}` : ''}`)
  }
  for (const o of status.orphanedClaims) log(`  orphaned: #${o.pr} from ${o.slot}${o.safetySystem ? ' (safety system)' : ''}`)
  for (const w of status.warnings) log(`  warning: ${w}`)
}

function runForever(config) {
  const pidFile = path.join(config.stateDir, FILES.pid)
  claimPidFile(pidFile)
  const sup = new Supervisor({ config })
  const timer = setInterval(() => {
    sup.tick()
    if (sup.stopped) finish()
  }, sup.tickMs)
  function finish() {
    clearInterval(timer)
    fs.rmSync(pidFile, { force: true })
  }
  const onSignal = () => {
    sup.shutdown('signal')
    finish()
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  sup.start()
}

export function main(argv = process.argv.slice(2), log = console.log) {
  const [command, ...rest] = argv
  const at = rest.indexOf('--config')
  const config = loadConfig(at >= 0 ? rest[at + 1] : DEFAULT_CONFIG)
  if (command === 'start' && rest.includes('--dry-run')) dryRun(config, log)
  else if (command === 'start') runForever(config)
  else if (command === 'stop') {
    fs.mkdirSync(config.stateDir, { recursive: true })
    fs.writeFileSync(path.join(config.stateDir, FILES.stop), new Date().toISOString())
    log(`Stop requested; the supervisor stops its sessions within ${config.tickSeconds} s.`)
  } else if (command === 'status') printStatus(config, log)
  else {
    log('usage: node scripts/agents/supervisor.mjs <start [--dry-run]|stop|status> [--config <file>]')
    return 2
  }
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main()
  } catch (err) {
    console.error(`supervisor: ${err.message}`)
    process.exitCode = 2
  }
}
