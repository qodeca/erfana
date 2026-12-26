// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The project of docs/testing/manual/smoke.md. It is separate, so that the smoke set never depends on a chapter.

const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>Smoke page</title>
<h1>Smoke page</h1>
<p>Count: <b id="n">0</b></p>
<button onclick="n.textContent = Number(n.textContent) + 1">Add one</button>
<p><img src="http://127.0.0.1:8129/remote.png" width="40" height="40" alt="Picture from another host"></p>
`

const GUIDE = `# Smoke guide

The quick brown fox jumps over the lazy dog.

| A | B |
|---|---|
| 1 | 2 |

\`\`\`mermaid
graph TD
  A[Start] --> B[End]
\`\`\`
`

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="green"/></svg>\n'

export default {
  project: 'smoke',
  neededBy: 'SMK-S1',
  git: true,
  files: {
    'guide.md': GUIDE,
    'edit.md': '# Edit\n\nFirst line.\n',
    'old.md': '# Old\n',
    'delete.md': '# Delete\n',
    'page.html': PAGE,
    'picture.svg': PICTURE
  }
}
