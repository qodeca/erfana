// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A page `webContents` that asks as Electron does: `-run-dialog` with
 * `{ frame, dialogType, messageText, defaultPromptText }` and one callback, and
 * a native listener already on it (Electron adds one to every page).
 */
import { EventEmitter } from 'node:events'
import { vi, type Mock } from 'vitest'

export const PAGE_URL = 'https://app.test/form.html'

export class FakeDialogContents extends EventEmitter {
  destroyed = false
  focused = false
  /** The main frame is loading another document. */
  loading = false
  /** Electron's own listener, which would open the native box. */
  readonly native = vi.fn()

  constructor(withNative = true) {
    super()
    if (withNative) this.on('-run-dialog', this.native)
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  isFocused(): boolean {
    return this.focused
  }

  isLoadingMainFrame(): boolean {
    return this.loading
  }

  /** The page asks; returns its callback, which holds the page until it is called. */
  ask(dialogType: string, messageText: unknown, frame: unknown = { url: PAGE_URL }): Mock {
    const callback = vi.fn()
    this.emit('-run-dialog', { frame, dialogType, messageText, defaultPromptText: '' }, callback)
    return callback
  }
}
