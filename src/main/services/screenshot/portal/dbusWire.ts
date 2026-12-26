// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The D-Bus wire format, as far as the screenshot portal needs it: writing
 * method calls whose arguments are strings, booleans, numbers and `a{sv}`
 * option maps, and reading any reply or signal.
 *
 * Why not a package: the maintained D-Bus packages for Node bring native code
 * or an XML parser, for one method call and one signal. Pure functions over
 * buffers, no I/O (`dbusConnection.ts` owns the socket).
 *
 * Every read is bounds-checked: a truncated or malformed message throws
 * {@link DbusWireError} and never reads past its buffer.
 *
 * @see https://dbus.freedesktop.org/doc/dbus-specification.html#message-protocol
 */

/** A message or value that does not follow the wire format. */
export class DbusWireError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DbusWireError'
  }
}

export const MESSAGE_TYPE = { call: 1, reply: 2, error: 3, signal: 4 } as const

/** The largest message this client reads: far above any portal answer. */
export const MAX_MESSAGE_BYTES = 1024 * 1024

/** The deepest value nesting this client reads (the specification allows 64). */
const MAX_DEPTH = 32

/** An `a{sv}` option value this client can write. */
export type OptionValue = string | boolean

/** A method call to write. `body` is a list of `[signature, value]` pairs. */
export interface MethodCall {
  serial: number
  destination: string
  path: string
  interface: string
  member: string
  body?: readonly (readonly ['s', string] | readonly ['a{sv}', Readonly<Record<string, OptionValue>>])[]
}

/** A message read from the bus. A variant reads as its bare value, a dict as a plain object without a prototype. */
export interface DbusMessage {
  type: number
  serial: number
  replySerial?: number
  path?: string
  interface?: string
  member?: string
  errorName?: string
  sender?: string
  body: unknown[]
}

const FIELD = { path: 1, interface: 2, member: 3, errorName: 4, replySerial: 5, destination: 6, sender: 7, signature: 8 } as const

class Writer {
  private readonly parts: Buffer[] = []
  length = 0

  private push(part: Buffer): void {
    this.parts.push(part)
    this.length += part.length
  }

  align(size: number): void {
    const gap = (size - (this.length % size)) % size
    if (gap > 0) this.push(Buffer.alloc(gap))
  }

  byte(value: number): void {
    this.push(Buffer.from([value]))
  }

  uint32(value: number): void {
    this.align(4)
    const part = Buffer.alloc(4)
    part.writeUInt32LE(value)
    this.push(part)
  }

  string(value: string): void {
    if (value.includes('\0')) throw new DbusWireError('a string holds a NUL')
    const bytes = Buffer.from(value, 'utf8')
    this.uint32(bytes.length)
    this.push(bytes)
    this.byte(0)
  }

  signature(value: string): void {
    this.byte(value.length)
    this.push(Buffer.from(`${value}\0`, 'latin1'))
  }

  raw(part: Buffer): void {
    this.push(part)
  }

  /** An array: its byte length, the padding to its element's alignment (not counted), then its elements. */
  array(alignment: number, write: (inner: Writer) => void): void {
    this.align(4)
    const lengthAt = Buffer.alloc(4)
    this.push(lengthAt)
    this.align(alignment)
    const start = this.length
    write(this)
    lengthAt.writeUInt32LE(this.length - start)
  }

  options(values: Readonly<Record<string, OptionValue>>): void {
    this.array(8, () => {
      for (const [key, value] of Object.entries(values)) {
        this.align(8)
        this.string(key)
        if (typeof value === 'boolean') {
          this.signature('b')
          this.uint32(value ? 1 : 0)
        } else {
          this.signature('s')
          this.string(value)
        }
      }
    })
  }

  bytes(): Buffer {
    return Buffer.concat(this.parts)
  }
}

