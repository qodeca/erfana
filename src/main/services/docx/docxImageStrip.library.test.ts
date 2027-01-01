// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// @vitest-environment node
/**
 * The filter together with the real DOCX library: no filtered document may make
 * the library open a connection. The library reads HTML with its own parser, so
 * only this pair shows a difference between the two parsers.
 *
 * Every connection is refused and recorded, so nothing leaves the computer.
 */
import net from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runConversion } from './docx-convert.process'
import { stripRemoteImages } from './docxImageStrip'

const IMAGE = '<img src="http://pic.invalid/a.png" width="10" height="10">'
const asDocument = (body: string): string => `<!DOCTYPE html><html><body><p>a</p>${body}<p>b</p></body></html>`

let connections = 0

beforeEach(() => {
  connections = 0
  vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(function (this: net.Socket) {
    connections++
    process.nextTick(() => this.destroy(new Error('refused by the test')))
    return this
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('docxImageStrip with the DOCX library', () => {
  // Without this one, a library that stops using `net` would make every test below pass.
  it('sees the library connect for an unfiltered remote image', async () => {
    await runConversion(asDocument(IMAGE))
    expect(connections).toBeGreaterThan(0)
  })

  it.each([
    ['plain image', IMAGE],
    ...['noscript', 'noembed', 'noframes', 'iframe', 'template', 'plaintext'].map((tag) => [
      tag,
      `<${tag}>${IMAGE}</${tag}>`
    ]),
    ['comment across raw text', `<xmp><!--</xmp><style>--></xmp>${IMAGE}</style>`],
    ['leading control character', IMAGE.replace('http:', '&#1;http:')]
  ])('makes no connection after the filter: %s', async (_name, body) => {
    await runConversion(asDocument(stripRemoteImages(body).html))
    expect(connections).toBe(0)
  })
})
