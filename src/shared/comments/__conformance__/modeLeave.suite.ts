// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Leaving comment mode by keys, in both previews (plan step 4; I-1, K-19).
 * Split out of `overlay.suite.ts` for the 500-line ratchet, which still
 * re-exports it for its importers.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ModeLeaveDriver, ModeLeavePlace } from './overlayDriver'

/** Who may hold focus when Esc is pressed, for {@link runModeLeaveSuite}. */
const LEAVE_PLACES: readonly ModeLeavePlace[] = ['toggle', 'drawer', 'find', 'group']

/**
 * Leaving comment mode: the mode tab says "Esc to leave", so Esc does so from
 * anywhere in the panel, with no mouse, in both previews (plan step 4; I-1,
 * K-19). The Esc order stays menu → window → selection → comment mode → Find.
 *
 * @param name - The preview, as every case title names it.
 * @param makeDriver - A fresh driver on a laid-out panel, comment mode off. Called once per test.
 */
export function runModeLeaveSuite(name: string, makeDriver: () => ModeLeaveDriver | Promise<ModeLeaveDriver>): void {
  describe(`leaving comment mode – ${name}`, () => {
    let d: ModeLeaveDriver

    beforeEach(async () => {
      d = await makeDriver()
    })

    afterEach(async () => {
      await d.dispose()
    })

    it.each(LEAVE_PLACES)(`024-AC-001 (${name}) LVE-01 Esc with focus on %s leaves comment mode, in one press`, async place => {
      await d.modeOn()
      await d.focusOn(place)
      await d.pressEscape(place)
      expect(d.isModeOn()).toBe(false)
      expect(d.findOpen()).toBe(place === 'find')
    })

    it(`024-AC-001 (${name}) LVE-02 the second Esc in Find closes Find`, async () => {
      await d.modeOn()
      await d.focusOn('find')
      await d.pressEscape('find')
      await d.pressEscape('find')
      expect(d.findOpen()).toBe(false)
    })

    it(`024-AC-001 (${name}) LVE-03 Esc from the toggle keeps focus on the toggle`, async () => {
      await d.modeOn()
      await d.focusOn('toggle')
      await d.pressEscape('toggle')
      expect(d.focused()).toBe('toggle')
    })

    it.each(LEAVE_PLACES)(`024-AC-001 (${name}) LVE-04 comment mode off: Esc on %s stays the panel's`, async place => {
      await d.focusOn(place)
      expect(await d.pressEscape(place)).toBe(place !== 'find')
    })

    it(`024-AC-001 (${name}) LVE-05 Shift+Esc is not Esc`, async () => {
      await d.modeOn()
      await d.focusOn('toggle')
      await d.pressEscape('toggle', { shift: true })
      expect(d.isModeOn()).toBe(true)
    })

    it(`024-AC-001 (${name}) LVE-06 Esc outside the panel is not this panel's`, async () => {
      await d.modeOn()
      await d.pressEscapeOutside()
      expect(d.isModeOn()).toBe(true)
    })

    it(`024-FR-005 (${name}) LVE-07 a tab switch keeps comment mode, with no press to get it back`, async () => {
      await d.modeOn()
      await d.setTabShown(false)
      await d.setTabShown(true)
      expect(d.isModeOn()).toBe(true)
    })

    it(`024-AC-001 (${name}) LVE-08 after coming back to the tab, Esc still leaves`, async () => {
      await d.modeOn()
      await d.setTabShown(false)
      await d.setTabShown(true)
      await d.focusOn('group')
      await d.pressEscape('group')
      expect(d.isModeOn()).toBe(false)
    })
  })
}
