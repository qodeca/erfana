// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The boxes of the selected element, line by line, for the press test of `PickSelected` (`pickSelected.ts`).
 *
 * An inline element that wraps has one box per line, and the engine outlines those. The one box around them also
 * holds the empty part before the first line and after the last one, where a press is on another element.
 *
 * The lines are kept as last read and moved with the element, so a scroll asks for nothing more. While they are not
 * known, or the element has another size than they had, the one box counts.
 */
import { onBox } from './pickBubble'
import type { PickNode } from './pickCdp'
import { lineBoxesInView } from './pickElement'
import { boundsOf, type Box, type Point } from './pickGeometry'
import { sameSize, type PickSelectedDeps } from './pickSelectedDeps'

export class SelectedLines {
  private lines: readonly Box[] = []
  /** The box around {@link lines}, at the same read. */
  private bounds: Box | null = null
  /** Bumped by every read: an older one that answers later is dropped. */
  private turn = 0

  /** Read the lines of `node`. Never rejects. */
  async read(deps: Pick<PickSelectedDeps, 'reader' | 'frames'>, node: PickNode): Promise<void> {
    const turn = ++this.turn
    const boxes = await lineBoxesInView(deps.reader, deps.frames, node)
    if (turn !== this.turn) return
    this.lines = boxes.filter((box) => box.width > 0 && box.height > 0)
    this.bounds = boundsOf(this.lines)
  }

  /** Read them again when the element, now at `box`, has another size than they had. */
  follow(deps: Pick<PickSelectedDeps, 'reader' | 'frames'>, node: PickNode, box: Box | null): void {
    if (box !== null && !this.fit(box)) void this.read(deps, node)
  }

  /** Whether `point` (page view DIP) is on the element, whose box is now `box` (layout viewport, CSS px). */
  at(point: Point, box: Box, toView: (box: Box) => Box): boolean {
    const bounds = this.bounds
    if (bounds === null || !this.fit(box)) return onBox(point, toView(box))
    const [dx, dy] = [box.x - bounds.x, box.y - bounds.y]
    return this.lines.some((line) => onBox(point, toView({ ...line, x: line.x + dx, y: line.y + dy })))
  }

  private fit(box: Box): boolean {
    return this.bounds !== null && sameSize(this.bounds, box)
  }
}
