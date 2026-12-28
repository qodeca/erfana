// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * RecentProjectsDeduplicator
 *
 * REFACTORING (todo014): Extract duplicate removal from SettingsService
 *
 * Handles duplicate detection and removal using canonical path comparison.
 * Prevents duplicates on case-insensitive filesystems (macOS, Windows) and
 * symlink duplicates.
 *
 * Single Responsibility: Duplicate detection using filesystem-aware comparison
 */

import type { ProjectPathChecker } from './ProjectPathChecker'
import { RecentProject } from './SettingsService'

/** Opening a project waits for this check, so a drive that is slower is left out */
const DUPLICATE_CHECK_TIMEOUT_MS = 250

export class RecentProjectsDeduplicator {
  constructor(private readonly pathChecker: ProjectPathChecker) {}

  /**
   * Get canonical path for comparison (resolves case and symlinks)
   * Returns original path if resolution fails or takes too long
   */
  private async getCanonicalPathAsync(path: string): Promise<string> {
    const result = await this.pathChecker.check(path, DUPLICATE_CHECK_TIMEOUT_MS)
    return result.status === 'found' ? result.realPath : path
  }

  /**
   * Remove duplicates from project list
   *
   * Uses canonical path comparison to handle:
   * - Case-insensitive filesystems (macOS: /Users/foo vs /users/foo)
   * - Symlinks pointing to same directory
   *
   * The same path is always a duplicate. Another spelling of it is one only
   * when both paths answer in time; otherwise it stays until the folder is
   * next opened or removed.
   *
   * @param projects - Existing project list
   * @param newPath - New project path to filter out
   * @returns Filtered list without duplicates
   */
  async removeDuplicates(
    projects: RecentProject[],
    newPath: string
  ): Promise<RecentProject[]> {
    // The new path first: without its answer the others cannot match
    const [canonicalPath, ...canonicalPaths] = await Promise.all(
      [newPath, ...projects.map((p) => p.path)].map((path) => this.getCanonicalPathAsync(path))
    )

    // Filter out any project matching the new path
    return projects.filter((p, i) => p.path !== newPath && canonicalPaths[i] !== canonicalPath)
  }
}
