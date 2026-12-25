// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Comments – one comment under its two keys (comments-v2 OD-05, OD-06,
 * C-14.5). Pure: no React, no bridge.
 *
 * Main names a readable comment by a thread key and a damaged one by a block
 * key, which stands for the block's bytes and place. So the same comment
 * changes keys when an outside edit damages it, when it is repaired, and each
 * time a damaged block is edited or moved. A damaged block whose id can be
 * read also carries the `threadKey` it has as a thread; that is what ties the
 * two together, and what tells "damaged" and "repaired" from "removed".
 *
 * @module components/Comments/commentFollow
 */
import type { CommentFileView } from '../../../../shared/ipc/comment-common-schema'

/** The keys a thread window shows. */
export interface ShownKeys {
  readonly threadKeys: readonly string[]
  readonly blockKeys: readonly string[]
}

/** Damaged block key → the key of the thread it is, for the blocks that name one. */
export type BlockThreads = ReadonlyMap<string, string>

/**
 * The damaged blocks of `blocks` that name the thread they are.
 *
 * @param blocks - Listed damaged blocks.
 * @returns Thread keys by block key.
 */
export function blockThreadsOf(blocks: Readonly<CommentFileView['damaged']>): BlockThreads {
  return new Map(blocks.flatMap(block => (block.threadKey === undefined ? [] : [[block.blockKey, block.threadKey] as const])))
}

/**
 * Where the comments of `keys` are in `file` now: a key the file still lists
 * stays; a block that is gone is looked for as its thread, and a thread that
 * is gone as its damaged block. Keys found nowhere are kept – they select
 * nothing.
 *
 * @param file - The listed file.
 * @param keys - The keys the window was asked to show.
 * @param threadOf - The thread each block seen so far is.
 * @param deleted - Keys the window deleted itself: never looked for again.
 * @returns The keys to select.
 */
export function followKeys(file: CommentFileView, keys: ShownKeys, threadOf: BlockThreads, deleted: ReadonlySet<string>): ShownKeys {
  const listedBlocks = new Set([...file.damaged, ...file.newer].map(block => block.blockKey))
  const movedOn = keys.blockKeys
    .filter(key => !listedBlocks.has(key) && !deleted.has(key))
    .flatMap(key => threadOf.get(key) ?? [])
  const threadKeys = [...keys.threadKeys, ...movedOn]
  const listedThreads = new Set(file.threads.map(thread => thread.threadKey))
  const lost = new Set(threadKeys.filter(key => !listedThreads.has(key) && !deleted.has(key)))
  const nowDamaged = file.damaged.filter(block => block.threadKey !== undefined && lost.has(block.threadKey))
  return { threadKeys, blockKeys: [...keys.blockKeys, ...nowDamaged.map(block => block.blockKey)] }
}
