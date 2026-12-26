// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Words of the Terminal section in Settings. */
export const TERMINAL_SECTION_COPY = {
  title: 'Terminal',
  fontSizeLabel: 'Font size',
  fontSizeDescription: 'Size of the text in the terminal panel. An open terminal changes at once.',
  fontSizeOption: (size: number, isDefault: boolean): string => `${size} px${isDefault ? ' (default)' : ''}`
} as const
