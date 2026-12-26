// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A place in a file, as the end of a `file://` address gives it: `#L12`, `:12`
 * or `:12:5`. One rule for an address printed in the terminal (renderer) and a
 * hyperlink a program set (main).
 */

const HASH_LINE = /#L(\d{1,6})\b[^/#]*$/
const PATH_POSITION = /:(\d{1,6})(?::(\d{1,6}))?$/

export interface FileReading {
  /** Still encoded, as in the address */
  readonly path: string
  readonly line?: number
  readonly column?: number
}

/** The two ways to read an address; a name may itself end in `:12`, so `whole` wins when that file exists. */
export interface FileAddressReadings {
  readonly whole: FileReading
  /** Without the `:12` at its end; null when there is none */
  readonly split: FileReading | null
}

/** The address is only its name, with `line` from its `#L` part. */
function readName(named: string, line: { readonly line?: number }): FileAddressReadings {
  const position = PATH_POSITION.exec(named)
  return {
    whole: { path: named, ...line },
    split: position && {
      path: named.slice(0, position.index),
      line: Number(position[1]),
      ...(position[2] !== undefined && { column: Number(position[2]) })
    }
  }
}

/** Take the `#L12` off an address. */
function takeHashLine(address: string): { named: string; line: { readonly line?: number } } {
  const hash = HASH_LINE.exec(address)
  return hash ? { named: address.slice(0, hash.index), line: { line: Number(hash[1]) } } : { named: address, line: {} }
}

/**
 * Read the path part of an address.
 *
 * @param address - The path part, with its `#` part when it has one
 */
export function readFileAddress(address: string): FileAddressReadings {
  const { named, line } = takeHashLine(address)
  return readName(named, line)
}

/** The most readings {@link readPrintedFileAddress} gives. */
export const MAX_PRINTED_READINGS = 4

/**
 * Read an address as a program printed it. By the address rules a `?` starts a
 * query and a `#` a part of the page (`report.html#summary`), which name no
 * file. Programs also print names with those characters in them as they are
 * (`/c#/a.md`), so the longer name comes first.
 *
 * @param address - The path part and all that follows it
 * @returns The readings, longest name first: the first one that is a file wins, else the last one counts
 */
export function readPrintedFileAddress(address: string): readonly FileReading[] {
  const { named, line } = takeHashLine(address)
  const bare = named.replace(/[?#].*$/, '')
  return (bare === named ? [named] : [named, bare]).flatMap((name) => {
    const { whole, split } = readName(name, line)
    return split ? [whole, split] : [whole]
  })
}
