// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** What a hyperlink set by a program (OSC 8) leads to. */
export type HyperlinkKind = 'web' | 'file'

const KIND_BY_PROTOCOL: Readonly<Record<string, HyperlinkKind | undefined>> = {
  'http:': 'web',
  'https:': 'web',
  'file:': 'file'
}

/**
 * The one list of what a hyperlink may lead to. xterm hands over every address
 * once `file://` ones are asked for (`allowNonHttpProtocols`), so this is the
 * filter: `null` for any other scheme, and for text that is no address.
 */
export function hyperlinkKind(address: string): HyperlinkKind | null {
  try {
    return KIND_BY_PROTOCOL[new URL(address).protocol] ?? null
  } catch {
    return null
  }
}
