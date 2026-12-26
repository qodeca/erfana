// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Files of `manual-test` for docs/testing/manual/settings.md. The project itself is in terminal.mjs.

const REMOTE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Remote picture</title></head>
<body>
<h1>Remote picture</h1>
<p><img src="http://127.0.0.1:8129/remote.png" width="40" height="40" alt="Picture from another host"></p>
</body>
</html>
`

export default {
  project: 'manual-test',
  neededBy: 'SET',
  git: true,
  files: {
    'docs/breaks.md': '# Line breaks\n\nThis is the first line.\nThis is the second line.\n',
    'web/remote.html': REMOTE,
    'notes.tmp': 'Temporary notes.\n'
  }
}
