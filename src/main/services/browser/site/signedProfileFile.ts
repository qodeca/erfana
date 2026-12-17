// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Erfana's signed list files in `profile/Erfana/` – `trust.json`,
 * `credentials.json`, `permissions.json`, `popups.json`, `history.json` and
 * `zoom.json` (spec 025, ADR 0009 decisions 6 and 7; owner decision 72).
 * History falls back to an unsigned file without a signing key
 * (`../page/plainProfileFile.ts`); `notices.json` is never signed.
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
 *   retry, or the process is killed – only when that cannot bring back
 *   anything the write removed. Such a write reserves its generation, lands
 *   the file, then commits it. Where {@link SignedListFile.removalsMustStick}
 *   it does so only when the file in force is *known*: a file this read
 *   trusted (admitted at generation g) whose every entry the new list keeps,
 *   or no file at all with nothing ever recorded for the kind – and the
 *   caller did not flag the save as a removal, and the record still says g
 *   (or nothing) at the moment of reserving. Anything else – a missing file
 *   with a generation on record, one too large, malformed, wrongly signed or
 *   older, an unreadable file or record – is unknown, and the write commits
 *   before the rename, in the same record write that reserves: the old file
 *   is refused at once, and a lost write leaves no list until the next lands.
 * - **Untrusted input.** The project folder is writable by the agent and by a
 *   cloned repository: a file that is too large, does not parse, does not
 *   match its schema (a version 1 file included), whose signature does not
 *   verify or whose generation is not the current one is ignored – nothing
 *   in it is used – logged (event only, never content or path) and replaced
 *   by the next write.
 * - **Never through a link.** Read without following a link
 *   (`readFileNoFollow`), replaced by a rename of a fresh exclusive temp file
 *   (`signedFileReplace.ts`), so a link planted at the name is replaced, never
 *   written through. Leftover temp files of killed saves are removed when a
 *   store opens (its first {@link readSignedList}).
 */
import { z } from 'zod'
import { redactedLogError } from '../../../utils/redactUserInput'
import { logger } from '../../LoggingService'
import { checkExistingLevel, readFileNoFollow } from '../browserProfileGuards'
import type { PurposeSigner } from '../browserProfileMarker'
import type { Expectation, ProfileGenerations, Reservation } from '../profileGenerations'
import { replaceFile, sweepStaleTemps } from './signedFileReplace'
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
 * untrusted. Removes temp files a killed save left first – this is what a
 * store calls when it opens. Never rejects.
 */
export async function readSignedList<T>(file: SignedListFile<T>): Promise<T[]> {
  await sweepStaleTemps(file.canonical, file.segments, file.label)
  const found = await readInForce(file)
  remember(file, found)
  // The store gets its own array; what is remembered is a private copy.
  return found === null ? [] : [...found.entries]
}

/**
 * A list known to be in force: its generation and that generation's epoch,
 * and each entry as its JSON text – a private copy no caller can change.
 * `null` generation: no file, which holds only while the record has nothing
 * for the kind.
 */
interface Known {
  readonly expect: Expectation
  readonly texts: ReadonlySet<string>
}

/**
 * Per file object (one per store), the list this process last saw in force:
 * from its read at open, then from each of its own saves. A generation is
 * never signed twice within one epoch, so the generation and epoch alone fix
 * the entries – the copy on disk adds nothing a project script could not
 * change – and a save starts from it without reading the file again.
 * {@link ProfileGenerations.reserve} still checks, in its own queued step,
 * that the record says that generation under that epoch: when anything else
 * moved it, the save commits first.
 */
const known = new WeakMap<object, Known>()

function remember<T>(file: SignedListFile<T>, inForce: InForce<T> | null): void {
  if (inForce === null) known.delete(file)
  else known.set(file, { expect: inForce.expect, texts: new Set(inForce.entries.map((e) => JSON.stringify(e))) })
}

/**
 * What a read finds in force: the entries, and the expectation a save from
 * them puts to the reservation (the generation and epoch the file was trusted
 * at, or "nothing on record" for no file).
 */
interface InForce<T> {
  readonly entries: readonly T[]
  readonly expect: Expectation
}

/**
 * The file in force when it is known: trusted (admitted) or absent. `null` –
 * unknown – for everything else: too large, unreadable, malformed, wrongly
 * signed, older than the record, or the record unreadable. Logged as
 * {@link readSignedList} logs. Never rejects.
 */
