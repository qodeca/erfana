// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { chain, entry, facts, hints, moment } from '../capture/__test-helpers__/captureFixtures'
import { newCapture, readCaptureDevice, type CaptureReadings, type DeviceReading } from './pickNewCapture'

const PHONE: DeviceReading = { device: { kind: 'desktop' }, pageDevicePixelRatio: 3 }

function readings(): CaptureReadings {
  const m = moment()
  return { image: m.image, viewport: m.viewport, widthPreset: m.widthPreset, device: m.device, pageDevicePixelRatio: m.pageDevicePixelRatio, pickPoint: m.pickPoint, url: m.url, title: m.title, logs: m.logs }
}

describe('newCapture', () => {
  it('stamps the moment with the time and its UTC offset, and keeps every reading', () => {
    const now = Date.UTC(2026, 11, 13, 12, 0, 0)
    const cap = newCapture(readings(), chain([entry('html'), entry('span')]), { facts: vi.fn(), hints: vi.fn() }, now)
    expect(cap.moment.time.getTime()).toBe(now)
    expect(cap.moment.utcOffsetMinutes).toBe(-new Date(now).getTimezoneOffset())
    expect(cap.moment).toMatchObject(readings())
  })

  it('gives every capture a fresh 128-bit hex id', () => {
    const make = () => newCapture(readings(), chain([entry('html')]), { facts: vi.fn(), hints: vi.fn() }, 0)
    const [a, b] = [make(), make()]
    expect(a.id).toMatch(/^[0-9a-f]{32}$/)
    expect(b.id).not.toBe(a.id)
  })

  it('reads the facts and hints of its own chain through the reads', async () => {
    const elements = chain([entry('html'), entry('span')])
    const reads = { facts: vi.fn(async () => facts()), hints: vi.fn(async () => hints()) }
    const cap = newCapture(readings(), elements, reads, 0)
    await Promise.all([cap.facts(), cap.hints()])
    expect(reads.facts).toHaveBeenCalledWith(elements, elements.entries[1], 1)
    expect(reads.hints).toHaveBeenCalledWith(elements, 1)
  })
})

describe('readCaptureDevice', () => {
  it('is a desktop with an unknown ratio without a reader', async () => {
    await expect(readCaptureDevice(undefined, () => false)).resolves.toEqual({ device: { kind: 'desktop' }, pageDevicePixelRatio: null })
  })

  it('returns the reader\'s facts while the page is live', async () => {
    await expect(readCaptureDevice(async () => PHONE, () => false)).resolves.toBe(PHONE)
  })

  it('drops the ratio and the record once the page is frozen (ADR 0008)', async () => {
    const read = async () => ({ ...PHONE, record: undefined })
    await expect(readCaptureDevice(read, () => true)).resolves.toEqual({ device: PHONE.device, pageDevicePixelRatio: null })
  })
})
