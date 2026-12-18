// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The arrows in a browser tab's Select mode (spec 025, 025-FR-027; #530
 * "Keys"; owner decision 2026-12-17), kept out of `pickHover.ts`. The same
 * rule as the two previews (`shared/comments/overlayCore/pickerKeys.ts`):
 *
 * - **An arrow moves the selection.** Up selects the parent, Down the first
 *   drawn child – always the first, there is no way back to remember – Left
 *   and Right the previous and next drawn sibling. The line and the "…"
 *   bubble go to the new element (`pickSelected.ts`), the old one loses both,
 *   and the outline goes with them, said by key (`byKey`, plan D30).
 * - **With nothing selected** the first arrow selects the outlined element –
 *   the hovered one, or with none the keyboard start target (plan D29) – and
 *   moves nothing. Selected words count as their element: the move goes from
 *   the element under their last line, and the words stop being selected.
 * - **The walk starts at the selection**, wherever the pointer's outline went
 *   since: hover never moves the selection.
 * - **At an end nothing changes** and a note says which end.
 * - **Up crosses** a shadow root to its host and a frame's root element to its
 *   `<iframe>` in the parent document, as the capture's chain does
 *   (`pickElement.readChain`). Down does not go into a frame or a shadow root.
 * - **Without a surface for the bubble** (Wayland, `PickSelected.enabled`
 *   false) nothing can be selected: the arrows move the outline alone, the
 *   first one outlining the start target when nothing is hovered, as before.
 * - **One at a time**: a key pressed while another is still read waits for it,
 *   so two quick Ups climb two levels.
 */
import type { PickEvent } from '../../../../shared/ipc/browser-tab-schema'
import type { PickRefineMove } from '../../../../shared/browser/browserKeys'
import { PICK_ANCESTOR } from '../cdp/cdpPickFunctions'
import type { CdpPageFunction } from '../cdp/cdpPinned'
import { PICK_FIRST_CHILD } from '../cdp/cdpPickWalkFunctions'
import { isRecord } from '../cdp/cdpTypes'
import { sameNode, type PickNode, type PickReader } from './pickCdp'
import { readSibling } from './pickElement'
import { chainFrames, type PickFrames } from './pickFrames'
import type { PickSelected, SelectedTarget } from './pickSelected'

type Note = Extract<PickEvent, { kind: 'note' }>['note']

/** The end a move reached: the note it shows. */
export type WalkEnd = Extract<Note, 'topOfPage' | 'noChild' | 'firstSibling' | 'lastSibling'>

/** The element `fn` answers on `base`, in `base`'s document, or null. Rejects when a read fails. */
async function nodeOf(reader: PickReader, base: PickNode, fn: CdpPageFunction, args: unknown[]): Promise<PickNode | null> {
  const objectId = await reader.callObject(base.sessionKey, await reader.resolve(base, 'isolated'), fn, args)
  if (objectId === null) return null
  const described = await reader.call('DOM.describeNode', { objectId }, base.sessionKey)
  const backendNodeId = isRecord(described) && isRecord(described.node) ? described.node.backendNodeId : undefined
  if (typeof backendNodeId !== 'number') throw new Error('pick walk read failed')
  return { sessionKey: base.sessionKey, backendNodeId, frameId: base.frameId }
}

/** The element above `node`: its parent, a shadow root's host, or – from a frame's root element – the `<iframe>` that holds the frame. */
async function readParent(reader: PickReader, frames: PickFrames, node: PickNode): Promise<PickNode | null> {
  const up = await nodeOf(reader, node, PICK_ANCESTOR, [1])
  if (up !== null) return up
  const all = await frames.allFrames()
  const frame = chainFrames(all, node.frameId).at(-1)
  return frame === undefined ? null : frames.ownerOf(frame, all)
}

/**
 * The element one `move` from `node`, or the end reached. The handle stays in
 * the pick object group until Select mode ends. Rejects when a read fails
 * (the element or its frame went).
 */
