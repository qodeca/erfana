// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import { MoreMenu, moreMenuItems, NO_CAPTURE_REASON, type MoreMenuActions, type MoreMenuFacts } from './MoreMenu'
import { PICK_SURFACE_REASON } from './WidthPresetMenu'

const actions = (): MoreMenuActions => ({
  zoom: vi.fn(),
  widthPreset: vi.fn(),
  find: vi.fn(),
  openInSystemBrowser: vi.fn(),
  devTools: vi.fn(),
  openLastCapture: vi.fn(),
  clearData: vi.fn(),
  forget: vi.fn()
})
const facts = (patch: Partial<MoreMenuFacts> = {}): MoreMenuFacts => ({ zoomPercent: 100, widthPreset: 'full', live: true, devToolsOpen: false, ...patch })
const labels = (items: ReturnType<typeof moreMenuItems>): string[] => items.filter(i => i.separator !== true).map(i => i.label)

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

describe('moreMenuItems', () => {
  it('lists the items in deck order', () => {
    expect(labels(moreMenuItems(facts(), actions()))).toEqual([
      'Full width',
      'Phone width (390px)',
      'Phone landscape (844px)',
      'Tablet width (768px)',
      'Tablet landscape (1024px)',
      'Zoom in',
      'Zoom out',
      'Zoom: 100% – reset',
      'Find in page…',
      'Open in system browser',
      'Open last capture',
      'DevTools',
      'Clear browsing data…',
      "Forget this project's browser data…"
    ])
  })

  it('marks the current page width as the checked radio choice, and only the widths are choices', () => {
    const items = moreMenuItems(facts({ widthPreset: 'tablet' }), actions()).filter(i => i.separator !== true)
    expect(items.slice(0, 5).map(i => i.checked)).toEqual([false, false, false, true, false])
    expect(items.slice(5).every(i => i.checked === undefined)).toBe(true)
  })

  it('owner UAT: the Page width items lead with the width button\'s icons, the lime check on the current one; disabled keeps them, dimmed with the item', () => {
    const { unmount } = render(<MoreMenu actions={actions()} buttonRef={createRef()} {...facts({ widthPreset: 'tabletLandscape' })} />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(widthIcons()).toEqual([
      { icon: 'lucide-monitor', turned: false, hidden: true, checkDrawn: false },
      { icon: 'lucide-smartphone', turned: false, hidden: true, checkDrawn: false },
      { icon: 'lucide-smartphone', turned: true, hidden: true, checkDrawn: false },
      { icon: 'lucide-tablet', turned: false, hidden: true, checkDrawn: false },
      { icon: 'lucide-tablet', turned: true, hidden: true, checkDrawn: true }
    ])
    unmount()
    render(<MoreMenu actions={actions()} buttonRef={createRef()} {...facts({ widthPreset: 'full', widthLocked: true })} />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(widthIcons()).toEqual([
      { icon: 'lucide-monitor', turned: false, hidden: true, checkDrawn: true },
      { icon: 'lucide-smartphone', turned: false, hidden: true, checkDrawn: false },
      { icon: 'lucide-smartphone', turned: true, hidden: true, checkDrawn: false },
      { icon: 'lucide-tablet', turned: false, hidden: true, checkDrawn: false },
      { icon: 'lucide-tablet', turned: true, hidden: true, checkDrawn: false }
    ])
    for (const item of screen.getAllByRole('menuitemradio')) {
      expect(item).toHaveAttribute('aria-disabled', 'true')
      // Disabled is a class on the item; the icon and the check inherit its colour (ContextMenu.css).
      expect(item).toHaveClass('disabled')
    }
  })

  it('exposes the current width to assistive tech when open (menuitemradio, aria-checked)', () => {
    render(<MoreMenu actions={actions()} buttonRef={createRef()} {...facts({ widthPreset: 'phone' })} />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('menuitemradio', { name: /^Phone width/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('menuitemradio', { name: 'Full width' })).toHaveAttribute('aria-checked', 'false')
  })

  it('blocks page items without a page, the zoom ends and reset at 100%, each with its reason', () => {
    const none = moreMenuItems(facts({ live: false }), actions())
    const by = (label: string): (typeof none)[number] | undefined => none.find(i => i.label === label)
    expect(by('Zoom in')).toMatchObject({ disabled: true, reason: 'Load a page first' })
    expect(by('Find in page…')).toMatchObject({ disabled: true, reason: 'Load a page first' })
    expect(by('Open in system browser')).toMatchObject({ disabled: true, reason: 'Load a page first' })
    expect(by('Zoom: 100% – reset')).toMatchObject({ disabled: true, reason: 'Already at 100%' })
    const top = moreMenuItems(facts({ zoomPercent: 500 }), actions())
    expect(top.find(i => i.label === 'Zoom in')).toMatchObject({ disabled: true, reason: 'Already at the largest zoom' })
    const bottom = moreMenuItems(facts({ zoomPercent: 25, devToolsOpen: true }), actions())
    expect(bottom.find(i => i.label === 'Zoom out')).toMatchObject({ disabled: true, reason: 'Already at the smallest zoom' })
    expect(bottom.find(i => i.label === 'Zoom: 25% – reset')?.disabled).toBeUndefined()
    expect(labels(bottom)).toContain('Show DevTools')
  })

  it('disables the Page width choices with the pick row button\'s reason while a pick menu or dialog is open (#499)', () => {
    const a = actions()
    const locked = moreMenuItems(facts({ widthPreset: 'phone', widthLocked: true }), a).filter(i => i.separator !== true)
    // All five presets, the landscape ones included.
    expect(locked.slice(0, 5).map(i => [i.disabled, i.reason])).toEqual(Array.from({ length: 5 }, () => [true, PICK_SURFACE_REASON]))
    // Still the radio group: the current width stays marked.
    expect(locked.slice(0, 5).map(i => i.checked)).toEqual([false, true, false, false, false])
    // Only the widths: the rest of More keeps working.
    expect(locked.slice(5).every(i => i.disabled !== true || i.reason !== PICK_SURFACE_REASON)).toBe(true)
    // Unlocked (the default), the device choices carry their description and are enabled.
    const open = moreMenuItems(facts({ widthLocked: false }), a).filter(i => i.separator !== true)
    expect(open.slice(0, 5).every(i => i.disabled === undefined)).toBe(true)
    expect(open[1]?.reason).toMatch(/iPhone 12 Pro/)
  })

  it('#499 addition keeps the Page width group whole (no separator inside) and its reason lines follow the tab state', () => {
    const all = moreMenuItems(facts({ widthPreset: 'phone' }), actions())
    expect(all.slice(0, 5).every(i => i.separator !== true)).toBe(true)
    expect(all[5]?.separator).toBe(true)
    const reason = (patch: Partial<MoreMenuFacts>, index: number): string | undefined => moreMenuItems(facts({ widthPreset: 'phone', ...patch }), actions())[index]?.reason
    expect(reason({}, 1)).toBe('iPhone 12 Pro – mobile, touch')
    expect(reason({}, 2)).toBe('iPhone 12 Pro – turns the device, no reload')
    expect(reason({}, 3)).toBe('iPad Mini – mobile, touch, reloads the page')
    expect(reason({ presetReloading: true }, 2)).toBe('iPhone 12 Pro – mobile, touch, joins the reload under way')
    expect(reason({ dormant: true }, 3)).toBe('iPad Mini – mobile, touch, applies to the next page')
    expect(reason({}, 0)).toBeUndefined()
  })

  it('a locked width choice does nothing when activated from the open menu', () => {
    const a = actions()
    render(<MoreMenu actions={a} buttonRef={createRef()} {...facts({ widthLocked: true })} />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const phone = screen.getByRole('menuitemradio', { name: /^Phone width/ })
    expect(phone).toHaveAttribute('aria-disabled', 'true')
    expect(phone).toHaveAccessibleDescription(PICK_SURFACE_REASON)
    fireEvent.click(phone)
    fireEvent.keyDown(phone, { key: 'Enter' })
    expect(a.widthPreset).not.toHaveBeenCalled()
  })

  it('wires every item to its action', () => {
    const a = actions()
    const items = moreMenuItems(facts({ zoomPercent: 150 }), a)
    for (const item of items) item.action()
    expect(a.widthPreset).toHaveBeenCalledWith('phone')
    expect(a.zoom).toHaveBeenCalledWith('in')
    expect(a.zoom).toHaveBeenCalledWith('out')
    expect(a.zoom).toHaveBeenCalledWith('reset')
    for (const fn of [a.find, a.openInSystemBrowser, a.devTools, a.clearData, a.forget]) expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('MoreMenu', () => {
  it('opens on click and ArrowDown, names the menu, and closes on a second click', () => {
    render(<MoreMenu {...facts()} actions={actions()} buttonRef={createRef<HTMLButtonElement>()} />)
    const button = screen.getByRole('button', { name: 'More' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    expect(screen.getByRole('menu', { name: 'More' })).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(button)
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.keyDown(button, { key: 'ArrowDown' })
    expect(screen.getByRole('menu', { name: 'More' })).toBeInTheDocument()
  })
})

describe('Open last capture (#509, plan D24, M16)', () => {
  it('is a described item before the first send: disabled, its reason drawn and tied by aria-describedby', () => {
    const acts = actions()
    render(<MoreMenu {...facts()} actions={acts} buttonRef={createRef<HTMLButtonElement>()} />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const item = screen.getByRole('menuitem', { name: 'Open last capture' })
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).toHaveClass('context-menu-item--described')
    expect(item).toHaveAccessibleDescription(NO_CAPTURE_REASON)
    fireEvent.click(item)
    expect(acts.openLastCapture).not.toHaveBeenCalled()
  })

  it('opens the last send\'s context file once there is one', () => {
    const acts = actions()
    render(<MoreMenu {...facts({ lastCapture: '.erfana/browser/captures/a.md' })} actions={acts} buttonRef={createRef<HTMLButtonElement>()} />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const item = screen.getByRole('menuitem', { name: 'Open last capture' })
    expect(item).not.toHaveAttribute('aria-disabled')
    fireEvent.click(item)
    expect(acts.openLastCapture).toHaveBeenCalledWith('.erfana/browser/captures/a.md')
  })
})

describe('MoreMenu with folded navigation tools', () => {
  it('lists them first, then a separator, then its own items', () => {
    const back = vi.fn()
    render(
      <MoreMenu
        {...facts()}
        actions={actions()}
        buttonRef={createRef<HTMLButtonElement>()}
        navItems={[{ label: 'Back', action: back }]}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    // Every item in menu order: plain items and the width choices (menuitemradio).
    const items = [...screen.getByRole('menu').querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]')]
    expect(items[0]).toHaveTextContent('Back')
    expect(items[1]).toHaveTextContent('Full width')
    expect(items[1]).toHaveAttribute('role', 'menuitemradio')
    expect(screen.getAllByRole('separator').length).toBeGreaterThan(0)
    fireEvent.click(items[0])
    expect(back).toHaveBeenCalledOnce()
  })
})

describe('MoreMenu over the still image (ADR 0011)', () => {
  it('opens once the picture is up and lets it go on close', () => {
    let show: () => void = () => undefined
    const still = { open: vi.fn((fn: () => void) => (show = fn)), close: vi.fn() }
    render(<MoreMenu {...facts()} actions={actions()} buttonRef={createRef()} still={still} />)
    const button = screen.getByRole('button', { name: 'More' })
    fireEvent.click(button)
    expect(still.open).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
    act(() => show())
    expect(screen.getByRole('menu', { name: 'More' })).toBeInTheDocument()
    fireEvent.click(button)
    expect(still.close).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
  })
})
