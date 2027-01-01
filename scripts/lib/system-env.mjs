// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.

/** Each name in full: SSH lets every LC_ name through, so people carry a token in one, such as LC_GITHUB_TOKEN. */
const LOCALE = new Set([
  'LC_ALL', 'LC_CTYPE', 'LC_COLLATE', 'LC_MESSAGES', 'LC_MONETARY', 'LC_NUMERIC', 'LC_TIME', 'LC_ADDRESS', 'LC_IDENTIFICATION',
  'LC_MEASUREMENT', 'LC_NAME', 'LC_PAPER', 'LC_TELEPHONE'
])
/** A locale such as de_DE.UTF-8 is short. A token under the name of a locale is not. */
const isLocale = (name, value) => LOCALE.has(name) && /^[\w.@-]{0,24}$/.test(value)

/**
 * What a program needs from the environment to run on this system. A program that gets only this sees no key or token
 * of the person. The driver, the manual test and the end-to-end tests (`e2e/fixtures/isolation.ts`) all use this list.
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
  Object.entries(source).filter(([name, value]) => value !== undefined && (SYSTEM.has(name.toUpperCase()) || isLocale(name, value) || also(name.toUpperCase())))
)
