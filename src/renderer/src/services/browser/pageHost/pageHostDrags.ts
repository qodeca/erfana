// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * When the `<webview>` pages must let the pointer through to Erfana (engine plan A10, the "tab drag blocked"
 * spike defect and G-27's stuck tree drag). While this says so, the page host marks every page click-through
 * (`pageHostLayer.css`, `data-dragging`), so a release main hands back from a page
 * (`src/main/services/browser/webview/strayRelease.ts`) lands on Erfana's own element under it, not on the page.
 *
 * - **A press that starts in Erfana's window** (a project-tree drag, a splitter, a text selection): until it is
 *   released. A press in a page never reaches this document, so a page's own drags are untouched.
 * - **An HTML drag from Erfana's window**: from `dragstart` to `dragend` or `drop`. A `dragstart` that a
 *   listener cancels starts no drag and ends with no `dragend` – dockview cancels every tab's, as Erfana turns
 *   its drag and drop off – so a cancelled one ends at once; any pointer event that reaches the window ends it
 *   too, as none does while a real drag runs. Before this, pressing a tab and moving onto a page left the
 *   pages marked click-through for good (measured on the own engine).
 */

/** Calls `changed` with whether the pages must let the pointer through, each time that changes. */
export function watchErfanaDrags(doc: Document, changed: (through: boolean) => void): void {
  let pressed = false
  let dragging = false
  let last = false
  const update = (): void => {
    const through = pressed || dragging
    if (through === last) return
    last = through
    changed(through)
  }
  const capture = { capture: true }
  doc.addEventListener('pointerdown', () => {
    pressed = true
    dragging = false
    update()
  }, capture)
  // No pointer event reaches the window while an HTML drag runs: one that does means no drag is running. A move
  // with no button held ends a press whose release never reached the window.
  doc.addEventListener('pointermove', (event) => {
    if (!dragging && !(pressed && event.buttons === 0)) return
    dragging = false
    if (event.buttons === 0) pressed = false
    update()
  }, capture)
  const released = (): void => {
    pressed = false
    dragging = false
    update()
  }
  doc.addEventListener('pointerup', released, capture)
  doc.addEventListener('pointercancel', () => {
    // A drag that starts cancels its press: the drag carries on from here.
    pressed = false
    update()
  }, capture)
  doc.addEventListener('dragstart', () => {
    dragging = true
    update()
  }, capture)
  // Last to hear a `dragstart`: a cancelled one starts no drag, and gets no `dragend`.
  doc.addEventListener('dragstart', (event) => {
    if (!event.defaultPrevented) return
    dragging = false
    update()
  })
  doc.addEventListener('dragend', released, capture)
  doc.addEventListener('drop', released, capture)
  doc.defaultView?.addEventListener('blur', released)
}
