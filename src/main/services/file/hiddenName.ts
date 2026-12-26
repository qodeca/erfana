// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Hidden names Erfana gives to an item while a move or a Replace is running.
 *
 * The directory watcher drops them by their prefix. The tree leaves out only
 * the names this process gave: a hidden item from an earlier run is what a
 * crash left – an old item whose replacement never arrived, or a half-made
 * copy – so the tree shows it, and the user can find it. A project is open in
 * one process only (its lock), so no other one can be working on it.
 */
import { randomUUID } from 'crypto'
import { isAtomicTempName } from '../../utils/atomicWrite'

const inUse = new Set<string>()

/**
 * A new unique name, left out of the tree until {@link releaseHiddenName}.
 *
 * @param prefix - Must start with `PROBE_NAME_PREFIX`, for the watcher
 */
export function takeHiddenName(prefix: string): string {
  const name = `${prefix}${randomUUID()}`
  inUse.add(name)
  return name
}

/** The work is over. What still has the name could not be removed, so the tree shows it. */
export function releaseHiddenName(name: string): void {
  inUse.delete(name)
}

/** A name Erfana gives an entry for the moment of a save, a move or a Replace: not part of the tree. */
export function isTemporaryName(name: string): boolean {
  return isAtomicTempName(name) || inUse.has(name)
}
