// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Linux's default web browser, by its desktop id.
 *
 * Every Linux desktop answers `xdg-settings get default-web-browser` with the
 * id of a `.desktop` file (`firefox.desktop`), and `gtk-launch` starts an app by
 * that id with a file. Both are named by absolute path, so no `PATH` entry can
 * stand in for them.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'

const XDG_SETTINGS_BIN = '/usr/bin/xdg-settings'
export const GTK_LAUNCH_BIN = '/usr/bin/gtk-launch'
const LOOKUP_TIMEOUT_MS = 3_000

/** A plain desktop id: never a path, and never something `gtk-launch` could read as an option. */
export function isDesktopId(value: string): boolean {
  return /^[A-Za-z0-9_][\w.@+-]*\.desktop$/.test(value)
}

/** The default browser's desktop id, or `''` when this system has no way to name or start one. */
export async function findLinuxBrowser(): Promise<string> {
  if (!existsSync(XDG_SETTINGS_BIN) || !existsSync(GTK_LAUNCH_BIN)) return ''
  return new Promise((resolve, reject) => {
    execFile(
      XDG_SETTINGS_BIN,
      ['get', 'default-web-browser'],
      { timeout: LOOKUP_TIMEOUT_MS, cwd: homedir(), encoding: 'utf8' },
      (error, stdout) => (error ? reject(error) : resolve(stdout.trim()))
    )
  })
}
