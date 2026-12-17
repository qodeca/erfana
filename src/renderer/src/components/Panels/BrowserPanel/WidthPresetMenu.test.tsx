// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { WidthPresetMenu, widthMenuItems } from './WidthPresetMenu'
import { presetText, widthButtonName } from './widthPreset.logic'

let portalRoot: HTMLDivElement
beforeEach(() => {
  portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
})
afterEach(() => {
  cleanup()
  portalRoot.remove()
})

/** The open menu's five width items: their icon (lucide class), whether it is turned, and whether the lime check shows. */
function widthIcons(): Array<{ icon: string | undefined; turned: boolean; hidden: boolean; checkDrawn: boolean }> {
  return screen.getAllByRole('menuitemradio').map(item => {
    const slot = item.querySelector('.context-menu-icon')
    const svg = slot?.querySelector('svg')
    return {
      icon: [...(svg?.classList ?? [])].find(c => c.startsWith('lucide-')),
      turned: svg?.classList.contains('erf-brw-width__icon--landscape') ?? false,
      hidden: slot?.getAttribute('aria-hidden') === 'true',
      checkDrawn: item.querySelector('.context-menu-check svg') !== null
    }
  })
}

describe('widthMenuItems (025-FR-012)', () => {
  it('lists the five presets with a separator between Full width and each device, the reason on the device ones, and chooses on action', () => {
    const choose = vi.fn()
    const entries = widthMenuItems('phone', choose)
    expect(entries.map(i => (i.separator === true ? '|' : i.label))).toEqual([
      'Full width',
      '|',
      'Phone width (390px)',
      'Phone landscape (844px)',
      '|',
      'Tablet width (768px)',
      'Tablet landscape (1024px)'
    ])
    const items = entries.filter(i => i.separator !== true)
    const tablet = 'iPad Mini – mobile, touch, reloads the page'
    expect(items.map(i => i.reason)).toEqual([undefined, 'iPhone 12 Pro – mobile, touch', 'iPhone 12 Pro – turns the device, no reload', tablet, tablet])
    items[3].action()
    expect(choose).toHaveBeenCalledWith('tablet')
    items[4].action()
    expect(choose).toHaveBeenCalledWith('tabletLandscape')
    expect(items.map(i => i.checked)).toEqual([false, true, false, false, false])
    // Every entry is wired, the separators to nothing: only the five choices choose.
    choose.mockClear()
    for (const entry of entries) entry.action()
    expect(choose.mock.calls.map(c => c[0])).toEqual(['full', 'phone', 'phoneLandscape', 'tablet', 'tabletLandscape'])
  })

  it('#499 addition: the reason lines follow a reload in flight and an Erfana page', () => {
    const reasons = (ctx: { reloading: boolean; dormant: boolean }): Array<string | undefined> =>
      widthMenuItems('tablet', vi.fn(), ctx).filter(i => i.separator !== true).map(i => i.reason)
    expect(reasons({ reloading: true, dormant: false })[4]).toBe('iPad Mini – mobile, touch, joins the reload under way')
    expect(reasons({ reloading: false, dormant: true })[4]).toBe('iPad Mini – mobile, touch, applies to the next page')
  })
})

