// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Hyperlinks a program set in the terminal (OSC 8): their text can differ from
 * where they go, so main decides about them.
 */
import { z } from 'zod'

/** Longest address accepted. */
export const TERMINAL_LINK_MAX_CHARS = 8192

/** Whether `value` is an address with one of these schemes. */
function hasScheme(value: string, schemes: readonly string[]): boolean {
  try {
    return schemes.includes(new URL(value).protocol)
  } catch {
    return false
  }
}

/** `terminal:confirmHyperlink`: a web address only. */
export const ConfirmHyperlinkRequestSchema = z.strictObject({
  url: z.string().max(TERMINAL_LINK_MAX_CHARS).refine((value) => hasScheme(value, ['http:', 'https:']), 'Not a web address')
})
export type ConfirmHyperlinkRequest = z.infer<typeof ConfirmHyperlinkRequestSchema>

/** `refused`: not an address Erfana opens; the user was not asked. */
export interface ConfirmHyperlinkResult {
  status: 'accepted' | 'cancelled' | 'refused'
}

/** `terminal:resolveFileLink`: a `file://` address. */
export const ResolveFileLinkRequestSchema = z.strictObject({
  url: z.string().max(TERMINAL_LINK_MAX_CHARS).refine((value) => hasScheme(value, ['file:']), 'Not a file address')
})
export type ResolveFileLinkRequest = z.infer<typeof ResolveFileLinkRequestSchema>

/** The local path a `file://` address names, or why there is none (`host`: another computer). */
export type TerminalFileLink =
  | { path: string; line?: number; column?: number }
  | { refused: 'host' | 'invalid' }
