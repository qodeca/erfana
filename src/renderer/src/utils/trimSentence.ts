// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Drop what the sentence around a path or address added at its end:
 * punctuation, and a closing bracket nothing opened. `file(1).md` keeps its own.
 */
export function trimSentence(text: string): string {
  let kept = text
  for (;;) {
    const last = kept.at(-1) ?? ''
    const opener = { ')': '(', ']': '[', '}': '{' }[last]
    const unopened = opener !== undefined && kept.split(last).length > kept.split(opener).length
    if (!unopened && !/[.,;:!?]/.test(last)) return kept
    kept = kept.slice(0, -1)
  }
}
