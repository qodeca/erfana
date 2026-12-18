// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Selected words and the menu's subject, against both previews (plan step 9;
 * I-12, I-22; #530 "Click and selection", UAT 8, 10; differences table D-51,
 * D-52). A file of its own beside `overlay.suite.ts`, as `pickerKeys.suite.ts`
 * is, because of the 500-line ratchet.
 *
 * There is no Comment chip any more, in or out of Select mode: the Select menu
 * is the one way to comment on words. In Select mode a drag selects and opens
 * nothing; a click on the selected words changes nothing, and the "…" bubble
 * opens the menu about them; a click off them lets go of them and opens
 * nothing; a right-click does nothing; Enter acts on the words while they
 * show, and with them out of view selects the outlined target first, so the
 * second Enter opens (owner decisions 2026-12-16). The click rule itself is `overlayCore/gesture` `selectModeClick`;
 * this suite proves each host follows it. Line boxes are the suite's: jsdom
 * has no layout.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OVERLAY_FIXTURE, type OverlayTargetBox, type SelectionDriver } from './overlayDriver'

const { left, top, width, height } = OVERLAY_FIXTURE.second.box
/** The selection's one line, over the centre of `second`, where the driver's right-click lands. */
const LINE: OverlayTargetBox = { left, top, width, height }
/** The line far below any view. */
const OUT_OF_VIEW: OverlayTargetBox = { ...LINE, top: 50_000 }

/**
 * Run the suite against one host.
 *
 * @param name - The preview, as every case title names it.
 * @param makeDriver - A fresh driver on a laid-out fixture, comment mode off.
 */
export function runSelectionSuite(name: string, makeDriver: () => SelectionDriver | Promise<SelectionDriver>): void {
  describe(`selected words and the menu's subject – ${name}`, () => {
    let d: SelectionDriver

    beforeEach(async () => {
      d = await makeDriver()
    })

    afterEach(async () => {
      await d.dispose()
    })

    /** No menu or window opened. */
    const nothingOpened = (): void => {
      expect(['menu', 'window']).not.toContain(d.openLayer())
    }
    /** Enter selects the outlined target and asks for nothing; Enter again opens it (owner decision 7). */
    const enterTwice = (): void => {
      const before = d.picks().length
      d.pressEnter()
      expect(d.picks()).toHaveLength(before)
      d.pressEnter()
    }

    describe('Select mode: click and selection (#530)', () => {
      beforeEach(() => {
        d.modeOn()
      })

      it(`#530 UAT 8 (${name}) SEL-01 a drag selects words and opens nothing; no Comment chip is drawn, even after the old wait`, async () => {
        d.dragSelect('second', LINE)
        await d.waitPastChipDelay()
        expect(d.selectedText()).not.toBe('')
        expect(d.selectionChipShown()).toBe(false)
        nothingOpened()
      })

      it(`#530 (${name}) SEL-02 Enter after the drag opens the menu about the words`, async () => {
        d.dragSelect('second', LINE)
        d.pressEnter()
        expect(await d.lastPickHadWords()).toBe(true)
      })

      it(`#530 (${name}) SEL-03 a click on the selected words keeps them and opens nothing; their bubble opens the menu about them`, async () => {
        d.dragSelect('second', LINE)
        d.click('second')
        nothingOpened()
        expect(d.selectedText()).not.toBe('')
        d.activateBubble()
        expect(await d.menuAboutWords()).toBe(true)
      })

      it(`#530 (${name}) SEL-04 a click off the selected words lets go of them and opens nothing; Enter is then not about them`, async () => {
        d.dragSelect('second', LINE)
        d.click('long')
        nothingOpened()
        d.pressEnter()
        expect(await d.lastPickHadWords()).toBe(false)
      })

      it(`I-12 (${name}) SEL-05 words scrolled out of view are ignored: Enter is not about them`, async () => {
        d.dragSelect('second', LINE)
        d.scrollSelection(OUT_OF_VIEW)
        enterTwice()
        expect(await d.lastPickHadWords()).toBe(false)
      })
    })

    describe('outside Select mode (#530 UAT 10)', () => {
      it(`#530 UAT 10 (${name}) SEL-12 a mouse selection draws no Comment chip, even after the old wait`, async () => {
        d.dragSelect('second', LINE)
        await d.waitPastChipDelay()
        expect(d.selectionChipShown()).toBe(false)
        nothingOpened()
      })
    })

    describe('turning the mode on with words selected (A-12)', () => {
      it(`#530 (${name}) SEL-06 words in view: the mode comes on around them, with no chip; Enter is about them`, async () => {
        d.selectWords('second', LINE)
        d.modeOn()
        expect(d.selectionChipShown()).toBe(false)
        d.pressEnter()
        expect(await d.lastPickHadWords()).toBe(true)
      })

      it(`I-12 (${name}) SEL-07 words out of view are ignored: Enter is not about them`, async () => {
        d.selectWords('second', OUT_OF_VIEW)
        d.modeOn()
        enterTwice()
        expect(await d.lastPickHadWords()).toBe(false)
      })
    })

    describe('the pointer decides the menu (I-22)', () => {
      // Owner decision 2 (2026-12-16): in Select mode a right-click does nothing; the bubble is the menu's way in.
      it(`I-22 (${name}) SEL-08 Select mode: a right-click inside the selection opens nothing and keeps the words; the bubble is about them`, async () => {
        d.selectWords('second', LINE)
        d.modeOn()
        d.rightClick('second')
        expect(d.picks()).toEqual([])
        nothingOpened()
        expect(d.selectedText()).not.toBe('')
        d.activateBubble()
        expect(await d.menuAboutWords()).toBe(true)
      })

      it(`I-22 (${name}) SEL-09 Select mode: a right-click away from the selection opens nothing; a click there makes the bubble about what is under the pointer`, async () => {
        d.selectWords('second', LINE)
        d.modeOn()
        d.rightClick('long')
        expect(d.picks()).toEqual([])
        nothingOpened()
        d.click('long')
        d.activateBubble()
        expect(await d.menuAboutWords()).toBe(false)
      })

      it(`I-22 (${name}) SEL-10 mode off: a right-click inside the selection is about the words`, async () => {
        d.selectWords('second', LINE)
        d.rightClick('second')
        expect(await d.menuAboutWords()).toBe(true)
      })

      it(`I-22 (${name}) SEL-11 mode off: a right-click away from the selection is about what is under the pointer`, async () => {
        d.selectWords('second', LINE)
        d.rightClick('long')
        expect(await d.menuAboutWords()).toBe(false)
      })
    })
  })
}
