// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Words of a file tab that is still reading its file. */
export const FILE_LOADING_COPY = {
  message: (fileName: string): string => `Loading ${fileName}…`,
  /** For a text of {@link SLOW_PAGE_CHARS} or more: building its page stops the window */
  longMessage: (fileName: string): string => `Loading ${fileName}… This file is long, so Erfana may not respond for a moment.`
} as const

/** A read that ends sooner shows no words, so a fast load does not flicker. */
export const FILE_LOADING_DELAY_MS = 400

/**
 * A Markdown text of this many characters says "Loading…" before its page is
 * built. Building is one step that stops the window, so no words can come while
 * it runs. A shorter text is on the page before {@link FILE_LOADING_DELAY_MS};
 * at 2 MB it takes some seconds, and a text full of lists takes far longer.
 */
export const SLOW_PAGE_CHARS = 200_000
