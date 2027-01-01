// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One async lock per file for comment writes
 * (docs/designs/comments/html-preview-comments.md §7.6, threat S10, M-012, M-063).
 *
 * Two saves on one file run one after the other, in arrival order, so the
 * second re-reads the bytes the first wrote; saves on different files run in
 * parallel. Keys are compared EXACTLY. The writer takes two keys per save:
 *  - the confined real path, which `realpath` spells as on disk, so on Windows
 *    and macOS two spellings of one file meet on one key – while on Linux
 *    `Index.html` and `index.html` are two files and keep two locks (R16).
 *    It stays the same when a save replaces the file by rename, which gives
 *    the file a new inode;
 *  - the file's `dev:ino`, so two different real paths of one file (another
 *    mount or share name of the same volume) meet too.
 * {@link KeyedAsyncLock.runAll} joins the queue of every key at once, so a
 * save only ever waits for saves that arrived before it, and two saves that
 * share keys can never wait for each other.
 *
 * The lock serialises Erfana's own writes only; an outside writer is caught by
 * the hash compare before the rename (`atomicWriteBytesStrict`).
 */
import { KeyedAsyncLock } from '../../utils/KeyedAsyncLock'

/** The process-wide lock every comment write takes, whichever writer instance runs it. */
export const commentFileLock = new KeyedAsyncLock()
