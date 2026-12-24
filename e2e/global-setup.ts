// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Runs once before any test. Prints the run's `ENGINE:` line and stops the run when
 * the installed engine or the built main bundle is not the one the run asked for
 * (the one `electron-engine.lock.json` pins) – engine plan T2, `scripts/lib/engine-setup.mjs`.
 */
import { resolve } from 'node:path'
import { engineSetupOf } from '../scripts/lib/engine-setup.mjs'

export default function globalSetup(): void {
  console.log(engineSetupOf(resolve(__dirname, '..')))
}