describe('WidthPresetMenu', () => {
  it('#508 names the icon-only button with the preset and its width, and opens the menu, which closes after a choice', () => {
    const choose = vi.fn()
    render(<WidthPresetMenu preset="tablet" onChoose={choose} />)
    const button = screen.getByRole('button', { name: 'Page width: Tablet width, 768px' })
    expect(button).toHaveAttribute('aria-haspopup', 'menu')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    // Icon only: the preset's words are in the name and the tooltip, never drawn on the button (#508).
    expect(button).toHaveTextContent('')
    expect(button.querySelector('svg.lucide-tablet')).not.toBeNull()
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    // The current choice is exposed, not only drawn (menuitemradio, aria-checked).
    expect(screen.getByRole('menuitemradio', { name: /^Tablet width/ })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Full width' }))
    expect(choose).toHaveBeenCalledWith('full')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('#497 #530 says the shrink-to-fit scale in the name and as "scaled to" in the tooltip, never as text on the button; nothing at scale 1', () => {
    const { rerender } = render(<WidthPresetMenu preset="tablet" fitScale={300 / 768} onChoose={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Page width: Tablet width, 768px, 39%' })
    expect(button).toHaveTextContent('')
    expect(button).toHaveAttribute('data-tip', 'Page width: Tablet width, 768px · scaled to 39%')
    expect(button).toHaveAttribute('aria-description', 'Page width: Tablet width, 768px · scaled to 39%')
    rerender(<WidthPresetMenu preset="tablet" onChoose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Page width: Tablet width, 768px' })).toBeInTheDocument()
  })

  it('#508 words the name as the issue does: preset, width, scale, then ", width only"', () => {
    expect(widthButtonName('phoneLandscape', 72, undefined)).toBe('Page width: Phone landscape, 844px, 72%')
    expect(widthButtonName('phoneLandscape', 72, 'widthOnly')).toBe('Page width: Phone landscape, 844px, 72%, width only')
    expect(widthButtonName('full', null, undefined)).toBe('Page width: Full width')
    expect(presetText('tabletLandscape')).toBe('Tablet landscape, 1024px')
    expect(presetText('full')).toBe('Full width')
  })

  it('#499 aria-disabled while a pick menu or dialog is open: reached by the keyboard, opens nothing, says why', () => {
    const choose = vi.fn()
    const still = { open: vi.fn(), close: vi.fn(), active: false }
    render(<WidthPresetMenu preset="phone" onChoose={choose} still={still as never} disabled />)
    // The accessible name carries the reason, so a screen reader says why it does nothing.
    const button = screen.getByRole('button', { name: 'Page width: Phone width, 390px. Close the menu to change the page width' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    button.focus()
    expect(button).toHaveFocus()
    fireEvent.click(button)
    fireEvent.keyDown(button, { key: 'ArrowDown' })
    expect(still.open).not.toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(button.getAttribute('aria-description')).toContain('Close the menu to change the page width')
    expect(button.getAttribute('data-tip')).toContain('Close the menu to change the page width')
    expect(choose).not.toHaveBeenCalled()
  })

  it('survives a still image that shows the menu after the button went away', () => {
    let show: () => void = () => undefined
    const still = { open: vi.fn((s: () => void) => (show = s)), close: vi.fn(), active: false }
    const { unmount } = render(<WidthPresetMenu preset="full" onChoose={vi.fn()} still={still as never} />)
    fireEvent.click(screen.getByRole('button', { name: 'Page width: Full width' }))
    unmount()
    expect(() => show()).not.toThrow()
  })

  it('opens with ArrowDown and over the still image when one is given, releasing it on close', () => {
    const still = { open: vi.fn((show: () => void) => show()), close: vi.fn(), active: false }
    render(<WidthPresetMenu preset="full" onChoose={vi.fn()} still={still as never} />)
    const button = screen.getByRole('button', { name: 'Page width: Full width' })
    fireEvent.keyDown(button, { key: 'ArrowDown' })
    expect(still.open).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('menu', { name: 'Page width' })).toBeInTheDocument()
    fireEvent.keyDown(button, { key: 'ArrowDown' })
    fireEvent.keyDown(button, { key: 'Enter' })
    expect(still.open).toHaveBeenCalledTimes(1)
    fireEvent.click(button)
    expect(still.close).toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('#499 addition names the preset on the tooltip\'s first line for all five, and turns the icon for the landscape ones', () => {
    for (const [preset, label, turned] of [
      ['full', 'Full width', false],
      ['phone', 'Phone width, 390px', false],
      ['phoneLandscape', 'Phone landscape, 844px', true],
      ['tablet', 'Tablet width, 768px', false],
      ['tabletLandscape', 'Tablet landscape, 1024px', true]
    ] as const) {
      const { unmount } = render(<WidthPresetMenu preset={preset} onChoose={vi.fn()} />)
      const button = screen.getByRole('button', { name: `Page width: ${label}` })
      expect(button.getAttribute('data-tip')?.split('\n')[0], preset).toBe(`Page width: ${label}`)
      expect(button.querySelector('svg')?.classList.contains('erf-brw-width__icon--landscape'), preset).toBe(turned)
      unmount()
    }
  })

  it('#499 addition names a scaled landscape preset with its percent', () => {
    render(<WidthPresetMenu preset="phoneLandscape" fitScale={0.48} onChoose={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Page width: Phone landscape, 844px, 48%' })
    expect(button).toHaveAttribute('data-tip', 'Page width: Phone landscape, 844px · scaled to 48%')
  })

  it('#499 addition: the open menu has 5 radios and 2 separators; typeahead P, P, T, T lands on both orientations of each device', () => {
    render(<WidthPresetMenu preset="tabletLandscape" onChoose={vi.fn()} />)
    const button = screen.getByRole('button', { name: /^Page width: / })
    fireEvent.keyDown(button, { key: 'ArrowDown' })
    const menu = screen.getByRole('menu', { name: 'Page width' })
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(5)
    expect(screen.getAllByRole('separator')).toHaveLength(2)
    expect(screen.getByRole('menuitemradio', { name: /^Tablet landscape/ })).toHaveAttribute('aria-checked', 'true')
    // A pause before T, as a user makes: a new letter within the typeahead window would extend the search ("pt").
    let now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    for (const [key, name, pause] of [
      ['p', /^Phone width/, 0],
      ['p', /^Phone landscape/, 0],
      ['t', /^Tablet width/, 10_000],
      ['t', /^Tablet landscape/, 0]
    ] as const) {
      now += pause
      fireEvent.keyDown(document.activeElement ?? menu, { key })
      expect(document.activeElement, key).toBe(screen.getByRole('menuitemradio', { name }))
    }
    clock.mockRestore()
  })

  it('owner UAT: each choice leads with the button\'s icon for its preset (landscape turned, hidden from assistive tech); the lime check marks the current one', () => {
    render(<WidthPresetMenu preset="phoneLandscape" onChoose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /^Page width: / }))
    expect(widthIcons()).toEqual([
      { icon: 'lucide-monitor', turned: false, hidden: true, checkDrawn: false },
      { icon: 'lucide-smartphone', turned: false, hidden: true, checkDrawn: false },
      { icon: 'lucide-smartphone', turned: true, hidden: true, checkDrawn: true },
      { icon: 'lucide-tablet', turned: false, hidden: true, checkDrawn: false },
      { icon: 'lucide-tablet', turned: true, hidden: true, checkDrawn: false }
    ])
    // The icons add nothing to the names: each item is still named by its label alone.
    expect(screen.getByRole('menuitemradio', { name: 'Full width' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('menuitemradio', { name: /^Phone landscape/ })).toHaveAttribute('aria-checked', 'true')
  })

  it('#499 #508 says "width only" in the name and why in the tooltip when device mode could not start – no text on the button', () => {
    const { rerender } = render(<WidthPresetMenu preset="phone" deviceNote="widthOnly" onChoose={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Page width: Phone width, 390px, width only' })
    expect(button).toHaveTextContent('')
    expect(button).toHaveAttribute('data-tip', 'Page width: Phone width, 390px · Width only\nDevice mode could not start – the page is shown at the preset width only')
    rerender(<WidthPresetMenu preset="phone" deviceNote="widthOnly" fitScale={0.5} onChoose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Page width: Phone width, 390px, 50%, width only' })).toHaveTextContent('')
    rerender(<WidthPresetMenu preset="phone" onChoose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Page width: Phone width, 390px' })).toBeInTheDocument()
  })

  it('#530 A19: a dropdown button – the preset icon and a caret, widened for the caret, open state on the button', () => {
    render(<WidthPresetMenu preset="phone" onChoose={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Page width: Phone width, 390px' })
    expect(button).toHaveClass('erf-brw-drop')
    expect(button.querySelector('svg.lucide-smartphone')).not.toBeNull()
    expect(button.querySelector('svg.erf-brw-drop__caret')).not.toBeNull()
    expect(button.lastElementChild).toHaveClass('erf-brw-drop__caret')
    fireEvent.keyDown(button, { key: 'ArrowUp' })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    // ↑ opens on the last choice (Menu card).
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: /^Tablet landscape/ }))
  })

  it('#530: lets its still image go when it unmounts while open (the row moved it into "…")', () => {
    const still = { open: vi.fn((show: () => void) => show()), close: vi.fn() }
    const { unmount } = render(<WidthPresetMenu preset="full" onChoose={vi.fn()} still={still} />)
    fireEvent.click(screen.getByRole('button', { name: 'Page width: Full width' }))
    expect(screen.getByRole('menu', { name: 'Page width' })).toBeInTheDocument()
    unmount()
    expect(still.close).toHaveBeenCalledOnce()
  })
})
