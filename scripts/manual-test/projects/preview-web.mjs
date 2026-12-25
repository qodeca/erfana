// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The folder `web/` of `preview-test`: the pages of docs/testing/manual/browser-tab.md, which the server
// `pages` shows on port 8124. Each page is a real file in `../fixtures/preview-web/`.

import { Buffer } from 'node:buffer'
import { readFileSync, readdirSync } from 'node:fs'
import { URL } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const FOLDER = new URL('../fixtures/preview-web/', import.meta.url)
const pages = Object.fromEntries(
  readdirSync(FOLDER).filter((f) => f.endsWith('.html')).sort().map((f) => [`web/${f}`, readFileSync(new URL(f, FOLDER), 'utf8')])
)

/** A page of 40 sections; each has the word "needle" one time. */
const long = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Long page</title>
<h1>Long page</h1>
${Array.from({ length: 40 }, (_, i) => `<h2>Section ${i + 1}</h2>\n<p style="height: 200px">Here is a needle.</p>`).join('\n')}
</html>
`

/** A PNG of one colour. No compression, so that every version of Node.js writes the same bytes. */
function png(width, height, rgb) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2], 8)
  const row = Buffer.from([0, ...Array.from({ length: width }, () => rgb).flat()])
  const data = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)), { level: 0 })
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', data), chunk('IEND', Buffer.alloc(0))])
}

export default {
  project: 'preview-test',
  neededBy: 'BRW, PV-S2',
  git: true,
  files: { ...pages, 'web/long.html': long, 'web/picture.png': png(64, 48, [30, 90, 200]) }
}
