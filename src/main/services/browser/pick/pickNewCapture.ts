// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The capture a confirm holds (025-FR-053, `BrowserTabPick.startCapture`):
 * the moment read at the confirm, stamped with its time and UTC offset, and
 * the chain whose facts and hints `PickCaptureReads` reads on demand.
 */
import { randomBytes } from 'node:crypto'
import { BrowserCapture } from '../capture/BrowserCapture'
import type { CaptureMoment } from '../capture/captureRender'
import type { BrowserTabPickDeps } from './browserTabPickDeps'
import type { PickCaptureReads } from './pickCaptureReads'
import type { ElementChain } from './pickElement'

/** The moment's facts the confirm read; the time is stamped here. */
export type CaptureReadings = Omit<CaptureMoment, 'time' | 'utcOffsetMinutes'>

type DeviceRead = NonNullable<BrowserTabPickDeps['captureDevice']>
export type DeviceReading = Awaited<ReturnType<DeviceRead>>

/**
 * The device facts of the capture: a desktop with an unknown ratio without a reader, and no ratio once the page
 * is frozen – a page function on a paused page hangs (ADR 0008).
 */
export async function readCaptureDevice(read: DeviceRead | undefined, isFrozen: () => boolean): Promise<DeviceReading> {
  if (read === undefined) return { device: { kind: 'desktop' }, pageDevicePixelRatio: null }
  const facts = await read()
  return isFrozen() ? { device: facts.device, pageDevicePixelRatio: null } : facts
}

/** A new capture with a random 128-bit id, taken at `now` (epoch ms). */
export function newCapture(readings: CaptureReadings, chain: ElementChain, reads: Pick<PickCaptureReads, 'facts' | 'hints'>, now: number): BrowserCapture {
  const time = new Date(now)
  return new BrowserCapture(randomBytes(16).toString('hex'), { ...readings, time, utcOffsetMinutes: -time.getTimezoneOffset() }, chain, {
    facts: (entry, index) => reads.facts(chain, entry, index),
    hints: (index) => reads.hints(chain, index)
  })
}
