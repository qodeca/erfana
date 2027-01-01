// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import net from 'node:net'

/**
 * Make every outgoing connection of this process fail, before the host name is
 * looked up. `http`, `https`, `tls` and `fetch` all connect through this method.
 *
 * Only for a process of its own that never needs the network, such as the DOCX
 * conversion: there is no way back.
 */
export function refuseNetwork(): void {
  net.Socket.prototype.connect = function (this: net.Socket): net.Socket {
    return this.destroy(new Error('This process has no network access'))
  }
}
