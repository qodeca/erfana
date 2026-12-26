// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The project of docs/testing/manual/editor.md.

import { Buffer } from 'node:buffer'
import { empty, fill, link, noise } from '../lib/build.mjs'

const LINE = 'some words in a line\n'
const sections = Array.from({ length: 60 }, (_, i) => `## Section ${i + 1}\n\nText of section ${i + 1}.\n\n`).join('')

export default {
  project: 'editor-test',
  neededBy: 'ED',
  git: true,
  files: {
    'basic.md': '# Basic\n\nFirst line.\nSecond line.\n',
    'edit.md': 'apple one\napple two\nplum\n\nc\na\nb\n',
    'find.md': 'cat\na cat and a Cat\ncats\nthe last cat\nDog\na.c abc (x)\n',
    // No line end at the end: the counts of ED-S5 depend on it.
    'stats.md': 'one two three\nfour five',
    'empty.md': empty(),
    'script.js': "console.log('hello')\n",
    'long.md': sections,
    'link.md': link('basic.md'),
    'crlf.md': 'one\r\ntwo\r\nthree\r\n',
    'locked/file.md': 'locked file\n',
    'binary.md': noise(2000),
    'utf16.md': Buffer.from('\uFEFFtext in UTF-16\n', 'utf16le'),
    'big.md': fill(11_000_000, LINE),
    'limit.md': fill(9_000_000, LINE),
    'grow.md': 'small at first\n'
  }
}
