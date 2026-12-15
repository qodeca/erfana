// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A machine-wide lease on the OS clipboard for the e2e suite.
 *
 * There is one system clipboard per session – one X `CLIPBOARD` selection on
 * the Linux runner's single xvfb display, one pasteboard on macOS – and every
 * worker's Erfana writes the same one. `test.describe.serial` only orders the
 * tests of ONE file on one worker, so two clipboard files still ran side by
 * side: on Linux CI the panel matrix's `clearClipboard` landed between the
 * overlay matrix's export and its read-back, which then found the board empty
 * (`image-export.overlay-matrix.e2e.ts:176`, run 49550783008).
 *
 * A test that writes or reads the system clipboard takes this lease
 * (`test.use({ needsClipboard: true })`, or {@link CLIPBOARD_TAG} on one test),
 * so no two such tests overlap anywhere on the machine. Every other test takes
 * nothing and runs as before.
 *
 * It is the OS-focus lock's file lock (`osFocusLock.ts`) in its own directory,
 * taken exclusive only: a first-come queue with the same dead-holder cleanup.
 * The fixtures take it BEFORE the OS-focus lock, always, so the two locks are
 * acquired in one order and cannot wait on each other in a cycle.
 */

import * as os from 'os'
import * as path from 'path'
import { acquireOsFocusLock, type OsFocusLease } from './osFocusLock'

/**
 * Tag for one test that uses the system clipboard, where
 * `test.use({ needsClipboard: true })` would take a whole file or describe.
 */
export const CLIPBOARD_TAG = '@clipboard'

/** Lock directory. Override with `ERFANA_E2E_CLIPBOARD_LOCK_DIR`. */
export const CLIPBOARD_LOCK_DIR =
  process.env.ERFANA_E2E_CLIPBOARD_LOCK_DIR ?? path.join(os.tmpdir(), 'erfana-e2e-clipboard')

/**
 * Take the clipboard lease, waiting (bounded) for the test that holds it.
 *
 * @throws When the lease is not granted within `waitMs`, naming the holder.
 */
export function acquireClipboardLock(
  options: { dir?: string; waitMs?: number } = {}
): Promise<OsFocusLease> {
  return acquireOsFocusLock('exclusive', {
    dir: options.dir ?? CLIPBOARD_LOCK_DIR,
    waitMs: options.waitMs,
    label: 'clipboard lock'
  })
}
