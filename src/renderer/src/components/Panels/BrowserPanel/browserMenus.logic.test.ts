// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import {
  canZoom,
  CONTEXT_ACTION_LABELS,
  contextActionShortcut,
  drawnPercent,
  findCount,
  fitPercent,
  linkMenuName,
  pageMenuEntries,
  pageViewPointInWindow,
  widthPresetItems
} from './browserMenus.logic'
import { presetChange, WIDTH_PRESET_IDS, type WidthPresetId } from '../../../../../shared/browser/widthPresets'

describe('browserMenus.logic', () => {
  it('pageViewPointInWindow: a page view narrower than the area is centred in it; one as wide or wider fills it (plan D12)', () => {
    const area = { left: 100, top: 50, width: 600 }
    expect(pageViewPointInWindow({ x: 40, y: 30 }, area, 390)).toEqual({ x: 100 + 105 + 40, y: 80 })
    expect(pageViewPointInWindow({ x: 40, y: 30 }, area, 599)).toEqual({ x: 140.5, y: 80 })
    expect(pageViewPointInWindow({ x: 40, y: 30 }, area, 600)).toEqual({ x: 140, y: 80 })
    expect(pageViewPointInWindow({ x: 40, y: 30 }, area, 1024)).toEqual({ x: 140, y: 80 })
    expect(pageViewPointInWindow({ x: 0, y: 0 }, area, 0)).toEqual({ x: 400, y: 50 })
  })

  it('#497 fitPercent: whole percent within 1–99 while scaled, null at scale 1 or without one', () => {
    expect(fitPercent(0.7234)).toBe(72)
    expect(fitPercent(0.999)).toBe(99)
    expect(fitPercent(0.001)).toBe(1)
    expect(fitPercent(1)).toBeNull()
    expect(fitPercent(undefined)).toBeNull()
    expect(fitPercent(Number.NaN)).toBeNull()
  })

  it('#497 drawnPercent: the zoom times the shrink-to-fit scale', () => {
    expect(drawnPercent(null)).toBe(100)
    expect(drawnPercent({ zoomPercent: 125 })).toBe(125)
    expect(drawnPercent({ zoomPercent: 125, fitScale: 0.5 })).toBe(62.5)
  })

  it('names the page menu pick item in Select mode words (#507)', () => {
    expect(CONTEXT_ACTION_LABELS.pickThisElement).toBe('Select this element')
    expect(Object.values(CONTEXT_ACTION_LABELS).some((label) => /\bpick\b/i.test(label))).toBe(false)
  })

  it('hints the page menu keys per platform; Select this element has none', () => {
    expect(contextActionShortcut('back', true)).toBe('⌘[')
    expect(contextActionShortcut('back', false)).toBe('Alt+←')
    expect(contextActionShortcut('forward', false)).toBe('Alt+→')
    expect(contextActionShortcut('forward', true)).toBe('⌘]')
    expect(contextActionShortcut('reload', false)).toBe('Ctrl+R')
    expect(contextActionShortcut('copy', true)).toBe('⌘C')
    expect(contextActionShortcut('paste', true)).toBe('⌘V')
    expect(contextActionShortcut('selectAll', false)).toBe('Ctrl+A')
    expect(contextActionShortcut('inspect', true)).toBe('F12')
    expect(contextActionShortcut('pickThisElement', true)).toBeUndefined()
    expect(contextActionShortcut('openLinkInNewTab', true)).toBeUndefined()
  })

  it('puts a separator between groups', () => {
    expect(pageMenuEntries(['back', 'forward', 'reload', 'copy', 'openLinkInNewTab', 'inspect'])).toEqual([
      { separator: false, action: 'back' },
      { separator: false, action: 'forward' },
      { separator: false, action: 'reload' },
      { separator: true },
      { separator: false, action: 'copy' },
      { separator: true },
      { separator: false, action: 'openLinkInNewTab' },
      { separator: true },
      { separator: false, action: 'inspect' }
    ])
    expect(pageMenuEntries([])).toEqual([])
  })

  it('names the link host, a local file and a non-web link', () => {
    expect(linkMenuName(null)).toBeUndefined()
    expect(linkMenuName({ kind: 'web', scheme: null, subdomain: 'www.', registrableDomain: 'a.test', port: null, punycode: false })).toBe('www.a.test')
    expect(linkMenuName({ kind: 'file' })).toBe('Local file')
    expect(linkMenuName({ kind: 'nonWeb', scheme: 'mailto' })).toBe('mailto: link – opens your email app')
    expect(linkMenuName({ kind: 'nonWeb', scheme: 'zoommtg' })).toBe('zoommtg: link – opens another app')
  })

  describe('widthPresetItems (#499 addition, plan-landscape § 1.1)', () => {
    const live = { reloading: false, dormant: false }
    const reasons = (current: WidthPresetId, ctx = live): Array<string | undefined> => widthPresetItems(current, ctx).map(i => i.reason)

    it('lists Full width first, rotation partners together, grouped by the identity they present', () => {
      const items = widthPresetItems('full', live)
      expect(items.map(i => i.id)).toEqual(['full', 'phone', 'phoneLandscape', 'tablet', 'tabletLandscape'])
      expect(items.map(i => i.group)).toEqual(['full', 'phone', 'phone', 'tablet', 'tablet'])
      expect(items.map(i => i.label)).toEqual(['Full width', 'Phone width (390px)', 'Phone landscape (844px)', 'Tablet width (768px)', 'Tablet landscape (1024px)'])
    })

    it('reload: every device preset from Full width; the other device from a device preset', () => {
      const phone = 'iPhone 12 Pro – mobile, touch, reloads the page'
      const tablet = 'iPad Mini – mobile, touch, reloads the page'
      expect(reasons('full')).toEqual([undefined, phone, phone, tablet, tablet])
      expect(reasons('phoneLandscape').slice(3)).toEqual([tablet, tablet])
    })

    it('rotate: the partner of the current device preset turns it in place; the current one names the device only', () => {
      expect(reasons('phone')).toEqual([undefined, 'iPhone 12 Pro – mobile, touch', 'iPhone 12 Pro – turns the device, no reload', 'iPad Mini – mobile, touch, reloads the page', 'iPad Mini – mobile, touch, reloads the page'])
      expect(reasons('tabletLandscape').slice(1)).toEqual([
        'iPhone 12 Pro – mobile, touch, reloads the page',
        'iPhone 12 Pro – mobile, touch, reloads the page',
        'iPad Mini – turns the device, no reload',
        'iPad Mini – mobile, touch'
      ])
    })

    it('dormant: on one of Erfana\'s own pages every other device preset applies to the next page', () => {
      expect(reasons('phone', { reloading: false, dormant: true })).toEqual([
        undefined,
        'iPhone 12 Pro – mobile, touch',
        'iPhone 12 Pro – mobile, touch, applies to the next page',
        'iPad Mini – mobile, touch, applies to the next page',
        'iPad Mini – mobile, touch, applies to the next page'
      ])
    })

    it('joinReload: while a preset reload is in flight every other device preset joins it, a partner too', () => {
      expect(reasons('tablet', { reloading: true, dormant: false })).toEqual([
        undefined,
        'iPhone 12 Pro – mobile, touch, joins the reload under way',
        'iPhone 12 Pro – mobile, touch, joins the reload under way',
        'iPad Mini – mobile, touch',
        'iPad Mini – mobile, touch, joins the reload under way'
      ])
    })

    it('says the outcome main applies for every pair (presetChange is the one rule)', () => {
      for (const current of WIDTH_PRESET_IDS) {
        for (const ctx of [live, { reloading: true, dormant: false }, { reloading: false, dormant: true }]) {
          for (const item of widthPresetItems(current, ctx)) {
            if (item.id === 'full') continue
            const outcome = presetChange(current, item.id, ctx)
            const expected = { none: /– mobile, touch$/, reload: /reloads the page$/, rotate: /turns the device, no reload$/, dormant: /applies to the next page$/, joinReload: /joins the reload under way$/ }[outcome]
            expect(item.reason, `${current} → ${item.id}`).toMatch(expected)
          }
        }
      }
    })
  })

  it('knows the zoom ends and writes the find count', () => {
    expect(canZoom(500, 'in')).toBe(false)
    expect(canZoom(25, 'out')).toBe(false)
    expect(canZoom(100, 'in')).toBe(true)
    expect(findCount(undefined)).toBe('')
    expect(findCount({ active: 2, total: 3 })).toBe('2 of 3')
  })
})
