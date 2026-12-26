// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Files outside the open project that the user opened from the terminal
 * (ADR 0015).
 *
 * Reads, writes and watches are confined to the project. This is the one
 * exception, and every rule about it is here. It is asked only for a channel
 * or a subscription that opts in (`outside: 'opened'`).
 *
 * - A grant is a PAIR: the path the user opened and the real path it led to
 *   then. The real path may also be used by its own name. Any other name that
 *   leads to the same file - a link inside a project - is refused.
 * - A grant belongs to one project session generation: a project opened later,
 *   or the same one opened again, starts with none.
 * - A grant names a file, never a folder.
 *
 * @module services/outsideFiles
 */
export class OutsideFiles {
  /** The generation the grants below were given in. */
  private generation = 0
  /** Path as opened -> the real path it may lead to. A real path leads to itself. */
  private readonly grants = new Map<string, string>()

  /**
   * Accept one file for the project session `generation`. An answer that comes
   * after a newer project got its own grants is dropped.
   */
  allow(generation: number, requested: string, real: string): void {
    if (generation < this.generation) return
    if (generation > this.generation) {
      this.grants.clear()
      this.generation = generation
    }
    this.grants.set(requested, real)
    this.grants.set(real, real)
  }

  /**
   * Whether a file was opened under exactly this name. It decides only that the
   * disk may be asked where the name leads; {@link allows} decides the rest.
   */
  isNamed(generation: number | undefined, requested: string): boolean {
    return generation === this.generation && this.grants.has(requested)
  }

  /** Whether `requested`, which leads to `real` now, is a pair the user opened. */
  allows(generation: number | undefined, requested: string, real: string): boolean {
    return generation === this.generation && this.grants.get(requested) === real
  }

  /**
   * The rule of the watch layer, which follows real paths only: the followed
   * path must still be the opened real file itself, not a link to one.
   */
  allowsWatch(generation: number | undefined, followed: string, real: string): boolean {
    return followed === real && this.allows(generation, followed, real)
  }

  /** Forget every file (tests). */
  clear(): void {
    this.grants.clear()
    this.generation = 0
  }
}

export const outsideFiles = new OutsideFiles()
