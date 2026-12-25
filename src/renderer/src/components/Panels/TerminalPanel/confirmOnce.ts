// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A question asked until it is accepted once, then never again in this window.
 * A refusal is not remembered.
 *
 * @param ask - Asks about one subject; true when the user accepts
 * @returns Whether the subject may go on
 */
export function createConfirmOnce(ask: (subject: string) => boolean): (subject: string) => boolean {
  let accepted = false
  return (subject) => {
    if (!accepted) accepted = ask(subject)
    return accepted
  }
}
