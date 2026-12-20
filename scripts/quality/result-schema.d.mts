// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Types for result-schema.mjs (read by the quality runs under e2e/quality/). */
export type QualityConfig = 'C0' | 'C1' | 'C2'
export type QualityOs = 'mac' | 'win' | 'lin'
export type QualityVerdict = 'pass' | 'fail' | 'recorded' | 'void'

export interface QualityIdentity {
  config: QualityConfig
  tabEngine: 'view' | 'webview'
  engine: { kind: 'own' | 'stock'; tag: string | null; sha256: string | null; reason: string }
  versions: { electron: string; chrome: string; node: string; v8: string }
  os: { key: QualityOs; platform: 'darwin' | 'win32' | 'linux'; arch: string; release: string; version: string | null }
  app: { version: string; commit: string | null }
  surfaceEmbedPresent: boolean | null
  outlineCdpPresent: boolean | null
  screenLocked: boolean | null
  frontApp: string | null
  capturedAt: string
}

export interface QualityResult {
  schema: 'erfana.quality-result'
  schemaVersion: 1
  row: string
  scenario: string | null
  identity: QualityIdentity
  machine: Record<string, string | number>
  startedAt: string
  finishedAt: string
  data: Record<string, unknown>
  verdict: { status: QualityVerdict; notes: string[] }
}

export declare const RESULT_SCHEMA_ID: 'erfana.quality-result'
export declare const RESULT_SCHEMA_VERSION: 1
export declare const CONFIGS: readonly QualityConfig[]
export declare const OS_KEYS: readonly QualityOs[]
export declare const VERDICTS: readonly QualityVerdict[]
export declare function identityProblems(identity: QualityIdentity): string[]
export declare function resultFileName(parts: { os: QualityOs; config: QualityConfig | null; row: string; suffix?: string }): string
export declare function validateResult(value: unknown): { ok: true; result: QualityResult } | { ok: false; problems: string[] }
