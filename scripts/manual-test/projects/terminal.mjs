// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The files of docs/testing/manual/terminal.md: its part of `manual-test`, and its files in `outside`.

import { fill, only } from '../lib/build.mjs'

const numbered = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `This is line ${from + i} of the guide.`).join('\n')

/** Longer than the terminal is wide in a window of 1400 x 900, so it always breaks over rows. */
const LONG_PATH = 'docs/a-folder-with-a-long-name-for-the-terminal/a-second-folder-with-a-long-name-for-the-terminal/a-third-folder-with-a-long-name/end.md'

// It prints one line for each kind of link. Git Bash needs `pwd -W` for a path that Windows knows.
const PRINT_LINKS = `#!/bin/bash
cd "$(dirname "$0")" || exit 1
out="$(cd ../outside && { pwd -W 2>/dev/null || pwd; })"
case "$out" in /*) url="file://$out" ;; *) url="file:///$out" ;; esac
broken="$out/broken-over-two-rows.md"
cut=$((\${#broken} - 11))
echo "web http://127.0.0.1:8128/index.html"
printf 'hyperlink \\e]8;;http://127.0.0.1:8128/target.html\\e\\\\Open the report\\e]8;;\\e\\\\\\n'
echo "file docs/guide.md:3"
echo "at @docs/guide.md"
echo "range docs/guide.md:3-5"
echo "image images/photo.png"
echo "missing docs/no-such-file.md"
echo "same same-name.md"
echo "long ${LONG_PATH}"
echo "outside $out/plain.md"
echo 'home ~/erfana-manual-test.md'
echo "fileurl $url/plain.md"
echo "spaces $out/my notes.md"
echo "polish $out/zażółć gęślą.md"
echo "brackets $out/draft [v1] (old).md"
echo "noext $out/NOTES"
echo "system /etc/hosts"
printf 'filelink \\e]8;;%s\\e\\\\The plain file\\e]8;;\\e\\\\\\n' "$url/plain.md"
printf 'folderlink \\e]8;;%s\\e\\\\The folder\\e]8;;\\e\\\\\\n' "$url"
printf 'otherlink \\e]8;;file://other-computer.invalid/notes.md\\e\\\\The other computer\\e]8;;\\e\\\\\\n'
echo "table:"
echo "│ docs/gui │ first │"
echo "│ de.md    │ cell  │"
echo "broken:"
printf '%s\\n%s\\n' "\${broken:0:cut}" "\${broken:cut}"
`

// It takes one pasted text and ends before Enter comes. So Erfana finds the shell in front when it
// wants to press Enter. It reads the paste to its end mark: no part of it reaches the shell.
const TAKE_ONE_PASTE = `import os, sys, termios, tty

fd = sys.stdin.fileno()
old = termios.tcgetattr(fd)
print('Waiting for one paste', flush=True)
tty.setraw(fd)
got = b''
try:
    while b'\\x1b[201~' not in got and b'\\x03' not in got:
        got += os.read(fd, 65536)
finally:
    termios.tcsetattr(fd, termios.TCSAFLUSH, old)
print('Got', len(got), 'bytes and ended')
`

const DIAGRAMS = `# Diagrams

This paragraph has three short sentences. The second one says a little more. The third one ends the paragraph.

## Good diagram

\`\`\`mermaid
flowchart TB
  A[Start] --> B[End]
\`\`\`

## Broken diagram

\`\`\`mermaid
flowchart TB
  A[Start --> B
\`\`\`
`

const INDEX = `<!doctype html>
<html lang="en">
<title>Terminal test page</title>
<h1>Terminal test page</h1>
<p>The first paragraph of the page.</p>
<p>The second paragraph of the page.</p>
<img src="picture.svg" width="200" height="100" alt="A green box">
</html>
`

const CLIPBOARD = `<!doctype html>
<html lang="en">
<title>Clipboard</title>
<h1>Clipboard</h1>
<button onclick="navigator.clipboard.writeText('echo first\\necho second')">Copy two lines</button>
<button onclick="navigator.clipboard.writeText('echo one')">Copy one line</button>
</html>
`

export default [
  {
    project: 'manual-test',
    neededBy: 'TERM, CC, PT',
    git: true,
    files: {
      'docs/guide.md': `# Guide\n\n${numbered(3, 12)}\n`,
      'docs/same-name.md': '# Same name\n\nThis is the file in docs.\n',
      'notes/same-name.md': '# Same name\n\nThis is the file in notes.\n',
      [LONG_PATH]: '# End\n\nThis is the file at the end of the long path.\n',
      'docs/long.md': fill(32800, 'A line of forty characters for the test.\n'),
      'docs/diagrams.md': DIAGRAMS,
      // Windows does not allow this name.
      'docs/bad<name.md': only('darwin', '# Bad name\n\nOne line in a file with a strange name.\n'),
      'print-links.sh': PRINT_LINKS,
      'take-one-paste.py': TAKE_ONE_PASTE,
      'web/index.html': INDEX,
      'web/target.html': '<!doctype html><title>The report</title><h1>The report</h1>\n',
      'web/clipboard.html': CLIPBOARD,
      'web/picture.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="green"/></svg>\n'
    }
  },
  {
    project: 'outside',
    neededBy: 'TERM-S6, TERM-S7, TERM-S10',
    files: {
      'my notes.md': '# My notes\n\nThe file with a space in its name.\n',
      'zażółć gęślą.md': '# Polish\n\nThe file with Polish letters in its name.\n',
      'draft [v1] (old).md': '# Draft\n\nThe file with brackets in its name.\n',
      NOTES: 'The file with no extension.\n',
      'broken-over-two-rows.md': '# Broken\n\nThe file whose path is broken over two rows.\n',
      // The terminal on Windows refuses a folder with this sign.
      'R&D/README.md': '# R and D\n'
    }
  }
]
