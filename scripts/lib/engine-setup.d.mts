// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Types for engine-setup.mjs (read by e2e/global-setup.ts). */
import type { EngineBuildRecord } from './engine-build.mjs'
export declare function checkEngineSetup(input: { expected: 'own' | 'stock'; build: Pick<EngineBuildRecord, 'engine' | 'tag' | 'sha256' | 'reason'>; bundleText: string | null }): string
export declare function engineSetupOf(root: string, env?: Record<string, string | undefined>): string
