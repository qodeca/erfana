// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The files of docs/testing/manual/markdown-preview.md: `md/` and the pictures of `preview-test`.

import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import { copyOf, fill } from '../lib/build.mjs'

/** Files with comments, byte for byte as Erfana writes them. A Windows checkout may change the line ends. */
const saved = (name) => readFileSync(new URL(`../fixtures/preview-test/md/${name}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

/** A picture of 160 x 100 in one colour. No compression: every version of Node.js then writes the same bytes. */
function picture(...rgb) {
  const head = Buffer.from([0, 0, 0, 160, 0, 0, 0, 100, 8, 2, 0, 0, 0])
  const row = Buffer.from([0, ...Array.from({ length: 160 }, () => rgb).flat()])
  const rows = Buffer.concat(Array.from({ length: 100 }, () => row))
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 0 })), chunk('IEND', Buffer.alloc(0))
  ])
}

// `/etc/outside.png`, `nothing.png` and the broken diagram are wrong on purpose.
const GUIDE = `---
title: Test guide
tags: [one, two]
---

# Test guide

This text has **bold**, *italic*, \`code\` and ~~deleted~~ words.
This line follows a single line break.

## Links

- [Jump to the end](#the-end)
- [Second file](second.md)
- [Second file, a heading](second.md#target-heading)
- [HTML page](../index.html)
- [Bad link](javascript:alert(1))
- [Missing file](missing.md)

## Table

| Fruit | Count |
|---|---|
| Apple | 3 |
| Pear | 5 |

- [x] Done task
- [ ] Open task

> A quote with one line.

\`\`\`js
const answer = 42
\`\`\`

## Pictures

![Local picture](../assets/picture.png)

![Outside picture](/etc/outside.png)

![Missing picture](nothing.png)

## Raw HTML

<p><b>Bold by HTML</b> <script>document.title = "bad"</script><button onclick="alert(1)">Button</button></p>

## Diagram

\`\`\`mermaid
graph TD
  A[Start] --> B{Choice}
  B -->|yes| C[Good]
  B -->|no| D[Bad]
\`\`\`

## Broken diagram

\`\`\`mermaid
graph TD
  A[Start -->
\`\`\`

## The end

The last line of the guide.
`

const COMMENTS = `---
title: Comment page
---

# Comment page

The quick brown fox jumps over the lazy dog.

- Item one
- Item two

| A | B |
|---|---|
| 1 | 2 |

Last paragraph of the page.
`

const PLACES = `# Places

## A heading

- First item
- Second item
  - Nested one
  - Nested two

| Name | Value |
|---|---|
| Row one | Cell one |
| Row two | Cell two |

> A quote with one line.

\`\`\`js
const answer = 42
\`\`\`

<!-- START made by a tool -->
This part is made by a tool.
<!-- END made by a tool -->

The end of the places.
`

// The bold words stand directly under a link definition. Any line between them changes how they look,
// so Erfana finds no place for a comment.
const NO_PLACE = `# No place

A normal paragraph.

[home]: http://127.0.0.1:8124/
<b>
These words are bold.
</b>
`

const range = (count, text) => Array.from({ length: count }, (_, i) => text(i + 1))

export default {
  project: 'preview-test',
  neededBy: 'PV, MM, UX',
  git: true,
  files: {
    'md/guide.md': GUIDE,
    'md/second.md': `# Second file\n\n${range(39, (n) => `Filler paragraph ${n}.`).join('\n\n')}\n\n## Target heading\n\nThe line under the target heading.\n`,
    'md/links.md': '# More links\n\n- [Local web page](http://127.0.0.1:8124/)\n- [Outside the project](../../outside/plain.md)\n- [Mail](mailto:test@example.com)\n- [Phone](tel:+48000000000)\n- [Picture](../pages/green.svg)\n',
    'md/many-fields.md': `---\n${range(30, (n) => `field${n}: ${n}`).join('\n')}\n---\n\nThe text under the fields.\n`,
    // About 20 KB of text that names one list 5,000 times: 25 million values
    'md/repeated-yaml.md': `---\na: &a [${Array(5000).fill(1).join(',')}]\nb: [${Array(5000).fill('*a').join(',')}]\n---\n\nThe text under the repeated fields.\n`,
    'md/bad-yaml.md': '---\ntitle: "not closed\n---\n\nThe text under the bad fields.\n',
    'md/pictures.md': '# More pictures\n\n<img src="http://127.0.0.1:8129/remote.png" alt="Web picture" width="160" height="100">\n\n![Too large](../assets/large.png)\n',
    'md/65-pictures.md': `# 65 pictures\n\n${range(65, (n) => `![Picture ${n}](../assets/many/${n}.png)`).join('\n\n')}\n`,
    'md/two-megabytes.md': fill(2_420_000, 'A paragraph of text.\n\n'),
    'md/diagrams.md': '# Pie\n\n```mermaid\npie title Pets\n  "Dogs" : 3\n  "Cats" : 2\n```\n',
    'md/comments.md': COMMENTS,
    'md/threads.md': saved('threads.md'),
    'md/last-comment.md': saved('last-comment.md'),
    'md/places.md': PLACES,
    'md/places-crlf.md': PLACES.replaceAll('\n', '\r\n'),
    'md/no-place.md': NO_PLACE,
    'assets/picture.png': picture(40, 80, 220),
    'assets/green.png': picture(40, 170, 80),
    'assets/large.png': fill(17_000_000, 'x'),
    ...Object.fromEntries(range(65, (n) => [`assets/many/${n}.png`, copyOf('assets/green.png')]))
  }
}
