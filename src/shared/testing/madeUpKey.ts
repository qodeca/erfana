// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A made-up key, token or id for a test: `length` characters that repeat `alphabet` (hex by default), after `prefix`.
 *
 * The secret scan stops a push when a test file holds text that looks like a real key. A call of this function never
 * looks like one, so no line in `.gitleaksignore` is needed (docs/testing/README.md § Made-up keys). Never for a real key.
 */
export function madeUpKey(length: number, prefix = '', alphabet = '0123456789abcdef'): string {
  return prefix + alphabet.repeat(Math.ceil(length / alphabet.length)).slice(0, length)
}
