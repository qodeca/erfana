// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'

const { logger } = vi.hoisted(() => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../LoggingService', () => ({ logger }))

import { PICK_OBJECT_GROUP } from '../cdp/cdpPinned'
import { PickReader } from './pickCdp'
import { PickFrames } from './pickFrames'
import { DEFAULT_CURSOR_CSS, PickModeSwitch, type ModeSwitchContents } from './pickModeSwitch'
import { FakePickCdp, frameTarget } from './__test-helpers__/fakePickCdp'

function contents(): ModeSwitchContents & { inserted: string[]; removed: string[]; destroyed: boolean } {
  return {
    inserted: [],
    removed: [],
    destroyed: false,
    isDestroyed() {
      return this.destroyed
    },
    async insertCSS(css, options) {
      this.inserted.push(`${options?.cssOrigin ?? ''}:${css}`)
      return 'key-1'
    },
    async removeInsertedCSS(key) {
      this.removed.push(key)
    }
  }
}

function setup() {
  const cdp = new FakePickCdp()
  cdp.targets.push(frameTarget('S1', 'F1'))
  const reader = new PickReader(cdp)
  const page = contents()
  return { cdp, page, sw: new PickModeSwitch(cdp, reader, new PickFrames(cdp, reader), page) }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('PickModeSwitch (025-FR-025)', () => {
  it('on: enables the pick domains, focus emulation on every frame target, and the default cursor at user origin (S-11, #507)', async () => {
    const { cdp, page, sw } = setup()
    await sw.on(() => true)
    await flush()
    expect(cdp.enabled).toBe(1)
    expect(cdp.calls('Emulation.setFocusEmulationEnabled').map((c) => [c.sessionKey, c.params])).toEqual([
      ['', { enabled: true }],
      ['S1', { enabled: true }]
    ])
    expect(page.inserted).toEqual([`user:${DEFAULT_CURSOR_CSS}`])
  })

  it('on: suspends touch before it enables anything, and stops there when pick mode went off meanwhile (#499)', async () => {
    const cdp = new FakePickCdp()
    const reader = new PickReader(cdp)
    const order: string[] = []
    const touch = async (suspended: boolean): Promise<void> => {
      order.push(`touch ${suspended}`, `enabled ${cdp.enabled}`)
    }
    await new PickModeSwitch(cdp, reader, new PickFrames(cdp, reader), contents(), touch).on(() => true)
    expect(order).toEqual(['touch true', 'enabled 0'])
    expect(cdp.enabled).toBe(1)
    const page = contents()
    await new PickModeSwitch(cdp, reader, new PickFrames(cdp, reader), page, touch).on(() => false)
    expect(cdp.enabled).toBe(1)
    expect(page.inserted).toEqual([])
  })

  it('starting and ready(): true and pending from on() until the domains are on, then false and resolved (plan D29)', async () => {
    const cdp = new FakePickCdp()
    const reader = new PickReader(cdp)
    let release: () => void = () => undefined
    const sw = new PickModeSwitch(cdp, reader, new PickFrames(cdp, reader), contents(), () => new Promise<void>((r) => (release = r)))
    expect(sw.starting).toBe(false)
    await expect(sw.ready()).resolves.toBeUndefined()
    const on = sw.on(() => true)
    let ready = false
    void sw.ready().then(() => (ready = true))
    await flush()
    expect(sw.starting).toBe(true)
    expect(ready).toBe(false)
    release()
    await on
    await flush()
    expect(ready).toBe(true)
    expect(sw.starting).toBe(false)
    expect(cdp.enabled).toBe(1)
  })

  it('an earlier on() that ends while a later one still runs leaves starting and ready() with the later one', async () => {
    const cdp = new FakePickCdp()
    const reader = new PickReader(cdp)
    const releases: Array<() => void> = []
    const sw = new PickModeSwitch(cdp, reader, new PickFrames(cdp, reader), contents(), () => new Promise<void>((r) => releases.push(r)))
    const first = sw.on(() => true)
    const second = sw.on(() => true)
    await flush()
    expect(releases).toHaveLength(2)
    releases[0]()
    await first
    expect(sw.starting).toBe(true)
    let ready = false
    void sw.ready().then(() => (ready = true))
    await flush()
    expect(ready).toBe(false)
    releases[1]()
    await second
    await flush()
    expect(sw.starting).toBe(false)
    expect(ready).toBe(true)
  })

  it('ready() never rejects, even when turning on failed', async () => {
    const cdp = new FakePickCdp()
    const reader = new PickReader(cdp)
    const sw = new PickModeSwitch(cdp, reader, new PickFrames(cdp, reader), contents(), () => Promise.reject(new Error('touch gone')))
    const on = sw.on(() => true)
    const ready = sw.ready()
    await expect(on).rejects.toThrow('touch gone')
    await expect(ready).resolves.toBeUndefined()
    expect(sw.starting).toBe(false)
  })

  it('#507 the cursor rule forces the default arrow over every element and its generated content, links included', () => {
    expect(DEFAULT_CURSOR_CSS).toBe('*, *::before, *::after { cursor: default !important }')
    expect(DEFAULT_CURSOR_CSS).not.toContain('crosshair')
  })

  it('logs a failure to enable the domains and carries on', async () => {
    const { cdp, sw } = setup()
    cdp.enableError = new Error('refused')
    await sw.on(() => true)
    expect(logger.warn).toHaveBeenCalledWith('Browser pick: the pick domains could not be enabled', { error: 'Error: refused' })
  })

  it('removes a cursor rule that lands after pick mode already went off', async () => {
    const { page, sw } = setup()
    let on = true
    const insert = page.insertCSS.bind(page)
    // Pick mode goes off while the rule is being inserted.
    page.insertCSS = async (css, options) => {
      on = false
      return insert(css, options)
    }
    await sw.on(() => on)
    await flush()
    expect(page.removed).toEqual(['key-1'])
  })

  it('an off while the pick domains are being enabled leaves no focus emulation on and no cursor rule (F-03)', async () => {
    const { cdp, page, sw } = setup()
    let on = true
    let enable: () => void = () => undefined
    const enabled = new Promise<void>((r) => (enable = r))
    const realEnable = cdp.enablePickDomains.bind(cdp)
    cdp.enablePickDomains = async () => {
      await enabled
      return realEnable()
    }
    const turningOn = sw.on(() => on)
    await flush()
    on = false
    enable()
    await turningOn
    await sw.off()
    await flush()
    expect(cdp.calls('Emulation.setFocusEmulationEnabled').filter((c) => (c.params as { enabled: boolean }).enabled)).toEqual([])
    expect(page.inserted).toEqual([])
  })

  it('off: removes the cursor rule, turns focus emulation off, releases handles and disables the domains', async () => {
    const { cdp, page, sw } = setup()
    await sw.on(() => true)
    await flush()
    cdp.sent.length = 0
    await sw.off()
    expect(page.removed).toEqual(['key-1'])
    expect(cdp.sent.map((c) => `${c.sessionKey}:${c.method}`)).toEqual([
      ':Emulation.setFocusEmulationEnabled',
      'S1:Emulation.setFocusEmulationEnabled',
      ':Runtime.releaseObjectGroup',
      'S1:Runtime.releaseObjectGroup'
    ])
    expect(cdp.calls('Runtime.releaseObjectGroup')[0].params).toEqual({ objectGroup: PICK_OBJECT_GROUP })
    expect(cdp.disabled).toBe(1)
  })

  it('off on a detached session or a destroyed page sends nothing it cannot', async () => {
    const { cdp, page, sw } = setup()
    await sw.on(() => true)
    await flush()
    page.destroyed = true
    cdp.attached = false
    cdp.sent.length = 0
    await sw.off()
    expect(page.removed).toEqual([])
    expect(cdp.sent).toEqual([])
    expect(cdp.disabled).toBe(0)
  })

  it('never rejects when the cursor rule cannot be inserted or removed', async () => {
    const { page, sw } = setup()
    page.insertCSS = async () => Promise.reject(new Error('destroyed'))
    await expect(sw.on(() => true)).resolves.toBeUndefined()
    await flush()
    // The rule lands after pick mode went off, and its removal fails: still no rejection.
    const late = setup()
    let lateOn = true
    const lateInsert = late.page.insertCSS.bind(late.page)
    late.page.insertCSS = async (css, options) => {
      lateOn = false
      return lateInsert(css, options)
    }
    late.page.removeInsertedCSS = async () => Promise.reject(new Error('destroyed'))
    await expect(late.sw.on(() => lateOn)).resolves.toBeUndefined()
    await flush()
    const stuck = setup()
    await stuck.sw.on(() => true)
    await flush()
    stuck.page.removeInsertedCSS = async () => Promise.reject(new Error('destroyed'))
    await expect(stuck.sw.off()).resolves.toBeUndefined()
  })

  it('turns focus emulation on for one frame that attaches later, and ignores a refusal', async () => {
    const { cdp, sw } = setup()
    cdp.handle('Emulation.setFocusEmulationEnabled', () => {
      throw new Error('gone')
    })
    sw.focusEmulation('S2', true)
    await flush()
    expect(cdp.calls('Emulation.setFocusEmulationEnabled')).toEqual([{ method: 'Emulation.setFocusEmulationEnabled', params: { enabled: true }, sessionKey: 'S2' }])
  })
})
