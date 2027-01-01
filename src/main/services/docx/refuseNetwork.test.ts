// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// @vitest-environment node
import dns from 'node:dns'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import tls from 'node:tls'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { runConversion } from './docx-convert.process'
import { refuseNetwork } from './refuseNetwork'

const REFUSED = 'This process has no network access'
const realConnect = net.Socket.prototype.connect
const realExistsSync = fs.existsSync

afterEach(() => {
  vi.restoreAllMocks()
  net.Socket.prototype.connect = realConnect
  Object.assign(fs, { existsSync: realExistsSync })
})

describe('refuseNetwork', () => {
  let server: net.Server
  let port: number
  let accepted: number

  beforeEach(async () => {
    accepted = 0
    server = net.createServer((socket) => {
      accepted++
      socket.destroy()
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    port = (server.address() as net.AddressInfo).port
  })

  afterEach(() => {
    server.close()
  })

  it('reaches the test server while the network is on', async () => {
    await once(net.connect(port, '127.0.0.1'), 'close')
    expect(accepted).toBe(1)
  })

  it.each([
    ['net', () => net.connect(port, '127.0.0.1')],
    ['tls', () => tls.connect(port, '127.0.0.1')],
    ['http', () => http.get(`http://127.0.0.1:${port}/`)]
  ])('fails a connection through %s', async (_name, connect) => {
    refuseNetwork()
    const [error] = await once(connect(), 'error').catch((e: unknown) => [e])
    expect(error).toMatchObject({ message: REFUSED })
    expect(accepted).toBe(0)
  })

  it('fails a connection through fetch', async () => {
    refuseNetwork()
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toMatchObject({ cause: { message: REFUSED } })
    expect(accepted).toBe(0)
  })
})

/**
 * Each document makes the real library fetch an image, although an HTML parser
 * such as parse5 sees no image in most of them.
 */
describe('the DOCX library without a network', () => {
  const IMAGE = '<img src="http://pic.invalid/a.png" width="10" height="10">'
  const documents: [string, string][] = [
    ['plain image', IMAGE],
    ['noscript', `<noscript>${IMAGE}</noscript>`],
    ['template', `<template>${IMAGE}</template>`],
    ['comment across raw text', `<xmp><!--</xmp><style>--></xmp>${IMAGE}</style>`]
  ]
  let attempts: number

  beforeEach(() => {
    attempts = 0
    // Nothing leaves the computer: an attempt that gets this far is counted and refused.
    net.Socket.prototype.connect = function (this: net.Socket) {
      attempts++
      return this.destroy(new Error('refused by the test'))
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  const convert = (body: string): Promise<Uint8Array> =>
    runConversion(`<!DOCTYPE html><html><body><p>a</p>${body}<p>b</p></body></html>`)

  it.each(documents)('tries to connect while the network is on: %s', async (_name, body) => {
    await convert(body)
    expect(attempts).toBeGreaterThan(0)
  })

  it.each(documents)('is refused before the name lookup and still writes the file: %s', async (_name, body) => {
    refuseNetwork()
    const refused = vi.spyOn(net.Socket.prototype, 'connect')
    const lookup = vi.spyOn(dns, 'lookup')
    const bytes = await convert(body)
    expect(refused).toHaveBeenCalled()
    expect(lookup).not.toHaveBeenCalled()
    expect(attempts).toBe(0)
    expect(Buffer.from(bytes.slice(0, 2)).toString()).toBe('PK')
  })

  describe('a style sheet that imports a file', () => {
    // The library looks at style sheets only when the document holds such a marker.
    const markers = ['<?x?>', '<%x%>', '<p title="<?x?>">x</p>']
    let folder: string
    let sheet: string
    let read: MockInstance<typeof fs.readFileSync>

    beforeEach(() => {
      folder = fs.mkdtempSync(join(tmpdir(), 'erfana-docx-'))
      sheet = join(folder, 'probe.css')
      fs.writeFileSync(sheet, 'p { color: red }')
      read = vi.spyOn(fs, 'readFileSync')
    })

    afterEach(() => {
      fs.rmSync(folder, { recursive: true, force: true })
    })

    const convertWithImport = (marker: string): Promise<Uint8Array> =>
      convert(`${marker}<style>@import "${relative(process.cwd(), sheet).replaceAll('\\', '/')}";</style>`)
    const readsOfSheet = (): unknown[] => read.mock.calls.filter(([path]) => String(path).endsWith('probe.css'))

    it.each(markers)('is read while files are open to the library: %s', async (marker) => {
      await convertWithImport(marker)
      expect(readsOfSheet()).not.toEqual([])
    })

    it.each(markers)('is not read, and the library cannot ask for it: %s', async (marker) => {
      const exists = vi.spyOn(fs, 'existsSync')
      refuseNetwork()
      await convertWithImport(marker)
      expect(readsOfSheet()).toEqual([])
      expect(exists).not.toHaveBeenCalled()
    })
  })
})
