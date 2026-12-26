// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The question main asks before something named in the terminal opens: a file
 * outside the project, or a link a program set. One native box, one rule.
 *
 * Main asks, not the renderer, so the answer cannot be given for the user.
 *
 * deviates: docs/design-system/system/foundations/interaction.html – a native dialog, so that the window cannot answer for the user
 */
import { BrowserWindow, dialog, type WebContents } from 'electron'

const OPEN_BUTTON = 1

/** Asks the user on the sender's window about one subject; true when they accept. */
export type OpenQuestion<Subject = string> = (sender: WebContents, subject: Subject) => Promise<boolean>

export interface OpenQuestionText {
  readonly message: string
  readonly detail: string
}

/** Text as a message may show it: no control or direction-changing characters, and no line breaks of its own. */
export const printable = (text: string): string => text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '\uFFFD')

/** Longest address or path a box shows. */
const SHOWN_CHARS = 300

/** {@link printable}, cut at the end that says less: an address keeps its start. */
export const shownAddress = (address: string): string =>
  printable(address.length > SHOWN_CHARS ? `${address.slice(0, SHOWN_CHARS)}\u2026` : address)

/** {@link printable}, cut at the end that says less: a path keeps its file name. */
export const shownPath = (path: string): string =>
  printable(path.length > SHOWN_CHARS ? `\u2026${path.slice(-SHOWN_CHARS)}` : path)

/**
 * A native warning with Cancel (the default) and Open.
 *
 * @param describe - What the box says about the subject
 * @returns The question; it answers `false` when there is no window to ask on
 */
export function nativeOpenQuestion<Subject = string>(describe: (subject: Subject) => OpenQuestionText): OpenQuestion<Subject> {
  return async (sender, subject) => {
    const window = BrowserWindow.fromWebContents(sender)
    if (!window) return false
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      buttons: ['Cancel', 'Open'],
      defaultId: 0,
      cancelId: 0,
      ...describe(subject)
    })
    return response === OPEN_BUTTON
  }
}

/**
 * Ask until the user accepts once, then never again in this window's process.
 * A refusal is not remembered. One question at a time: a second call while the
 * box is open answers `false`.
 */
export function askOncePerSession<Subject>(ask: OpenQuestion<Subject>): OpenQuestion<Subject> {
  let accepted = false
  let asking = false
  return async (sender, subject) => {
    if (accepted) return true
    if (asking) return false
    asking = true
    try {
      accepted = await ask(sender, subject)
    } finally {
      asking = false
    }
    return accepted
  }
}
