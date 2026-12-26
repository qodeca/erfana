// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The small web servers of the manual tests. Each answers only on 127.0.0.1, has its own port, says who
// it is at /__whoami, and writes every request to a log. `serve.mjs` runs one of them in its own process.

import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import { createServer as createTls } from 'node:https'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { clearInterval, setInterval, setTimeout } from 'node:timers'
import { URL } from 'node:url'

/** Name, port and purpose. The chapters use these names and ports; change them together. */
export const SERVERS = {
  pages: { port: 8124, root: 'preview-test/web', use: 'browser tab, Markdown preview, same look' },
  login: { port: 8125, use: 'browser tab: sign-in and slow pages' },
  cert: { port: 8126, use: 'browser tab: a certificate that nobody trusts' },
  downloads: { port: 8127, use: 'browser tab: downloads' },
  term: { port: 8128, root: 'manual-test/web', use: 'terminal links' },
  remote: { port: 8129, use: 'HTML preview, settings, export: another host' }
}

/** Made-up sign-in for the `login` server. The word is unusual, so a search in the logs is exact. */
export const LOGIN = { user: 'manual-user', word: 'zebra-quartz-42' }

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf'
}

function html(res, body, status = 200, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  res.end(body)
}

function files(root) {
  return (req, res, url) => {
    let path = normalize(join(root, decodeURIComponent(url.pathname)))
    if (path !== root && !path.startsWith(root + sep)) return html(res, 'No', 403)
    if (existsSync(path) && statSync(path).isDirectory()) path = join(path, 'index.html')
    if (!existsSync(path)) return html(res, '<h1>404 – not found</h1>', 404)
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
    createReadStream(path).pipe(res)
  }
}

function login(req, res, url) {
  const answer = () => html(res, '<title>Private page</title><h1>Private page</h1>')
  if (url.pathname === '/slow') return void setTimeout(answer, 20000)
  const good = `Basic ${Buffer.from(`${LOGIN.user}:${LOGIN.word}`).toString('base64')}`
  if (url.pathname === '/private' && req.headers.authorization !== good) {
    return html(res, '<h1>Sign in first</h1>', 401, { 'WWW-Authenticate': 'Basic realm="Test"' })
  }
  answer()
}

const DOWNLOAD_PAGE = `<!doctype html><title>Downloads</title><h1>Downloads</h1>
<p><a href="/get/notes.txt">Text file</a> <a href="/get/tool.command">Program</a>
<a href="/get/strange">Strange name</a> <a href="/get/slow.bin">Slow file</a></p>
<button onclick="for (let i = 1; i < 4; i++) setTimeout(() => {
  const a = document.createElement('a'); a.href = '/get/many' + i + '.txt'; a.click() }, 6000 + i * 1500)">Many files</button>`

function downloads(req, res, url) {
  if (!url.pathname.startsWith('/get/')) return html(res, DOWNLOAD_PAGE)
  const name = url.pathname.slice(5)
  const slow = name === 'slow.bin'
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${name === 'strange' ? '../../strange.txt' : name.replace(/[^\w.]/g, '')}"`,
    'Content-Length': slow ? 60000 : 5
  })
  if (!slow) return res.end('text\n')
  let left = 60
  const timer = setInterval(() => {
    res.write('x'.repeat(1000))
    if (--left === 0) {
      clearInterval(timer)
      res.end()
    }
  }, 1000)
  res.on('close', () => clearInterval(timer))
}

/** A 1x1 picture, scaled by the pages that use it. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

function remote(req, res, url) {
  const send = (type, body) => {
    res.writeHead(200, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' })
    res.end(body)
  }
  switch (url.pathname) {
    case '/remote.css': return send('text/css', '.rcss { color: red; }')
    case '/remote.js': return send('text/javascript', 'document.getElementById("rjs").textContent = "Remote script: runs"')
    case '/remote.png': return send('image/png', PNG)
    case '/data.json': return send('application/json', '{"text":"Remote data: loaded"}')
    case '/frame.html': return send('text/html; charset=utf-8', '<!doctype html><title>Web frame</title><p>Web frame: loaded</p>')
    case '/form': return send('text/html; charset=utf-8', '<!doctype html><title>Form</title><h1>The form was sent</h1>')
    case '/external': return send('text/html; charset=utf-8', '<!doctype html><title>External page</title><h1>External page</h1>')
    default: return html(res, '<h1>404 – not found</h1>', 404)
  }
}

export function makeServer(name, base) {
  const { root } = SERVERS[name]
  const handle = root ? files(join(base, ...root.split('/'))) : { login, downloads, remote, cert: (_q, res) => html(res, '<title>Certificate page</title><h1>Certificate page</h1>') }[name]
  const onRequest = (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname === '/__whoami') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ name, pid: process.pid, base }))
    }
    console.log(`${new Date().toISOString()} ${req.method} ${req.url}`)
    try {
      handle(req, res, url)
    } catch (e) {
      html(res, String(e.message), 500)
    }
  }
  if (name !== 'cert') return createServer(onRequest)
  const dir = join(base, '.certs')
  return createTls({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, onRequest)
}
