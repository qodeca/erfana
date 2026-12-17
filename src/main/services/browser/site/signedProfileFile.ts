// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Erfana's signed list files in `profile/Erfana/` – `trust.json`,
 * `credentials.json` and `permissions.json` (spec 025, ADR 0009 decisions 6
 * and 7).
 *
 * A file is `{ version, generation, entries, hmac }`. The HMAC (purpose-bound,
 * `utils/lockHmac.ts`) covers the version, the **kind** (the purpose), the
 * **generation**, the home record's **epoch**, the project's canonical path
 * and the entries, so a file copied in from another project, one of another
 * kind renamed, or one signed before the home record was re-created does not
 * verify.
 *
 * - **No replay** (owner decision 72). A file is trusted only at its kind's
 *   committed generation in the home record (`../profileGenerations.ts`) or
 *   at the last one reserved, which a read then commits; an older signed file
 *   of the same project put back, a lost write's copy that is neither, or any
 *   file when the home record has no generation for the kind, is refused.
 * - **A lost write keeps the file in force** – the rename fails past every
 *   retry, or the process is killed – unless that could bring back something
 *   the write removed. A write reserves its generation, lands the file, then
 *   commits it. Where {@link SignedListFile.removalsMustStick} and the new
 *   list drops or changes an entry of the file in force (or that file cannot
 *   be read), it commits before the rename instead, as every write did
 *   before: the old file is refused at once, and a lost write leaves no list
 *   until the next one lands.
 * - **Untrusted input.** The project folder is writable by the agent and by a
 *   cloned repository: a file that is too large, does not parse, does not
 *   match its schema (a version 1 file included), whose signature does not
 *   verify or whose generation is not the current one is ignored – nothing
 *   in it is used – logged (event only, never content or path) and replaced
 *   by the next write.
 * - **Never through a link.** Read without following a link
 *   (`readFileNoFollow`), replaced by a rename of a fresh exclusive temp file,
 *   so a link planted at the name is replaced, never written through.
 */
import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { renameWithRetry } from '../../../utils/atomicWrite'
import { redactedLogError } from '../../../utils/redactUserInput'
import { logger } from '../../LoggingService'
import { createFileExclusive, readFileNoFollow } from '../browserProfileGuards'
import type { PurposeSigner } from '../browserProfileMarker'
import type { ProfileGenerations } from '../profileGenerations'
import { BROWSER_DIR_SEGMENTS, PROFILE_DIR_NAME, PROFILE_ERFANA_DIR_NAME } from '../browserProfilePaths'

/** 2 added the generation, 3 the epoch; an older file is ignored. */
const FILE_VERSION = 3

/** `.erfana/browser/profile/Erfana/<name>` as segments below the project root. */
export function profileErfanaSegments(name: string): readonly string[] {
  return Object.freeze([...BROWSER_DIR_SEGMENTS, PROFILE_DIR_NAME, PROFILE_ERFANA_DIR_NAME, name])
}

/** One signed list file: where it lives, what signs it and what an entry is. */
export interface SignedListFile<T> {
  readonly canonical: string
  readonly segments: readonly string[]
  /** The HMAC purpose; also the file's kind in the signed body. */
  readonly purpose: string
  readonly signer: PurposeSigner
  /** The project's home generation record (ADR 0009 decision 6). */
  readonly generations: ProfileGenerations
  readonly entry: z.ZodType<T>
  readonly maxEntries: number
  readonly maxBytes: number
  /** For log lines only, e.g. "Browser trust". */
  readonly label: string
  /**
   * Whether an entry a write drops or changes must never come back through a
   * write that does not land – a revoked grant, a cleared history. `false`
   * only where an older value coming back means nothing (zoom levels): there
   * a lost write always keeps the file in force.
   */
  readonly removalsMustStick: boolean
}

/** The signed bytes: the entries as the schema outputs them, with the kind, the generation, the epoch and the project. */
function signedBody<T>(file: SignedListFile<T>, generation: number, epoch: string, entries: readonly T[]): string {
  return JSON.stringify({ version: FILE_VERSION, kind: file.purpose, generation, epoch, project: file.canonical, entries })
}

/**
 * The verified entries of `file`, or `[]` when it is missing, unreadable or
 * untrusted. Never rejects.
 */
export async function readSignedList<T>(file: SignedListFile<T>): Promise<T[]> {
  return (await readInForce(file)) ?? []
}

/**
 * The entries a read would trust now: `[]` when the file is missing or
 * untrusted, `null` when that cannot be told (the file or the home record
 * could not be read). Logged as {@link readSignedList} logs. Never rejects.
 */
