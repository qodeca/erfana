// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import fs from 'node:fs'
import net from 'node:net'

/**
 * Close the two ways in which the DOCX library can reach another computer:
 *
 * - Sockets: every connection fails before the host name is looked up. `http`,
 *   `https`, `tls` and Node's `fetch` all connect through this method.
 * - Files: a style sheet can `@import` a file, and a Windows path can name another
 *   computer. The library opens such a file only when `existsSync` finds it.
 *
 * It does not cover UDP, direct `dns` calls, child processes or native code. In the
 * shipped app, no document makes the library use one of them. Only for a process of its own: there is no way back.
 */
export function refuseNetwork(): void {
  net.Socket.prototype.connect = function (this: net.Socket): net.Socket {
    return this.destroy(new Error('This process has no network access'))
  }
  Object.assign(fs, { existsSync: () => false })
}
