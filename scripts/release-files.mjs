// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.
/**
 * Are the files of a draft release the ones to sign? release.yml asks before it signs SHA256SUMS:
 *
 *   LINUX_SUMS=<sha256sum lines of the tested packages> node scripts/release-files.mjs <version> <SHA256SUMS>
 *
 * The draft waits for hours while other jobs run and a person approves. So it must hold exactly the four installers,
 * and the Linux packages, which have no signature of their own, must still be the files that build_linux.yml tested.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** `sha256sum` output as a map from file name to hash. */
function parseSums(text) {
  return new Map(text.split('\n').filter(Boolean).map((line) => {
    const match = /^([0-9a-f]{64}) [ *](.+)$/.exec(line)
    if (!match) throw new Error(`not a line of sha256sum: "${line}"`)
    return [match[2], match[1]]
  }))
}

/** What is wrong with the files of the release; empty when they may be signed. */
export function releaseFileErrors({ version, sums, linuxSums }) {
  const [files, tested] = [parseSums(sums), parseSums(linuxSums)]
  const linux = [`erfana-${version}-amd64.deb`, `erfana-${version}-x86_64.rpm`]
  const expected = [`erfana-${version}-arm64.dmg`, `erfana-${version}-setup.exe`, ...linux]
  return [
    ...expected.filter((name) => !files.has(name)).map((name) => `${name} is missing`),
    ...[...files.keys()].filter((name) => !expected.includes(name)).map((name) => `${name} does not belong in the release`),
    ...linux.filter((name) => !tested.has(name)).map((name) => `${name}: no hash of a tested file`),
    ...linux.filter((name) => files.has(name) && tested.has(name) && files.get(name) !== tested.get(name)).map((name) => `${name} is not the file that was tested`)
  ]
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [version, file] = process.argv.slice(2)
  const errors = releaseFileErrors({ version, sums: readFileSync(file, 'utf8'), linuxSums: process.env.LINUX_SUMS ?? '' })
  for (const error of errors) console.error(`::error::${error}`)
  if (errors.length > 0) process.exit(1)
  console.log('release files: the four installers, and the Linux packages are the tested ones')
}