async function readInForce<T>(file: SignedListFile<T>): Promise<InForce<T> | null> {
  let text: string | null
  try {
    text = await readFileNoFollow(file.canonical, file.segments, file.maxBytes)
  } catch (error) {
    logger.warn(`${file.label}: file unreadable, starting empty`, { error: redactedLogError(error)?.message ?? String(error) })
    return null
  }
  // `null` is also a file over `maxBytes`: "no file" is checked against the record when reserving.
  if (text === null) return (await fileExists(file)) ? null : { entries: [], expect: { committed: null } }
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
    return null
  }
  const epoch = await file.generations.epoch()
  if (epoch === undefined) {
    logger.warn(`${file.label}: no generation recorded for this project, file ignored`)
    return null
  }
  const verdict = file.signer.verify(file.purpose, signedBody(file, parsed.generation, epoch, parsed.entries), parsed.hmac)
  if (verdict !== 'valid') {
    logger.warn(`${file.label}: file not signed by this account, ignored`, { verdict })
    return null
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
    return null
  }
  return { entries: parsed.entries, expect: { committed: parsed.generation, epoch } }
}

/** Whether anything is at the file's name – `readFileNoFollow` also yields `null` for a file over the size cap. */
async function fileExists<T>(file: SignedListFile<T>): Promise<boolean> {
  try {
    return await checkExistingLevel(file.canonical, file.segments, 'any')
  } catch {
    return true
  }
}

/** What a save tells the file about itself. */
export interface SaveOptions {
  /**
   * The change behind this save dropped or replaced an entry (a revoke, a
   * clear, an eviction, a changed value). Such a save always retires the file
   * in force before its rename, whatever the file on disk holds.
   */
  readonly removes?: boolean
}

/**
 * Replace `file` with `entries`, signed with a generation never used before.
 * Does nothing without a signing key (no generation is taken then). Never
 * rejects: a failure is logged and the caller keeps its entries in memory.
 */
export async function writeSignedList<T>(file: SignedListFile<T>, entries: readonly T[], options: SaveOptions = {}): Promise<void> {
  if (!file.signer.hasKey()) return
  // Re-parse so the signed key order is the one a read produces.
  const normalized = entries.map((e) => file.entry.parse(e))
  let landed: Reservation | undefined
  try {
    landed = await signAndReplace(file, normalized, options.removes === true)
  } catch (error) {
    // Unsure what is in force now: the next save reads the file again.
    remember(file, null)
    logger.warn(`${file.label}: file not written, kept in memory`, { error: redactedLogError(error)?.message ?? String(error) })
    return
  }
  if (landed === undefined) return remember(file, null)
  if (!landed.committed) {
    try {
      await file.generations.commit(file.purpose, landed.generation)
    } catch (error) {
      // The file is the last one reserved, so the next read still trusts (and commits) it.
      remember(file, null)
      logger.warn(`${file.label}: file written, its generation not yet recorded`, { error: redactedLogError(error)?.message ?? String(error) })
      return
    }
  }
  remember(file, { entries: normalized, expect: { committed: landed.generation, epoch: landed.epoch } })
}

/**
 * Sign `entries` with a fresh generation and rename the file into place.
 * `undefined` when nothing was signed.
 *
 * @throws the error of the generation record, the temp file or the rename
 */
async function signAndReplace<T>(file: SignedListFile<T>, entries: readonly T[], removes: boolean): Promise<Reservation | undefined> {
  const reservation = await reserveFor(file, entries, removes)
  // The epoch comes with the reservation, from the same record write: a record re-created since cannot pair it with another epoch.
  const { generation, epoch } = reservation
  const hmac = file.signer.sign(file.purpose, signedBody(file, generation, epoch, entries))
  if (hmac === undefined) return undefined
  const data = JSON.stringify({ version: FILE_VERSION, generation, entries, hmac })
  await replaceFile(file.canonical, file.segments, data)
  return reservation
}

/**
 * The save's generation: reserved only while a lost save cannot bring back a
 * removal (see the module header), committed in the same record write
 * otherwise.
 */
async function reserveFor<T>(file: SignedListFile<T>, entries: readonly T[], removes: boolean): Promise<Reservation> {
  if (!file.removalsMustStick) return file.generations.reserve(file.purpose)
  if (removes) return file.generations.advance(file.purpose)
  let inForce = known.get(file)
  if (inForce === undefined) {
    remember(file, await readInForce(file))
    inForce = known.get(file)
  }
  if (inForce === undefined || dropsAny(inForce.texts, entries)) return file.generations.advance(file.purpose)
  return file.generations.reserve(file.purpose, inForce.expect)
}

/** Whether `next` lacks an entry of the list in force (both are the entry schema's output, so equal entries serialise alike). */
function dropsAny<T>(inForce: ReadonlySet<string>, next: readonly T[]): boolean {
  const kept = new Set(next.map((e) => JSON.stringify(e)))
  return [...inForce].some((text) => !kept.has(text))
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