export async function readNeighbour(reader: PickReader, frames: PickFrames, node: PickNode, move: PickRefineMove): Promise<PickNode | { readonly end: WalkEnd }> {
  if (move === 'parent') return (await readParent(reader, frames, node)) ?? { end: 'topOfPage' }
  if (move === 'child') return (await nodeOf(reader, node, PICK_FIRST_CHILD, [])) ?? { end: 'noChild' }
  return (await readSibling(reader, node, move === 'next')) ?? { end: move === 'next' ? 'lastSibling' : 'firstSibling' }
}

export interface PickWalkDeps {
  readonly reader: PickReader
  readonly frames: PickFrames
  /** What Select mode has selected, and its bubble. */
  readonly selected: () => Pick<PickSelected, 'enabled' | 'target' | 'captureTarget' | 'select'>
  /** The page's selected words stop being selected: an element takes their place. */
  readonly wordsOff: () => void
  /** The outlined element and where the pointer last hit it, or null with no outline drawn. */
  readonly outlined: () => SelectedTarget | null
  /** Whether an element is hovered – its outline may be hidden (a send keeps Select mode on with nothing drawn). */
  readonly hovering: () => boolean
  /** Outline the keyboard start target (or the hovered element again); whether one is outlined. Never rejects. */
  readonly seed: () => Promise<boolean>
  /**
   * Outline `node` as the hovered element, said by key: the element and its box's centre, or null when it has no
   * box or hover is off. A pointer move that outlined another element meanwhile keeps the outline. Never rejects.
   */
  readonly outline: (node: PickNode) => Promise<SelectedTarget | null>
  /** Whether Select mode is on with no capture held. */
  readonly canHover: () => boolean
  readonly note: (note: Note) => void
}

/**
 * The arrow moves pressed and not yet done, for a confirm key to wait on (`BrowserTabInput`): Enter pressed after
 * quick arrows is for the element they end on – each move outlines and selects the element it passes, so a confirm
 * read meanwhile would act on one passed on the way.
 */
export class PickWalkQueue {
  private count = 0
  private last: Promise<void> = Promise.resolve()

  /** Track a move pressed now; it never rejects. Moves run one after another ({@link PickWalk.step}), so the last one settling means every earlier one has. */
  add(move: Promise<void>): void {
    this.count++
    this.last = move.finally(() => void this.count--)
  }

  /** The moves pressed so far while one still runs, else null. */
  pending(): Promise<void> | null {
    return this.count > 0 ? this.last : null
  }
}

export class PickWalk {
  private last: Promise<void> = Promise.resolve()

  constructor(private readonly deps: PickWalkDeps) {}

  /** One arrow; resolves once it is done. Never rejects. */
  step(move: PickRefineMove): Promise<void> {
    this.last = this.last.then(() => this.once(move)).catch(() => undefined)
    return this.last
  }

  private async once(move: PickRefineMove): Promise<void> {
    const { deps } = this
    if (!deps.canHover()) return
    const selected = deps.selected()
    const bubble = selected.enabled
    const chosen = bubble ? selected.target : null
    // Selected words: the walk starts at the element under their last line.
    let from = chosen ?? (bubble ? await selected.captureTarget(false, true) : null)
    if (from === null) {
      const hovered = deps.hovering()
      if (deps.outlined() === null && !(await deps.seed())) return deps.note('moveTheMouse')
      const outlined = deps.outlined()
      if (outlined === null || !deps.canHover()) return
      // The first arrow selects what is outlined. With no bubble it only outlines the start target.
      if (bubble) return this.select(outlined)
      if (!hovered) return
      from = outlined
    }
    const next = await readNeighbour(deps.reader, deps.frames, from.node, move).catch(() => undefined)
    if (!deps.canHover()) return
    // A click, or with no bubble a pointer move, chose another element while this one was read: it wins, the press is dropped.
    if (bubble ? chosen !== null && selected.target !== chosen : !sameNode(deps.outlined()?.node ?? from.node, from.node)) return
    if (next === undefined) return deps.note('elementGone')
    if ('end' in next) return deps.note(next.end)
    const drawn = await deps.outline(next)
    if (drawn !== null && bubble && deps.canHover()) await this.select(drawn)
  }

  private async select(target: SelectedTarget): Promise<void> {
    this.deps.wordsOff()
    await this.deps.selected().select(target.node, target.viewPoint)
  }
}
