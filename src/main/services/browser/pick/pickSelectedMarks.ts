// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where Select mode draws what is selected (engine plan A6, `docs/engine/plan/03-app-migration.md` § 3.7, P6):
 * the surfaces `PickSelected` (`pickSelected.ts`) is given, chosen per engine.
 *
 * - **The engine has the outline patch** (`pickEngineOutline.ts` answered `present`): the selected element's line
 *   is the engine's `selected` outline, which Chromium scrolls with the element in the same frame. Nothing goes
 *   into the page – the in-page mark refuses to show, so `PickSelected` keeps to the band – and the band draws
 *   only the "…" bubble, host-drawn as the first release keeps it (O-12, card "Host-drawn bubble"). Selected
 *   words have no element: their bubble is on the band, and no engine outline is set. While the element moves – the
 *   page scrolls – the engine paints the bubble too, so it does not trail the page (`pickMovingBubble.ts`).
 * - **It has not** (stock Electron, or a build without fix 4): the in-page mark (`pickPageMark.ts`, the
 *   025-FR-054 fallback) and the band, as before.
 *
 * The in-page mark waits for the check's answer before it shows (a fresh selection asks the page first,
 * `PickSelected.toPage`), so by the time the band draws a selected element the answer is known; the band's mark
 * then reads it synchronously. On any doubt the fallback draws, and the next draw moves the line to the engine.
 */
import type { BandMark, OutlineBand } from './pickBand'
import { lineBoxesInView } from './pickElement'
import type { PickEngineOutline } from './pickEngineOutline'
import { MovingBubble, type MovingBubbleDeps } from './pickMovingBubble'
import { PickPageMark, type PageMarkContents, type PageMarkLook, type PageMarkRead, type PageMarkTarget } from './pickPageMark'
import type { PickSelectedDeps, SelectedTarget } from './pickSelectedDeps'

/** What `PickSelected` draws with: the band's mark and bubble, and the in-page mark. */
export interface SelectedMarks {
  readonly band: Pick<OutlineBand, 'available' | 'bubble' | 'mark'> | null
  readonly pageMark: Pick<PickPageMark, 'show' | 'read' | 'hover' | 'conceal' | 'remove'>
  /** Whether the page has put the in-page mark on the screen (`PickPageMark.painted`); true when there is none. */
  painted(): Promise<boolean>
  /**
   * The page draws the held element's line and bubble under the open Select menu or its dialog (true,
   * `pickHeldBubble.ts`), or they closed (false). The band's bubble goes meanwhile: nothing is read under a menu, so
   * it would stay behind when the user scrolls, and the band's window lies above the menu. Closed: what is selected
   * is drawn again.
   */
  menu(open: boolean): void
}

/**
 * The surfaces for one tab's selection.
 *
 * @param target - What is selected now (`PickSelected.target`): the element whose line the engine draws.
 * @param follow - What the engine's bubble of a moving element is placed with.
 */
export function selectedMarks(
  contents: PageMarkContents,
  track: (call: Promise<unknown>) => Promise<unknown>,
  band: OutlineBand | null | undefined,
  engine: PickEngineOutline | undefined,
  target: () => SelectedTarget | null,
  follow: Pick<PickSelectedDeps, 'reader' | 'frames'> & Pick<MovingBubbleDeps, 'clock' | 'toView'>
): SelectedMarks {
  const page = new PickPageMark(contents, track)
  const pageMark: SelectedMarks['pageMark'] = {
    // Never into the page where the engine draws the line: `PickSelected` then keeps the selection on the band. The
    // engine is asked first (once per session), so a selection made before any hover adds nothing to the page either.
    show: async (on: PageMarkTarget, look: PageMarkLook): Promise<PageMarkRead | null> =>
      engine !== undefined && (await engine.available()) ? null : page.show(on, look),
    read: (scale) => page.read(scale),
    hover: (on) => page.hover(on),
    conceal: (on) => page.conceal(on),
    remove: () => page.remove()
  }
  const moving = engine === undefined || band === undefined || band === null ? null : new MovingBubble({ band, engine, clock: follow.clock, toView: follow.toView, boxes: (node) => lineBoxesInView(follow.reader, follow.frames, node), painted: () => page.painted(true) })
  /** Set or clear the engine's `selected` outline for `mark`, and give the band what is left for it to draw. */
  const place = (on: OutlineBand, mark: BandMark | null): void => {
    const element = target()
    if (moving !== null && engine?.drawing === true && mark !== null && mark.outline !== null && element !== null) return moving.draw(mark, element.node)
    moving?.stop()
    engine?.clear('selected')
    on.mark(mark)
  }
  let latest: BandMark | null = null
  let menuOpen = false
  const draw = (mark: BandMark | null): void => {
    latest = mark
    if (menuOpen) return
    if (band === undefined || band === null) return
    place(band, mark)
    // Not asked yet (a selection made before any hover, and none through the page): ask, then draw again.
    if (engine !== undefined && engine.state.support === null && mark !== null) {
      void engine.available().then((present) => {
        if (present && latest === mark && !menuOpen) place(band, mark)
      })
    }
  }
  const drawn: SelectedMarks['band'] =
    band === undefined || band === null
      ? null
      : {
          get available() {
            return band.available
          },
          get bubble() {
            return band.bubble
          },
          mark: draw
        }
  // The engine's selected outline is painted by the page's process: a page paused before its next frame would hold
  // the selection without it (D9), so the hold waits for two frames, as for the in-page mark.
  const menu = (open: boolean): void => {
    if (open === menuOpen) return
    menuOpen = open
    if (!open) return draw(latest)
    moving?.stop()
    band?.mark(null)
  }
  return { band: drawn, pageMark, menu, painted: () => page.painted(engine !== undefined && engine.state.selected !== null) }
}
