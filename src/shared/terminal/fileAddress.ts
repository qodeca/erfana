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

/**
 * Read the path part of an address.
 *
 * @param address - The path part, with its `#` part when it has one
 */
export function readFileAddress(address: string): FileAddressReadings {
  const hash = HASH_LINE.exec(address)
  const named = hash ? address.slice(0, hash.index) : address
  const position = PATH_POSITION.exec(named)
  return {
    whole: { path: named, ...(hash && { line: Number(hash[1]) }) },
    split: position && {
      path: named.slice(0, position.index),
      line: Number(position[1]),
      ...(position[2] !== undefined && { column: Number(position[2]) })
    }
  }
}
