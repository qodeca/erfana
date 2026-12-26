// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Which window's active tab is a preview (`previewActiveTabs.ts`). */
import { describe, expect, it } from 'vitest'

import { createPreviewActiveTabs } from './previewActiveTabs'

/** A window's page, which can navigate. */
function page() {
  const listeners = new Map<string, Array<() => void>>()
  const heardOn = (event: string): Array<() => void> => listeners.get(event) ?? []
  return {
    on: (event: string, listener: () => void) => listeners.set(event, [...heardOn(event), listener]),
    navigate: () => heardOn('did-navigate').forEach(listener => listener()),
    heardOn
  }
}

describe('createPreviewActiveTabs', () => {
  it('knows nothing before a report, and forgets a tab that stopped being the active one', () => {
    const tabs = createPreviewActiveTabs()
    const contents = page()
    expect(tabs.panelIn(1)).toBeNull()
    tabs.report(1, contents, { panelId: 'a', active: true })
    expect(tabs.panelIn(1)).toBe('a')
    tabs.report(1, contents, { panelId: 'a', active: false })
    expect(tabs.panelIn(1)).toBeNull()
  })

  it('a switch between two previews ends at the new one, whichever report comes first', () => {
    const tabs = createPreviewActiveTabs()
    const contents = page()
    tabs.report(1, contents, { panelId: 'a', active: true })
    tabs.report(1, contents, { panelId: 'b', active: true })
    tabs.report(1, contents, { panelId: 'a', active: false })
    expect(tabs.panelIn(1)).toBe('b')
  })

  it('keeps windows apart', () => {
    const tabs = createPreviewActiveTabs()
    tabs.report(1, page(), { panelId: 'a', active: true })
    tabs.report(2, page(), { panelId: 'b', active: true })
    tabs.forgetWindow(1)
    expect([tabs.panelIn(1), tabs.panelIn(2)]).toEqual([null, 'b'])
  })

  it("a reload of Erfana's window ends its record: the old page never says its tab is gone", () => {
    const tabs = createPreviewActiveTabs()
    const contents = page()
    tabs.report(1, contents, { panelId: 'a', active: true })
    contents.navigate()
    expect(tabs.panelIn(1)).toBeNull()
    tabs.report(1, contents, { panelId: 'a', active: true })
    expect(tabs.panelIn(1)).toBe('a')
    expect(contents.heardOn('did-navigate')).toHaveLength(1)
  })
})
