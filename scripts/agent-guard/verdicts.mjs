// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** What the parts of the agent guard share. */

export const PROTECTED_BRANCHES = ['develop', 'main', 'graph']
/** `v1.2.3`, and `v$VERSION`, whose number the guard cannot see. */
export const isVersionTag = (name) => /^(?:refs\/tags\/)?v[\d$]/.test(name)

export const refuse = (reason) => ({ decision: 'refuse', reason })
export const ask = (reason) => ({ decision: 'ask', reason })
