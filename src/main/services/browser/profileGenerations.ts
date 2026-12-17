// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Generation counters of a project's signed profile files (spec 025, ADR 0009
 * decision 6).
 *
 * A signed file in `profile/Erfana/` carries the generation it was written
 * with, inside its HMAC. The generations per kind live at home, in
 * `~/.erfana/browser-profiles/<sha-256 of the canonical path>.generations.json`
 * (next to the marker's home copy), which neither the agent's project scripts
 * nor a cloned repository reach through the project folder. A file whose
 * generation is older than the file in force – an older signed copy put back
 * – is refused by its reader, so a revoked decision cannot be restored by
 * replay.
 *
 * - **Fail closed.** A missing or malformed home record reads as empty: every
 *   existing signed file of the project is then refused, and the next write
 *   starts the kind again at 1.
 * - **Epoch.** Each record carries a random epoch, made when the record is
 *   (re)created and signed into every file with the generation. Deleting the
 *   record restarts the counters at 1, but under a new epoch, so an old
 *   generation-1 file put back still does not verify (security review S3).
 * - **Serialised per record.** Every read and write of one home file runs in
 *   order, across all the stores of the project, so a generation is never
 *   handed out twice under concurrent writes.
 * - **Two numbers per kind** (record version 2, owner decision 72): the
 *   *committed* generation – the one of the file last known on disk – and the
 *   *reserved* one – the highest ever signed. A generation is reserved before
 *   it is signed and never handed out again, so two different files never
 *   share one. {@link ProfileGenerations.admit} trusts only those two: the
 *   file in force, or the last write signed (one that landed but whose commit
 *   did not, which it then commits). A lost write in between, put back later,
 *   is refused, and nothing below the committed generation ever comes back.
 * - **Order of a write** is the writer's choice (`site/signedProfileFile.ts`):
 *   {@link ProfileGenerations.reserve}, land the file, then
 *   {@link ProfileGenerations.commit} keeps the old file in force when the
 *   file never lands – and `reserve` falls back to committing at once when
 *   the record moved since the writer looked; {@link ProfileGenerations.next}
 *   commits in the same record write as it reserves, so from then on the old
 *   file is refused whether or not the new one lands.
 * - **Version 1** records (one number per kind) read as committed = reserved.
 *   A build that knows only version 1 reads a version 2 record as malformed:
 *   it restarts under a new epoch, so it can never hand out a reserved
 *   generation again.
 * - **Never through a link.** The record is read only when its name is a
 *   plain file, and replaced by a rename (`atomicReplaceJSON`), never written
 *   in place: a link at the name fails every read and write (fail closed).
 * - Never logs a path.
 */
import { randomBytes } from 'node:crypto'
import { lstat, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'
import { atomicReplaceJSON } from '../../utils/atomicWrite'
import { redactedLogError } from '../../utils/redactUserInput'
import { logger } from '../LoggingService'
import { homeMarkerPath } from './browserProfileMarker'

/** 2 added `reserved`; 1 is still read. */
const RECORD_VERSION = 2
/** A record holds a few counters; anything far larger is not ours. */
const RECORD_MAX_BYTES = 16 * 1024
/** A kind is a signing purpose such as `browser-certificate-trust`. */
const KIND_PATTERN = /^[a-z][a-z0-9-]{0,63}$/
const MARKER_SUFFIX = '.json'
const GENERATIONS_SUFFIX = '.generations.json'

const EPOCH_PATTERN = /^[0-9a-f]{32}$/

const GenerationMap = z.record(z.string().regex(KIND_PATTERN), z.number().int().positive().max(Number.MAX_SAFE_INTEGER))

const RecordSchema = z.union([
  z.object({ version: z.literal(1), project: z.string().min(1), epoch: z.string().regex(EPOCH_PATTERN), generations: GenerationMap }).strict(),
  z
    .object({
      version: z.literal(RECORD_VERSION),
      project: z.string().min(1),
      epoch: z.string().regex(EPOCH_PATTERN),
      generations: GenerationMap,
      reserved: GenerationMap
    })
    .strict()
])

type Generations = Record<string, number>

/** A readable record's contents; a missing or malformed record has no epoch. */
interface RecordState {
  readonly epoch: string | null
  /** Per kind, the generation of the file last known on disk. */
  readonly generations: Generations
  /** Per kind, the highest generation ever signed; never below the committed one. */
  readonly reserved: Generations
}

const EMPTY: RecordState = { epoch: null, generations: {}, reserved: {} }

/** The current generation of each signed file kind of one project. */
export interface ProfileGenerations {
  /** The committed generation of `kind` (the file last known on disk), or `undefined` when none is recorded (or the record is unreadable). Never rejects. */
  current(kind: string): Promise<number | undefined>
  /**
   * Reserve the next generation of `kind` **and** commit it, in one record
   * write, before resolving with it: the file in force is refused from then
   * on, whether or not a file with the new generation ever lands.
   *
   * @throws TypeError when `kind` is not a signing purpose name
   * @throws the file-system error when the home record cannot be read (other
   *   than missing) or written
   */
  next(kind: string): Promise<number>
  /** {@link next}, resolving with the whole reservation (its epoch included). */
  advance(kind: string): Promise<Reservation>
  /**
   * Reserve the next generation of `kind`, never handed out again. Without
   * `expect`, or while the kind's record is still what `expect` names, it is
   * reserved only: the file in force stays trusted until {@link commit} (or a
   * read that {@link admit}s the new file). Otherwise – the record moved since
   * the caller looked – it is also committed, in the same record write, as
   * {@link next} does. Deciding inside the one queued step means no read can
   * commit another file between the caller's check and the reservation.
   *
   * @param expect the generation the caller found in force with the epoch it
   *   was signed under (a re-created record may reach the same generation
   *   again, holding another list), or `committed: null` for "nothing": no
   *   generation of the kind committed or reserved
   * @throws as {@link next}
   */
  reserve(kind: string, expect?: Expectation): Promise<Reservation>
  /**
   * Record that the file of `kind` signed with `generation` is on disk: it
   * becomes the committed generation only while it is still the last one
   * reserved. A late commit of an older reservation (a newer save reserved
   * since) changes nothing, so it can never make an older list trusted.
   *
   * @throws TypeError for a bad kind; RangeError when `generation` was never
   *   reserved; an Error when the record is gone (the file was signed under
   *   its epoch and no longer verifies); the file-system error of a failed
   *   read or write
   */
  commit(kind: string, generation: number): Promise<void>
  /**
   * Whether a verified file of `kind` signed with `generation` is trusted: it
   * is the committed generation, or the last one reserved – which is then
   * committed before resolving, so nothing older is trusted again.
   *
   * @throws TypeError for a bad kind; the file-system error of a failed read
   *   or of the commit's write (the caller then trusts nothing)
   */
  admit(kind: string, generation: number): Promise<boolean>
  /**
   * The record's epoch, signed into every file with its generation; `undefined`
   * before the first write (or when the record is unreadable). Never rejects.
   */
  epoch(): Promise<string | undefined>
}

/**
 * A reserved generation, whether it was committed in the same step, and the
 * epoch of that record write – the one to sign with.
 */
export interface Reservation {
  readonly generation: number
  readonly committed: boolean
  readonly epoch: string
}

/** What a caller found in force: a generation under an epoch, or nothing on record. */
export type Expectation =
  | { readonly committed: number; readonly epoch: string }
  | { readonly committed: null }

/** Whether `state` still holds what the caller expected of `kind`. */
function unchanged(state: RecordState, kind: string, expect: Expectation): boolean {
  if (expect.committed === null) return state.generations[kind] === undefined && state.reserved[kind] === undefined
  return state.epoch === expect.epoch && state.generations[kind] === expect.committed
}

/** `~/.erfana/browser-profiles/<sha-256 hex of the canonical path>.generations.json`. */
export function homeGenerationsPath(homeDir: string, canonical: string): string {
  const marker = homeMarkerPath(homeDir, canonical)
  return `${marker.slice(0, -MARKER_SUFFIX.length)}${GENERATIONS_SUFFIX}`
}

/** Tails of the pending operations, per home record path. */
const queues = new Map<string, Promise<void>>()

/** Run `task` after every earlier task on `path`, whether they failed or not. */
function serialised<T>(path: string, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(path) ?? Promise.resolve()).then(task)
  const tail = run.then(
    () => undefined,
    () => undefined
  )
  queues.set(path, tail)
  void tail.then(() => {
    if (queues.get(path) === tail) queues.delete(path)
  })
  return run
}

/** The generations of `canonical` at home `homeDir`. */
export function profileGenerations(homeDir: string, canonical: string): ProfileGenerations {
  const path = homeGenerationsPath(homeDir, canonical)
  const checked = <T>(kind: string, task: () => Promise<T>): Promise<T> =>
    KIND_PATTERN.test(kind) ? serialised(path, task) : Promise.reject(new TypeError('Not a profile file kind'))
  const take = (kind: string, commitUnless: (state: RecordState) => boolean): Promise<Reservation> =>
    checked(kind, async () => {
      const state = await readRecord(path, canonical)
      const alsoCommit = !commitUnless(state)
      const generation = (state.reserved[kind] ?? 0) + 1
      // A new record gets a new epoch: files signed under the last one never verify again.
      const epoch = state.epoch ?? randomBytes(16).toString('hex')
      await writeRecord(path, canonical, {
        epoch,
        generations: alsoCommit ? { ...state.generations, [kind]: generation } : state.generations,
        reserved: { ...state.reserved, [kind]: generation }
      })
      return { generation, committed: alsoCommit, epoch }
    })
  return {
    current: (kind) =>
      serialised(path, async () => {
        try {
          return (await readRecord(path, canonical)).generations[kind]
        } catch (error) {
          logger.warn('Browser profile generations: home record unreadable, no generation', {
            error: redactedLogError(error)?.message ?? String(error)
          })
          return undefined
        }
      }),
    next: async (kind) => (await take(kind, () => false)).generation,
    advance: (kind) => take(kind, () => false),
    reserve: (kind, expect) => take(kind, (state) => expect === undefined || unchanged(state, kind, expect)),
    commit: (kind, generation) =>
      checked(kind, async () => {
        const state = await readRecord(path, canonical)
        if (state.epoch === null) throw new Error('The home generation record went before the file was committed')
        if (generation > (state.reserved[kind] ?? 0)) throw new RangeError('Generation was never reserved')
        if (generation !== state.reserved[kind] || generation === state.generations[kind]) return
        await writeRecord(path, canonical, { epoch: state.epoch, reserved: state.reserved, generations: { ...state.generations, [kind]: generation } })
      }),
    admit: (kind, generation) =>
      checked(kind, async () => {
        const state = await readRecord(path, canonical)
        if (state.epoch === null) return false
        if (generation === state.generations[kind]) return true
        // reserved >= committed always, so the last write signed is past the file in force.
        if (generation !== state.reserved[kind]) return false
        await writeRecord(path, canonical, { epoch: state.epoch, reserved: state.reserved, generations: { ...state.generations, [kind]: generation } })
        return true
      }),
    epoch: () =>
      serialised(path, async () => {
        try {
          return (await readRecord(path, canonical)).epoch ?? undefined
        } catch {
          // `current` logs an unreadable record; the reader asks it too.
          return undefined
        }
      })
  }
}

/** Persist `state` as the version 2 record of `canonical`, creating the home folder owner-only. */
async function writeRecord(path: string, canonical: string, state: RecordState & { epoch: string }): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  await atomicReplaceJSON(path, {
    version: RECORD_VERSION,
    project: canonical,
    epoch: state.epoch,
    generations: state.generations,
    reserved: state.reserved
  })
}

