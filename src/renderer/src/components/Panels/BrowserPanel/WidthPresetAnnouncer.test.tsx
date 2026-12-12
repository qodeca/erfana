// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The page-width live region (#499 addition, D10): a rotation says it did not
 * reload, any other change names the preset; nothing on mount or on a tab
 * switch; the same sentence twice in a row is said again.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { WidthPresetAnnouncer, widthAnnouncement, type WidthAnnounceState } from './WidthPresetAnnouncer'
import { BROWSER_TEST_IDS } from './browserTestIds'

afterEach(cleanup)

const at = (widthPreset: WidthAnnounceState['widthPreset'], patch: Partial<WidthAnnounceState> = {}): WidthAnnounceState => ({ widthPreset, erfanaPage: null, ...patch })
const region = (): HTMLElement => screen.getByTestId(BROWSER_TEST_IDS.WIDTH_ANNOUNCER)

describe('widthAnnouncement', () => {
  it('says a rotation turned without reloading, and names the preset for any other change', () => {
    expect(widthAnnouncement(at('phone'), at('phoneLandscape'))).toBe('Page width: Phone landscape (844px). Turned without reloading.')
    expect(widthAnnouncement(at('tabletLandscape'), at('tablet'))).toBe('Page width: Tablet width (768px). Turned without reloading.')
    expect(widthAnnouncement(at('phone'), at('tablet'))).toBe('Page width: Tablet width (768px).')
    expect(widthAnnouncement(at('phone'), at('full'))).toBe('Page width: Full width.')
    expect(widthAnnouncement(at('phone'), at('phone'))).toBeNull()
  })

  it('says nothing for a cancelled change (Stay): the chosen preset falls back as the reload ends', () => {
    expect(widthAnnouncement(at('tablet', { presetReloading: true }), at('phone'))).toBeNull()
    // Back to the applied preset while the reload is still under way is a choice, and is said.
    expect(widthAnnouncement(at('tablet', { presetReloading: true }), at('phone', { presetReloading: true }))).toBe('Page width: Phone width (390px).')
  })

  it('reads the context of the state before the change: a partner joining a reload, or on an Erfana page, is no rotation', () => {
    // A choice joining the reload keeps the reload under way (`presetReloading` still set).
    expect(widthAnnouncement(at('phone', { presetReloading: true }), at('phoneLandscape', { presetReloading: true }))).toBe('Page width: Phone landscape (844px).')
    expect(widthAnnouncement(at('phone', { erfanaPage: 'empty' }), at('phoneLandscape', { erfanaPage: 'empty' }))).toBe('Page width: Phone landscape (844px).')
  })
})

describe('WidthPresetAnnouncer', () => {
  it('is a polite region that says nothing on mount', () => {
    render(<WidthPresetAnnouncer tabId="t1" state={at('phone')} />)
    expect(region()).toHaveAttribute('aria-live', 'polite')
    expect(region()).toHaveTextContent('')
  })

  it('says each change of the chosen preset, and nothing for a state event that keeps it', () => {
    const { rerender } = render(<WidthPresetAnnouncer tabId="t1" state={at('phone')} />)
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('phoneLandscape')} />)
    expect(region()).toHaveTextContent('Page width: Phone landscape (844px). Turned without reloading.')
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('tablet', { presetReloading: true })} />)
    expect(region()).toHaveTextContent(/^Page width: Tablet width \(768px\)\.$/)
    const said = region().firstElementChild
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('tablet')} />)
    expect(region().firstElementChild).toBe(said)
  })

  it('says nothing after Stay at the leave-page prompt', () => {
    const { rerender } = render(<WidthPresetAnnouncer tabId="t1" state={at('phone')} />)
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('tablet', { presetReloading: true })} />)
    expect(region()).toHaveTextContent(/^Page width: Tablet width \(768px\)\.$/)
    const said = region().firstElementChild
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('phone')} />)
    expect(region().firstElementChild).toBe(said)
    expect(region()).toHaveTextContent(/^Page width: Tablet width \(768px\)\.$/)
    // The next real change is said again.
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('phoneLandscape')} />)
    expect(region()).toHaveTextContent('Page width: Phone landscape (844px). Turned without reloading.')
  })

  it('says nothing on a tab switch or when the first state arrives', () => {
    const { rerender } = render(<WidthPresetAnnouncer tabId="t1" state={null} />)
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('phone')} />)
    expect(region()).toHaveTextContent('')
    rerender(<WidthPresetAnnouncer tabId="t2" state={at('tabletLandscape')} />)
    expect(region()).toHaveTextContent('')
    // The switched-to tab's next change is said, against its own state.
    rerender(<WidthPresetAnnouncer tabId="t2" state={at('tablet')} />)
    expect(region()).toHaveTextContent('Page width: Tablet width (768px). Turned without reloading.')
  })

  it('says the same sentence again under a new key', () => {
    const { rerender } = render(<WidthPresetAnnouncer tabId="t1" state={at('phone')} />)
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('phoneLandscape')} />)
    const first = region().firstElementChild
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('phone')} />)
    rerender(<WidthPresetAnnouncer tabId="t1" state={at('phoneLandscape')} />)
    expect(region()).toHaveTextContent('Page width: Phone landscape (844px). Turned without reloading.')
    expect(region().firstElementChild).not.toBe(first)
  })
})
