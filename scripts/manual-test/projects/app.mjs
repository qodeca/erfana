// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The projects of docs/testing/manual/app-and-projects.md.

import { link, noise } from '../lib/build.mjs'

const two = (name) => `# ${name}\n\nThe first line of ${name}.\nThe second line of ${name}.\n`
const many = Object.fromEntries(Array.from({ length: 15 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0')
  return [`many/${n}.md`, `# ${n}\n`]
}))
/** Six files that Erfana cannot show: six different error messages. */
const bad = Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`bin/${n}.bin`, noise(2000 + n)]))
/** The tree does not follow `quiet` by itself, so only a refresh shows a new file there. */
const SETTINGS = `${JSON.stringify({ watcher: { ignoreList: { mode: 'extend', patterns: ['quiet'] } } }, null, 2)}\n`

export default [
  {
    project: 'proj-a',
    neededBy: 'APP, MENU, KEY',
    git: true,
    files: {
      'one.md': two('One'),
      'two.md': two('Two'),
      'three.md': two('Three'),
      'docs/a.md': '# A\n',
      'docs/b.md': '# B\n',
      'docs/inner/c.md': '# C\n',
      ...many,
      'x/same.md': '# Same name in x\n',
      'y/same.md': '# Same name in y\n',
      'link.md': link('one.md'),
      ...bad,
      'quiet/a.md': '# Quiet\n',
      '.erfana/settings.json': SETTINGS,
      'links.html': '<!doctype html><title>Links</title><a href="http://127.0.0.1:8124/">Web link</a>\n'
    }
  },
  { project: 'proj-b', neededBy: 'APP-S1, APP-S2, APP-S3, APP-S4, APP-S5, SYS-S9', git: true, files: { 'README.md': '# Project B\n' } },
  { project: 'proj-gone', neededBy: 'APP-S1, APP-S2', files: { 'README.md': '# Gone\n' } },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ project: `p${n}`, neededBy: 'APP-S1', files: { 'README.md': `# Project ${n}\n` } }))
]
