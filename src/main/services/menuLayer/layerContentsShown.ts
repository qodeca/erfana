// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Which `WebContents` are menu-layer views, and whether each is shown now.
 *
 * Kept apart from `layerView.ts` so a reader – the preview's load focus guard
 * (`preview/previewLoadFocusGuard.ts`) – asks without loading Electron's window
 * classes: keyboard focus must never be handed to a hidden layer view, where
 * keys would go to nothing the reader can see.
 */

/** Each layer view's contents, with whether its view is shown now. */
const shownByContents = new WeakMap<object, () => boolean>()

/**
 * Record `contents` as a layer view's, `shown` answering whether that view is shown now.
 *
 * @param contents - The layer view's `WebContents`
 * @param shown - Whether the view is shown now
 */
export function registerLayerContents(contents: object, shown: () => boolean): void {
  shownByContents.set(contents, shown)
}

/**
 * Whether `contents` is a menu-layer view that is hidden now.
 *
 * @param contents - A `WebContents`
 * @returns `true` only for a hidden layer view's contents
 */
export function isHiddenLayerContents(contents: object): boolean {
  const shown = shownByContents.get(contents)
  return shown !== undefined && !shown()
}