/** The bytes of a method call, little-endian. */
export function encodeCall(call: MethodCall): Buffer {
  const body = new Writer()
  let signature = ''
  for (const [type, value] of call.body ?? []) {
    signature += type
    if (type === 's') body.string(value)
    else body.options(value)
  }
  const head = new Writer()
  head.raw(Buffer.from([0x6c, MESSAGE_TYPE.call, 0, 1])) // 'l': little-endian; no flags; protocol 1
  head.uint32(body.length)
  head.uint32(call.serial)
  head.array(8, () => {
    const field = (code: number, type: string, write: () => void): void => {
      head.align(8)
      head.byte(code)
      head.signature(type)
      write()
    }
    field(FIELD.path, 'o', () => head.string(call.path))
    field(FIELD.interface, 's', () => head.string(call.interface))
    field(FIELD.member, 's', () => head.string(call.member))
    field(FIELD.destination, 's', () => head.string(call.destination))
    if (signature !== '') field(FIELD.signature, 'g', () => head.signature(signature))
  })
  head.align(8)
  return Buffer.concat([head.bytes(), body.bytes()])
}

class Reader {
  at = 0

  constructor(
    private readonly bytes: Buffer,
    private readonly little: boolean
  ) {}

  private take(size: number): number {
    const from = this.at
    if (size < 0 || from + size > this.bytes.length) throw new DbusWireError('the message ends too early')
    this.at = from + size
    return from
  }

  align(size: number): void {
    this.take((size - (this.at % size)) % size)
  }

  byte(): number {
    return this.bytes[this.take(1)]
  }

  uint32(): number {
    this.align(4)
    const from = this.take(4)
    return this.little ? this.bytes.readUInt32LE(from) : this.bytes.readUInt32BE(from)
  }

  private number(size: 2 | 4 | 8, kind: 'int' | 'uint' | 'double'): number | bigint {
    this.align(size)
    const from = this.take(size)
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset + from, size)
    if (kind === 'double') return view.getFloat64(0, this.little)
    if (size === 8) return kind === 'int' ? view.getBigInt64(0, this.little) : view.getBigUint64(0, this.little)
    if (size === 4) return kind === 'int' ? view.getInt32(0, this.little) : view.getUint32(0, this.little)
    return kind === 'int' ? view.getInt16(0, this.little) : view.getUint16(0, this.little)
  }

  string(): string {
    const size = this.uint32()
    const from = this.take(size + 1)
    return this.bytes.toString('utf8', from, from + size)
  }

  signature(): string {
    const size = this.byte()
    const from = this.take(size + 1)
    return this.bytes.toString('latin1', from, from + size)
  }

  value(signature: string, depth = 0): unknown {
    if (depth > MAX_DEPTH) throw new DbusWireError('a value is nested too deeply')
    switch (signature[0]) {
      case 'y':
        return this.byte()
      case 'b':
        return this.uint32() !== 0
      case 'n':
        return this.number(2, 'int')
      case 'q':
        return this.number(2, 'uint')
      case 'i':
        return this.number(4, 'int')
      case 'u':
      case 'h':
        return this.uint32()
      case 'x':
        return this.number(8, 'int')
      case 't':
        return this.number(8, 'uint')
      case 'd':
        return this.number(8, 'double')
      case 's':
      case 'o':
        return this.string()
      case 'g':
        return this.signature()
      case 'v': {
        const inner = this.signature()
        if (completeTypeLength(inner, 0) !== inner.length) throw new DbusWireError('a variant holds more than one type')
        return this.value(inner, depth + 1)
      }
      case 'a':
        return this.arrayOf(signature.slice(1), depth)
      case '(': {
        this.align(8)
        return splitSignature(signature.slice(1, -1)).map((part) => this.value(part, depth + 1))
      }
      default:
        throw new DbusWireError('unknown type in a signature')
    }
  }

  private arrayOf(element: string, depth: number): unknown {
    const size = this.uint32()
    this.align(alignmentOf(element))
    const end = this.at + size
    if (end > this.bytes.length) throw new DbusWireError('an array ends after its message')
    if (element[0] !== '{') {
      const items: unknown[] = []
      while (this.at < end) {
        const from = this.at
        items.push(this.value(element, depth + 1))
        this.checkElement(from, end)
      }
      return items
    }
    const [key, value] = splitSignature(element.slice(1, -1))
    const entries = Object.create(null) as Record<string, unknown>
    while (this.at < end) {
      const from = this.at
      this.align(8)
      const name = String(this.value(key, depth + 1))
      entries[name] = this.value(value, depth + 1)
      this.checkElement(from, end)
    }
    return entries
  }

  /** An element takes bytes (an empty struct would repeat for ever) and stays inside its array. */
  private checkElement(from: number, end: number): void {
    if (this.at === from) throw new DbusWireError('an array element takes no bytes')
    if (this.at > end) throw new DbusWireError('an element ends after its array')
  }
}

