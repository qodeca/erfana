// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The projects of docs/testing/manual/project-tree.md, and the files that it drops from `outside`.
// Do not name a folder of `tree-test` like a build folder (`target`, `dist`, `build`): Erfana does not watch those.

import { empty, link } from '../lib/build.mjs'

const range = (count, entry) => Object.fromEntries(Array.from({ length: count }, (_, i) => entry(i + 1)))
const pad = (n, width) => String(n).padStart(width, '0')

/** A PDF of one page with real text. The cross-reference table needs exact byte offsets. */
function pdf(text) {
  const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const table = out.length
  const rows = offsets.map((at) => `${pad(at, 10)} 00000 n \n`).join('')
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}`
  return `${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
}

export default [
  {
    project: 'tree-test',
    neededBy: 'TREE-S1 to TREE-S10',
    git: true,
    files: {
      'README.md': '# Tree test\n',
      'docs/a.md': 'text a\n',
      'docs/b.md': 'text b\n',
      'docs/clash.md': 'clash from docs\n',
      'docs/deep/note.md': '# Deep note\n',
      'docs/erfana-trash.md': 'delete this file\n',
      'docs/run.log': 'a log in docs\n',
      'inbox/clash.md': 'clash from inbox\n',
      // A folder clash: the same name, other files.
      'pack/new.md': 'pack from the project folder\n',
      'inbox/pack/only-here.md': 'only in the pack of inbox\n',
      // A folder inside a folder of the same name.
      'nest/nest/keep.md': 'keep me\n',
      'erfana-trash-folder/one.md': 'one\n',
      'erfana-trash-folder/two.md': 'two\n',
      'quiet/one.md': 'one\n',
      'node_modules/x/index.js': '// x\n',
      'page.html': '<!doctype html><title>Page</title><h1>Page</h1>\n',
      '.env.example': 'NOT_A_SECRET=1\n',
      'server.key': 'not a real key\n',
      'link.md': link('README.md'),
      'notes.tmp': 'temporary notes\n',
      'run.log': 'a log\n',
      '.erfana/settings.json': '{}\n'
    }
  },
  { project: 'no-md', neededBy: 'TREE-S1.9, TREE-S9.7', files: { 'data.txt': 'no Markdown here\n' } },
  {
    project: 'tree-big',
    neededBy: 'TREE-S11',
    files: {
      ...range(5000, (n) => [`flat/note-${pad(n, 4)}.md`, `# Note ${n}\n`]),
      ...range(3, (n) => [`dist/out${n}.md`, `# Out ${n}\n`]),
      ...range(3, (n) => [`build/part${n}.md`, `# Part ${n}\n`])
    }
  },
  {
    // More than the 50,000 entries that Erfana reads when a project opens.
    project: 'tree-huge',
    neededBy: 'TREE-S11.5, TREE-S11.7',
    files: range(60_000, (n) => [`dir-${pad(Math.ceil(n / 1000), 2)}/file-${pad(((n - 1) % 1000) + 1, 4)}.txt`, empty()])
  },
  {
    project: 'git-many',
    neededBy: 'TREE-S9.8',
    git: true,
    files: { 'README.md': '# Many changes\n' },
    untracked: range(10_100, (n) => [`f/${pad(n, 5)}.txt`, empty()])
  },
  {
    project: 'outside',
    neededBy: 'TREE-S6, TREE-S8.10',
    files: {
      'in1.md': 'one\n',
      'in2.md': 'two\n',
      'clash.md': 'clash from outside\n',
      'data.xyz': 'no known format\n',
      'table.pdf': pdf('A table for the import test'),
      ...range(101, (n) => [`lots/f${pad(n, 3)}.txt`, `${n}\n`])
    }
  }
]
