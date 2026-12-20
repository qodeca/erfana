// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Types for engine-build.mjs (read by electron.vite.config.ts). */
export interface EngineBuildRecord {
  engine: 'own' | 'stock'
  tag: string | null
  sha256: string | null
  electronVersion: string | null
  reason: string
}
export declare const ENGINE_LOCK_FILE: string
export declare const ENGINE_MARKER: string
export declare function resolveEngineBuild(input: { lockText: string | null; markerText: string | null; distVersion: string | null; platformKey: string; requireOwn?: boolean }): EngineBuildRecord
export declare function engineBuildOf(root: string, platformKey?: string, env?: Record<string, string | undefined>): EngineBuildRecord
