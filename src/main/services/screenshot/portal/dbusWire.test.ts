// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { DbusWireError, MAX_MESSAGE_BYTES, decodeMessage, encodeCall, messageSize } from './dbusWire'
import { GLIB, REQUEST_PATH } from './glibMessages.fixture'

describe('dbusWire – writing', () => {
  it('writes a call that GLib-written bytes decode the same as', () => {
    const mine = encodeCall({
      serial: 3,
      destination: 'org.freedesktop.portal.Desktop',
      path: '/org/freedesktop/portal/desktop',
      interface: 'org.freedesktop.portal.Screenshot',
      member: 'Screenshot',
      body: [
        ['s', ''],
        ['a{sv}', { handle_token: 'erfana1', interactive: true }]
      ]
    })
    expect(messageSize(mine)).toBe(mine.length)
    expect(decodeMessage(mine)).toEqual(decodeMessage(GLIB.call))
    // The body itself (56 bytes at the end) must be byte-identical to GLib's.
    expect(mine.subarray(-56)).toEqual(GLIB.call.subarray(-56))
  })

  it('refuses a string with a NUL, which would end it early on the bus', () => {
    expect(() =>
      encodeCall({ serial: 1, destination: 'a.b', path: '/a', interface: 'a.b', member: 'C', body: [['s', 'x\0y']] })
    ).toThrow(DbusWireError)
  })
})

describe('dbusWire – reading', () => {
  it('reads the portal answer: its path, code and picture address', () => {
    const message = decodeMessage(GLIB.ok)
    expect(message).toMatchObject({
      type: 4,
      path: REQUEST_PATH,
      interface: 'org.freedesktop.portal.Request',
      member: 'Response',
      sender: ':1.7'
    })
    expect(message.body[0]).toBe(0)
    expect((message.body[1] as Record<string, unknown>).uri).toBe('file:///home/me/Pictures/Screenshot%20one.png')
  })

  it('reads an error reply with its name and the call it answers', () => {
    expect(decodeMessage(GLIB.error)).toMatchObject({
      type: 3,
      replySerial: 3,
      errorName: 'org.freedesktop.DBus.Error.ServiceUnknown'
    })
  })

  it('reads every basic type, arrays, structs and variants', () => {
    const [y, n, q, i, u, x, t, d, b, list, structs, variant] = decodeMessage(GLIB.many).body
    expect([y, n, q, i, u, x, t, d, b]).toEqual([7, -2, 3, -4, 5, -6n, 7n, 1.5, true])
    expect(list).toEqual(['a', 'bc'])
    expect(structs).toEqual([['k', 9]])
    expect(variant).toEqual(['z'])
  })

  it('reads a big-endian message', () => {
    expect(decodeMessage(GLIB.big).body).toEqual([258, 'hi'])
  })

  it('says it needs more bytes before a header is complete', () => {
    expect(messageSize(GLIB.ok.subarray(0, 15))).toBeNull()
    expect(messageSize(GLIB.ok)).toBe(GLIB.ok.length)
  })

  it('throws on a message cut at any byte, and never reads past it', () => {
    for (let size = 16; size < GLIB.ok.length; size += 1) {
      expect(() => decodeMessage(GLIB.ok.subarray(0, size)), `cut at ${size}`).toThrow(DbusWireError)
    }
  })

  it('refuses a message that claims to be larger than the limit', () => {
    const huge = Buffer.from(GLIB.ok)
    huge.writeUInt32LE(MAX_MESSAGE_BYTES, 4)
    expect(() => messageSize(huge)).toThrow(DbusWireError)
  })

  it('refuses an unknown byte order', () => {
    const odd = Buffer.from(GLIB.ok)
    odd[0] = 0x78
    expect(() => messageSize(odd)).toThrow(DbusWireError)
  })

  /** A signal whose body is one 8-aligned array: `size` is what it claims, 8 zero bytes are what it holds. */
  const oneArray = (signature: string, size: number): Buffer => {
    const field = Buffer.from([8, 1, 0x67, 0, signature.length, ...Buffer.from(signature), 0])
    const head = Buffer.alloc(16 + Math.ceil(field.length / 8) * 8)
    head.set([0x6c, 4, 0, 1])
    head.writeUInt32LE(16, 4)
    head.writeUInt32LE(1, 8)
    head.writeUInt32LE(field.length, 12)
    head.set(field, 16)
    const body = Buffer.alloc(16)
    body.writeUInt32LE(size, 0)
    return Buffer.concat([head, body])
  }

  it('reads the array the next two tests break', () => {
    expect(decodeMessage(oneArray('at', 8)).body).toEqual([[0n]])
  })

  // Regression: an empty struct takes no bytes, so reading an array of them never ended and froze the app.
  it('refuses an array whose elements take no bytes', () => {
    expect(() => decodeMessage(oneArray('a()', 8))).toThrow(DbusWireError)
  })

  it('refuses an array whose last element ends after the array', () => {
    expect(() => decodeMessage(oneArray('at', 4))).toThrow(DbusWireError)
  })
})