async function readInForce<T>(file: SignedListFile<T>): Promise<T[] | null> {
  let text: string | null
  try {
    text = await readFileNoFollow(file.canonical, file.segments, file.maxBytes)
  } catch (error) {
    logger.warn(`${file.label}: file unreadable, starting empty`, { error: redactedLogError(error)?.message ?? String(error) })
    return null
  }
  if (text === null) return []
  const schema = z
    .object({
      version: z.literal(FILE_VERSION),
      generation: z.number().int().positive(),
      entries: z.array(file.entry).max(file.maxEntries),
      hmac: z.string().regex(/^[0-9a-f]{64}$/).optional()
    })
    .strict()
  let parsed: { generation: number; entries: T[]; hmac?: string }
  try {
    const result = schema.safeParse(JSON.parse(text))
    if (!result.success) throw new Error('shape')
    parsed = result.data
  } catch {
    logger.warn(`${file.label}: file malformed, ignored`)
    return []
  }
  const epoch = await file.generations.epoch()
  if (epoch === undefined) {
    logger.warn(`${file.label}: no generation recorded for this project, file ignored`)
    return []
  }
  const verdict = file.signer.verify(file.purpose, signedBody(file, parsed.generation, epoch, parsed.entries), parsed.hmac)
  if (verdict !== 'valid') {
    logger.warn(`${file.label}: file not signed by this account, ignored`, { verdict })
    return []
  }
  let admitted: boolean
  try {
    admitted = await file.generations.admit(file.purpose, parsed.generation)
  } catch (error) {
    logger.warn(`${file.label}: generation record unavailable, file ignored`, { error: redactedLogError(error)?.message ?? String(error) })
    return null
  }
  if (!admitted) {
    logger.warn(`${file.label}: file is not the latest one written (replayed), ignored`)
    return []
  }
  return parsed.entries
}

/**
 * Replace `file` with `entries`, signed with a generation never used before.
 * Does nothing without a signing key (no generation is taken then). Never
 * rejects: a failure is logged and the caller keeps its entries in memory.
 */
export async function writeSignedList<T>(file: SignedListFile<T>, entries: readonly T[]): Promise<void> {
  if (!file.signer.hasKey()) return
  // Re-parse so the signed key order is the one a read produces.
  const normalized = entries.map((e) => file.entry.parse(e))
  let landed: Landed | undefined
  try {
    landed = await signAndReplace(file, normalized)
  } catch (error) {
    logger.warn(`${file.label}: file not written, kept in memory`, { error: redactedLogError(error)?.message ?? String(error) })
    return
  }
  if (landed === undefined || landed.committed) return
  try {
    await file.generations.commit(file.purpose, landed.generation)
  } catch (error) {
    // The file is the last one reserved, so the next read still trusts (and commits) it.
    logger.warn(`${file.label}: file written, its generation not yet recorded`, { error: redactedLogError(error)?.message ?? String(error) })
  }
}

/** A write that reached the disk: its generation, and whether that is already committed. */
interface Landed {
  readonly generation: number
  readonly committed: boolean
}

/**
 * Sign `entries` with a fresh generation and rename the file into place.
 * Commits first ({@link ProfileGenerations.next}) when the write removes
 * something that must stick, else only reserves. `undefined` when nothing was
 * signed.
 *
 * @throws the error of the generation record, the temp file or the rename
 */
async function signAndReplace<T>(file: SignedListFile<T>, entries: readonly T[]): Promise<Landed | undefined> {
  const commitFirst = file.removalsMustStick && removesFromFileInForce(await readInForce(file), entries)
  const generation = commitFirst ? await file.generations.next(file.purpose) : await file.generations.reserve(file.purpose)
  const epoch = await file.generations.epoch()
  if (epoch === undefined) throw new Error('The home generation record went while the file was written')
  const hmac = file.signer.sign(file.purpose, signedBody(file, generation, epoch, entries))
  if (hmac === undefined) return undefined
  const data = JSON.stringify({ version: FILE_VERSION, generation, entries, hmac })
  await replaceFile(file.canonical, file.segments, data)
  return { generation, committed: commitFirst }
}

/**
 * Whether `next` drops or changes an entry of the file in force (both are the
 * entry schema's output, so equal entries serialise alike); `null` (the file
 * could not be read) counts as a removal, so the caller fails closed.
 */
function removesFromFileInForce<T>(inForce: T[] | null, next: readonly T[]): boolean {
  if (inForce === null) return true
  const kept = new Set(next.map((e) => JSON.stringify(e)))
  return inForce.some((e) => !kept.has(JSON.stringify(e)))
}

/**
 * A fresh exclusive temp file renamed over `<canonical>/<segments>`. The rename is retried while
 * the target is held (EPERM/EBUSY/EACCES – on Windows any open handle on it, a reader of this very
 * file included), so a moment's hold does not lose the write.
 */
async function replaceFile(canonical: string, segments: readonly string[], data: string): Promise<void> {
  const name = segments[segments.length - 1]
  const temp = [...segments.slice(0, -1), `${name}.${randomUUID()}.tmp`]
  await createFileExclusive(canonical, temp, data)
  try {
    await renameWithRetry(join(canonical, ...temp), join(canonical, ...segments))
  } catch (error) {
    await unlink(join(canonical, ...temp)).catch(() => undefined)
    throw error
  }
}

/**
 * Serialises writes so the last save wins, each one the whole current list.
 * `persist` resolves when this save is written; it never rejects.
 */
export class SerialWriter {
  private writing: Promise<void> = Promise.resolve()

  persist(write: () => Promise<void>): Promise<void> {
    this.writing = this.writing.then(write, write)
    return this.writing
  }
}
