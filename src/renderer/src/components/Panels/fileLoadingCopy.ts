// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Words of a file tab that is still reading its file. */
export const FILE_LOADING_COPY = {
  message: (fileName: string): string => `Loading ${fileName}…`
} as const

/** A read that ends sooner shows no words, so a fast load does not flicker. */
export const FILE_LOADING_DELAY_MS = 400
