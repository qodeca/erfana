// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.

/**
 * What a program needs from the environment to run on this system. A program that gets only this sees no key or token
 * of the person. The same idea as `e2e/fixtures/isolation.ts`.
 */
const SYSTEM = new Set([
  'PATH', 'SHELL', 'USER', 'LOGNAME', 'LANG', 'LANGUAGE', 'TERM', 'COLORTERM', 'TZ', 'TMPDIR',
  'DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XDG_SESSION_TYPE', 'XDG_CURRENT_DESKTOP', 'DBUS_SESSION_BUS_ADDRESS',
  'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME', 'OS',
  'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432',
  'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES(X86)', 'COMMONPROGRAMW6432'
])

/** @param {(name: string) => boolean} also - names, in capitals, that this program needs as well */
export const systemEnv = (source, also = () => false) => Object.fromEntries(
  Object.entries(source).filter(([name, value]) => value !== undefined && (SYSTEM.has(name.toUpperCase()) || name.startsWith('LC_') || also(name.toUpperCase())))
)