function alignmentOf(signature: string): number {
  if ('({xtd'.includes(signature[0])) return 8
  if ('ybgv'.includes(signature[0])) return signature[0] === 'b' ? 4 : 1
  return 'nq'.includes(signature[0]) ? 2 : 4
}

/** The length of the one complete type that starts at `from`. */
function completeTypeLength(signature: string, from: number): number {
  const first = signature[from]
  if (first === undefined) throw new DbusWireError('a signature ends too early')
  if (first === 'a') return 1 + completeTypeLength(signature, from + 1)
  if (first !== '(' && first !== '{') return 1
  const close = first === '(' ? ')' : '}'
  let at = from + 1
  while (signature[at] !== close) at += completeTypeLength(signature, at)
  return at + 1 - from
}

/** A signature cut into its complete types. */
function splitSignature(signature: string): string[] {
  const parts: string[] = []
  for (let at = 0; at < signature.length; ) {
    const size = completeTypeLength(signature, at)
    parts.push(signature.slice(at, at + size))
    at += size
  }
  return parts
}

/**
 * The size of the message at the start of `bytes`, or `null` while too few
 * bytes have arrived to know it.
 */
export function messageSize(bytes: Buffer): number | null {
  if (bytes.length < 16) return null
  const little = isLittle(bytes)
  const read = (at: number): number => (little ? bytes.readUInt32LE(at) : bytes.readUInt32BE(at))
  const size = 16 + Math.ceil(read(12) / 8) * 8 + read(4)
  if (size > MAX_MESSAGE_BYTES) throw new DbusWireError('a message is too large')
  return size
}

function isLittle(bytes: Buffer): boolean {
  if (bytes[0] === 0x6c) return true
  if (bytes[0] === 0x42) return false
  throw new DbusWireError('unknown byte order')
}

/** Read one whole message ({@link messageSize} bytes). */
export function decodeMessage(bytes: Buffer): DbusMessage {
  const head = new Reader(bytes, isLittle(bytes))
  head.at = 1
  const type = head.byte()
  head.at = 8
  const serial = head.uint32()
  const fields = new Map<number, unknown>()
  for (const field of head.value('a(yv)') as [number, unknown][]) fields.set(field[0], field[1])
  head.align(8)
  const text = (code: number): string | undefined => {
    const value = fields.get(code)
    return typeof value === 'string' ? value : undefined
  }
  const reply = fields.get(FIELD.replySerial)
  // The body has its own alignment origin, and the header is a multiple of 8 long.
  const body = new Reader(bytes.subarray(head.at), isLittle(bytes))
  return {
    type,
    serial,
    replySerial: typeof reply === 'number' ? reply : undefined,
    path: text(FIELD.path),
    interface: text(FIELD.interface),
    member: text(FIELD.member),
    errorName: text(FIELD.errorName),
    sender: text(FIELD.sender),
    body: splitSignature(text(FIELD.signature) ?? '').map((part) => body.value(part))
  }
}