/**
 * The recorded epoch and generations; no epoch and nothing recorded when the
 * record is missing, malformed, too large, names another project, or has a
 * kind whose reserved generation is missing or below its committed one.
 *
 * @throws an Error when the name is a link or anything but a plain file (never
 *   followed: the caller trusts nothing and writes nothing), and the
 *   file-system error of any other failed read
 */
async function readRecord(path: string, canonical: string): Promise<RecordState> {
  let text: string
  try {
    if (!(await lstat(path)).isFile()) throw new Error('The home generation record is not a plain file')
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY
    throw error
  }
  const state = parseRecord(text, canonical)
  if (state === null) {
    logger.warn('Browser profile generations: home record malformed, treated as empty')
    return EMPTY
  }
  return state
}

function parseRecord(text: string, canonical: string): RecordState | null {
  if (text.length > RECORD_MAX_BYTES) return null
  let record: z.infer<typeof RecordSchema>
  try {
    const parsed = RecordSchema.safeParse(JSON.parse(text))
    if (!parsed.success) return null
    record = parsed.data
  } catch {
    return null
  }
  if (record.project !== canonical) return null
  // Version 1 knew one number per kind: taken, and as far as it knew on disk.
  const reserved = record.version === 1 ? record.generations : record.reserved
  const consistent = Object.entries(record.generations).every(([kind, committed]) => (reserved[kind] ?? 0) >= committed)
  return consistent ? { epoch: record.epoch, generations: record.generations, reserved } : null
}
