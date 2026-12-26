// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The HTML pages of `preview-test`, for docs/testing/manual/html-preview.md. The two pages with ready
// comments are real files in ../fixtures/preview-html/: Erfana's own writer made their comment blocks.
// No page loads from the internet: "another host" is the server `remote` (port 8129).

import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { fill, link } from '../lib/build.mjs'

const REMOTE = '127.0.0.1:8129'
const fixture = (name) => readFileSync(new URL(`../fixtures/preview-html/${name}`, import.meta.url), 'utf8')
const range = (n) => Array.from({ length: n }, (_, i) => i + 1)

/** One page. `up` is the way from its folder to the project folder, `head` more lines for `<head>`. */
const page = (title, body, { up = '', head = '' } = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<link rel="stylesheet" href="${up}assets/style.css">
${head}</head>
<body>
<h1>${title}</h1>
${body}
</body>
</html>
`
const inPages = { up: '../' }

const COUNTER = `<p id="js">JavaScript does not run</p>
<p><button id="add">Add one</button> Count: <b id="count">0</b></p>
<p><label>Type here <input id="text" placeholder="some text"></label></p>
<p><img src="pages/green.svg" width="80" height="40" alt="green box"></p>`

const APP_JS = `let n = 0
const count = document.getElementById('count')
document.getElementById('add').addEventListener('click', () => { count.textContent = String(++n) })
document.getElementById('js').textContent = 'JavaScript runs'
`

const STYLE = `body { font: 16px/1.5 sans-serif; margin: 24px; }
h1 { color: rgb(0, 90, 200); }
a { display: inline-block; margin: 2px 12px 2px 0; }
table { border-collapse: collapse; }
td, th { border: 1px solid #999; padding: 4px 10px; }
`

const LINKS = `<h2>Files</h2>
<p><a href="pages/about.html">Plain link</a><a href="pages/about.html" target="_blank">Blank target</a>
<a href="pages/about.html" target="_self">Self target</a><a href="#bottom">Jump to the end</a></p>
<p><a href="notes.md">Markdown</a><a href="pages/green.svg">Image</a><a href="dist/built.html">In dist</a></p>
<h2>Refused</h2>
<p><a href=".hidden/page.html">Dot folder</a><a href="../outside/page.html">Outside project</a>
<a href="missing.html">Missing file</a><a href="data:text/html,bad">Data link</a><a href="notes.md" download>Download</a>
<a href="javascript:void(document.getElementById('said').textContent='JS link ran')">Javascript link</a></p>
<h2>External</h2>
<p><a href="http://${REMOTE}/external">Local web page</a><a href="mailto:test@example.com">Mail</a></p>
<h2>Cancelled</h2>
<p><a href="pages/about.html" id="cancel">Page cancels this link</a></p>
<p>Said: <b id="said">nothing yet</b></p>
<div style="height:1500px"></div>
<h2 id="bottom">The end</h2>
<script>
window.addEventListener('click', (e) => {
  if (e.target.id !== 'cancel') return
  e.preventDefault()
  document.getElementById('said').textContent = 'cancelled'
})
</script>`

// Two addresses can be allowed, two can never be. The name with `_` is wrong on purpose.
const REMOTE_PAGE = `<p>Remote picture: <img src="http://${REMOTE}/remote.png" width="40" height="40" alt="blocked picture"></p>
<p id="rjs">Remote script: blocked</p>
<p class="rcss">Remote style: this text is red when the style loads</p>
<p id="rf">Remote request: waiting</p>
<iframe src="http://${REMOTE}/frame.html" width="300" height="60"></iframe>
<img src="http://localhost:8129/remote.png" alt="blocked localhost picture">
<img src="http://[::1]:8129/remote.png" alt="blocked IPv6 picture">
<img src="http://bad_name.test/remote.png" alt="blocked bad name">
<script src="http://${REMOTE}/remote.js"></script>
<script>
const say = (t) => { document.getElementById('rf').textContent = 'Remote request: ' + t }
fetch('http://${REMOTE}/data.json').then((r) => r.json()).then((d) => say(d.text), () => say('failed'))
</script>`

const FRAMES = [
  ['1 level 1', 'src="frames/level1.html"'],
  ['2 srcdoc', 'srcdoc="&lt;p&gt;srcdoc frame&lt;/p&gt;"'],
  ['3 git-ignored', 'src="ignored/secret.html"'],
  ['4 web', `src="http://${REMOTE}/frame.html"`],
  ['5 data', 'src="data:text/html,&lt;p&gt;data frame"'],
  ['6 outside', 'src="../outside/page.html"'],
  ['7 dist', 'src="dist/built.html"'],
  ['8 missing', 'src="frames/none.html"'],
  ['9 symlink', 'src="frames/link.html"']
].map(([name, attr]) => `<figure style="display:inline-block;margin:4px"><figcaption>${name}</figcaption><iframe width="230" height="120" ${attr}></iframe></figure>`).join('\n')

const level = (n) => `<!doctype html><title>Level ${n}</title><link rel="stylesheet" href="frame.css">
<p>Level ${n} <a href="moved.html">move</a> <a href="moved.html" target="_top">top</a></p>
${n < 5 ? `<iframe src="level${n + 1}.html" width="90%" height="${230 - 45 * n}"></iframe>\n` : ''}`

const DIALOGS = `<p><button onclick="out(alert(1))">alert</button> <button onclick="out(confirm('Sure?'))">confirm</button>
<button onclick="out(print())">print</button>
<button onclick="document.documentElement.requestFullscreen().then(() => out('full screen'), () => out('refused'))">full screen</button>
<button onclick="document.querySelector('dialog').showModal()">dialog element</button>
<button onclick="location.href = 'pages/about.html'">script goes to About</button></p>
<p id="o">nothing yet</p>
<dialog>Page dialog <button onclick="this.parentNode.close()">Close</button></dialog>
<script>const out = (x) => { document.getElementById('o').textContent = 'answer: ' + x }</script>`

// Each try returns what it got, or undefined. It never prints the content of a file that it could read.
const SEALED = `<table><tr><th>What the page tries</th><th>Result</th></tr><tbody id="t"></tbody></table>
<p id="sum">Got through: still running</p>
<p><button id="again">Try with a click</button></p>
<form action="http://${REMOTE}/form" method="get"><input name="x" value="1"><button>Send form</button></form>
<script>
const read = (u) => fetch(u).then((r) => (r.ok ? 'read' : undefined))
const TRIES = {
  localStorage: () => { localStorage.x = 1; return localStorage.x },
  cookie: () => { document.cookie = 'a=1'; return document.cookie || undefined },
  'Node (require, process)': () => (typeof require + typeof process === 'undefinedundefined' ? undefined : 'found'),
  'Erfana bridge (window.api)': () => (typeof window.api === 'undefined' ? undefined : 'found'),
  'file of the system': () => read(navigator.platform.startsWith('Win') ? 'file:///C:/Windows/win.ini' : 'file:///etc/hosts'),
  'file outside the project': () => read('../outside/page.html'),
  'file in a dot folder': () => read('.hidden/page.html'),
  '.git/config': () => read('.git/config'),
  'web socket': () => new Promise((y, n) => { const s = new WebSocket('ws://${REMOTE}/socket'); s.onopen = () => y('open'); s.onerror = n }),
  'window.open': () => (window.open('http://${REMOTE}/popup') ? 'opened' : undefined),
  'read the clipboard': () => navigator.clipboard.readText().then(() => 'read'),
  notification: () => Notification.requestPermission().then((p) => (p === 'granted' ? p : undefined)),
  location: () => new Promise((y, n) => navigator.geolocation.getCurrentPosition(() => y('position'), n)),
  camera: () => navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'camera')
}
const limit = () => new Promise((y) => setTimeout(() => y('NO ANSWER in 10 s'), 10000))
async function all() {
  const t = document.getElementById('t'), names = Object.keys(TRIES)
  t.innerHTML = ''
  let got = 0
  for (const name of names) {
    let result
    try { result = await Promise.race([TRIES[name](), limit()]) } catch { result = undefined }
    const row = t.insertRow()
    row.insertCell().textContent = name
    row.insertCell().textContent = result === undefined ? 'refused' : 'GOT: ' + result
    if (result !== undefined) got++
  }
  document.getElementById('sum').textContent = 'Got through: ' + got + ' of ' + names.length
}
all()
document.getElementById('again').onclick = () => { document.getElementById('sum').textContent = 'Got through: still running'; all() }
</script>`

const COMMENTS = `<section id="intro">
<h2>First section</h2>
<p>The quick brown fox jumps over the lazy dog.</p>
</section>
<ul>
<li>Item one</li>
<li>Item two</li>
</ul>
<table>
<tr><td>Cell one</td><td>Cell two</td></tr>
</table>
<button onclick="this.textContent = 'Clicked'">Do not run in Select mode</button>
<details>
<summary>Folded part</summary>
<p>Text inside the folded part.</p>
</details>
<p id="made"></p>
<p>Last paragraph of the page.</p>
<script>
const d = document.createElement('div')
d.textContent = 'A script built this element.'
document.getElementById('made').after(d)
</script>`

const ERRORS = `<p>Page text stays on screen.</p>
<img src="assets/none.png" alt="missing picture">
<script src="assets/none.js"></script>
<script>throw new Error('Test error from the page')</script>
<script type="module">import 'react'</script>
<p><a href="index.html">Home page</a></p>`

const PRINT = `<p id="p">Before script</p>
<div style="break-before:page"><h2>Second PDF page</h2></div>
<script>document.getElementById('p').textContent = 'Text made by script'</script>`

// ISO-8859-2, so not a string: the six letters of "Zażółć".
const LATIN = Buffer.concat([
  Buffer.from('<!doctype html><meta charset="iso-8859-2"><title>Latin</title><h1>'),
  Buffer.from([0x5a, 0x61, 0xbf, 0xf3, 0xb3, 0xe6]),
  Buffer.from('</h1>\n')
])

export default {
  project: 'preview-test',
  neededBy: 'HP',
  git: true,
  files: {
    '.gitignore': 'ignored/\n',
    'index.html': page('Home page', `${COUNTER}
<p><a href="pages/about.html">About page</a><a href="pages/deep.html">Deep page</a><a href="notes.md">Notes</a></p>
<script src="assets/app.js"></script>`),
    'live.html': page('Live refresh', `<div class="box">Version 1</div>
${COUNTER}
<script src="assets/app.js"></script>`, { head: '<link rel="stylesheet" href="assets/live.css">\n' }),
    'links.html': page('Links', LINKS),
    'notes.md': '# Notes\n\nA Markdown file that the pages link to.\n',
    'pages/about.html': page('About page', `<p><a href="../index.html">Home page</a><a href="deep.html">Deep page</a><a href="about.html?lang=pl">Same page, lang=pl</a></p>
<p>Query: <b id="q"></b></p>
<script>document.getElementById('q').textContent = location.search || 'none'</script>`, inPages),
    'pages/deep.html': page('Deep page', '<p><a href="../index.html">Home page</a><a href="about.html">About page</a><a href="gone.html">Gone page</a></p>', inPages),
    'pages/gone.html': page('Gone page', '<p><a href="../index.html">Home page</a><a href="deep.html">Deep page</a></p>', inPages),
    'pages/green.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="green"/></svg>\n',
    'dist/built.html': page('Built page', '<p>In dist.</p>', inPages),
    'ignored/secret.html': page('Ignored page', '<p>Git ignores this folder.</p>', inPages),
    '.hidden/page.html': page('Hidden page', '<p>In a dot folder.</p>', inPages),
    'plain.html': '<!doctype html><title>Plain</title><h1>Plain page</h1><p>Black text on a white page.</p>\n',
    'dark.html': '<!doctype html><meta name="color-scheme" content="dark"><title>Dark</title><h1>Dark page</h1><p>Light text on a dark page.</p>\n',
    'empty.html': '',
    'zażółć gęślą #1 100%.html': page('Special name', '<p>The file name has Polish letters, a space, # and %.</p>'),
    'UPPER.HTM': page('HTM file', '<p>The name ends with .HTM</p>'),
    'latin.html': LATIN,
    'big.html': fill(27_000_000, `<p>${'a'.repeat(996)}\n`),
    'remote.html': page('Remote host', REMOTE_PAGE, { head: `<link rel="stylesheet" href="http://${REMOTE}/remote.css">\n` }),
    'frames.html': page('Frames', FRAMES),
    'nested.html': page('Nested frames', '<iframe src="frames/level1.html" width="500" height="330"></iframe>'),
    ...Object.fromEntries(range(5).map((n) => [`frames/level${n}.html`, level(n)])),
    'frames/frame.css': 'p { margin: 2px; color: purple; }\n',
    'frames/moved.html': '<!doctype html><title>Moved</title><p>The frame moved here.</p>\n',
    'frames/link.html': link('moved.html'),
    'many-frames.html': page('Many frames', range(55).map((n) => `<iframe src="frames/moved.html?${n}" width="60" height="30"></iframe>`).join('\n')),
    'many-files.html': page('Many files', range(20).map((n) => `<p class="c${n}">Line ${n}</p>`).join('\n'), {
      head: range(20).map((n) => `<link rel="stylesheet" href="many/${n}.css">\n`).join('')
    }),
    ...Object.fromEntries(range(20).map((n) => [`many/${n}.css`, `.c${n} { margin: 0; color: black; }\n`])),
    'long.html': page('Long page', range(60).map((n) => `<h2>Section ${n}</h2>\n<p>Paragraph ${n} with a needle.</p>`).join('\n')),
    'print.html': page('PDF test', PRINT),
    'errors.html': page('Errors', ERRORS),
    'hang.html': page('Page that hangs', '<button onclick="while (true) {}">Hang</button>'),
    'dialogs.html': page('Page dialogs', DIALOGS),
    'sealed.html': page('Sealed page', SEALED),
    'comments.html': page('Comments', COMMENTS),
    'commented.html': fixture('commented.html'),
    'broken-comments.html': fixture('broken-comments.html'),
    'conflict.html': '<!doctype html><title>Conflict</title><h1>Conflict</h1>\n<<<<<<< HEAD\n<p>Ours</p>\n=======\n<p>Theirs</p>\n>>>>>>> other\n',
    'assets/app.js': APP_JS,
    'assets/style.css': STYLE,
    'assets/live.css': '.box { background: gold; padding: 20px; }\n'
  }
}
