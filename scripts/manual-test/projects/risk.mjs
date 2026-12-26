// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The projects of docs/testing/manual/system-and-risks.md.

import { Buffer } from 'node:buffer'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { empty, link } from '../lib/build.mjs'

const TEN_LINES = `${Array.from({ length: 10 }, (_, i) => `Line ${i + 1} of the risk file.`).join('\n')}\n`
const LANGUAGES = '你好，世界\n\nمرحبا بالعالم\n\nZażółć gęślą jaźń\n\n👩‍💻 😀\n'
const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>Risk page</title>
<h1>Risk page</h1>
<p id="rich">Plain, <b>bold</b> and a <a href="http://127.0.0.1:8129/external">link</a>.</p>
`
const tabs = Object.fromEntries(Array.from({ length: 50 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0')
  return [`tabs/${n}.md`, `# Tab ${n}\n`]
}))

export default [
  {
    project: 'risk-test',
    neededBy: 'SYS',
    git: true,
    files: {
      'risk.md': TEN_LINES,
      'second.md': '# Second\n\nThe second file.\n',
      'languages.md': LANGUAGES,
      'page.html': PAGE,
      'picture.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="green"/></svg>\n',
      '📒 notes.md': 'A name with an emoji.\n',
      'two  spaces.md': 'A name with two spaces.\n',
      "it's R&D.md": 'A name with two signs of the shell.\n',
      [`${'n'.repeat(197)}.md`]: 'A name of 200 letters.\n',
      'case.md': 'The case of the name.\n',
      'empty.md': empty(),
      'link-out.md': link('../outside/risk-link.md'),
      'windows-lines.md': 'one\r\ntwo\r\nthree\r\n',
      'bom.md': Buffer.from('\ufeffone\ntwo\n'),
      'branch/changed.md': 'Text of the branch main.\n',
      'branch/removed.md': 'Only on the branch main.\n',
      'branch/same.md': 'The same on both branches.\n',
      'gen/': empty(),
      ...tabs
    },
    // The branch `other`: one file has other text, one does not exist.
    history(git, dir) {
      git(['switch', '-q', '-c', 'other'])
      writeFileSync(join(dir, 'branch/changed.md'), 'Text of the branch other.\n')
      rmSync(join(dir, 'branch/removed.md'))
      git(['add', '-A'])
      git(['commit', '-q', '-m', 'Other branch'])
      git(['switch', '-q', 'main'])
    }
  },
  { project: 'Mój projekt 😀', neededBy: 'SYS-S7', files: { 'README.md': '# A project with an odd name\n' } },
  { project: 'outside', neededBy: 'SYS-S7, SYS-S9', files: { 'risk-link.md': 'outside\n', 'shared.md': '# Shared\n\nTwo windows open this file.\n' } }
]
