// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Whether a modal dialog covers the window: Settings and the full-screen viewers count too. */
export function isModalDialogOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null
}
