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
 *   so two quick Ups climb two levels – and **the last wins**: a move with more
 *   pressed behind it selects and outlines nothing, so only the element the
 *   last one reaches is shown, and a confirm key waits for it
 *   ({@link PickWalkQueue}).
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
  /** More arrows are pressed behind the one moving now ({@link PickWalkQueue.more}). Left out: none. */
  readonly more?: () => boolean
}

/**
 * The arrow moves pressed and not yet done, for a confirm key to wait on (`BrowserTabInput`): Enter pressed after
 * quick arrows is for the element they end on – each move outlines and selects the element it passes, so a confirm
 * read meanwhile would act on one passed on the way.
 */
export class PickWalkQueue {
  private count = 0
  /** Moves pressed whose step has not started yet. */
  private waiting = 0
  private last: Promise<void> = Promise.resolve()

  /**
   * Track a move pressed now: `run` starts it, calling `started` as its step begins; it never rejects. Moves run one
   * after another ({@link PickWalk.step}), so the last one settling means every earlier one has.
   */
  add(run: (started: () => void) => Promise<void>): void {
    this.count++
    this.waiting++
    let begun = false
    const started = (): void => {
      if (begun) return
      begun = true
      this.waiting--
    }
    this.last = run(started).finally(() => {
      started()
      this.count--
    })
  }

  /** Whether a move pressed since has yet to start: the one moving now is not the last. */
  more(): boolean {
    return this.waiting > 0
  }

  /** The moves pressed so far while one still runs, else null. */
  pending(): Promise<void> | null {
    return this.count > 0 ? this.last : null
  }
}

export class PickWalk {
  private last: Promise<void> = Promise.resolve()
  /**
   * Where the next move goes on from, and the selection it went on from: a move with more pressed behind it reads its
   * element and draws nothing – the last one wins (plan D34), so no element passed on the way is shown or confirmed.
   */
  private carry: { readonly node: PickNode; readonly chosen: SelectedTarget | null } | null = null

  constructor(private readonly deps: PickWalkDeps) {}

  /** One arrow; resolves once it is done. `started` is told as its step begins. Never rejects. */
  step(move: PickRefineMove, started?: () => void): Promise<void> {
    this.last = this.last
      .then(() => {
        started?.()
        return this.once(move)
      })
      .catch(() => undefined)
    return this.last
  }

  private async once(move: PickRefineMove): Promise<void> {
    const { deps } = this
    if (!deps.canHover()) return
    const selected = deps.selected()
    const bubble = selected.enabled
    const chosen = bubble ? selected.target : null
    const carried = this.carry
    this.carry = null
    // Where the moves before this one went – unless a click chose another element since.
    const kept = carried !== null && carried.chosen === chosen ? carried.node : null
    // Selected words: the walk starts at the element under their last line.
    let from = kept ?? (chosen ?? (bubble ? await selected.captureTarget(false, true) : null))?.node ?? null
    if (from === null) {
      const hovered = deps.hovering()
      if (deps.outlined() === null && !(await deps.seed())) return deps.note('moveTheMouse')
      const outlined = deps.outlined()
      if (outlined === null || !deps.canHover()) return
      // The first arrow selects what is outlined. With no bubble it only outlines the start target.
      if (bubble) return this.select(outlined)
      if (!hovered) return
      from = outlined.node
    }
    const at = from
    const next = await readNeighbour(deps.reader, deps.frames, at, move).catch(() => undefined)
    if (!deps.canHover()) return
    // A click, or with no bubble a pointer move, chose another element while this one was read: it wins, the press is dropped.
    if (bubble ? chosen !== null && selected.target !== chosen : !sameNode(deps.outlined()?.node ?? at, at)) return
    if (next === undefined) deps.note('elementGone')
    else if ('end' in next) deps.note(next.end)
    // At an end the element the moves before this one reached is still drawn.
    const to = next === undefined || 'end' in next ? kept : next
    if (to === null) return
    if (bubble && deps.more?.() === true) return void (this.carry = { node: to, chosen })
    const drawn = await deps.outline(to)
    if (drawn !== null && bubble && deps.canHover()) await this.select(drawn)
  }

  private async select(target: SelectedTarget): Promise<void> {
    this.deps.wordsOff()
    await this.deps.selected().select(target.node, target.viewPoint)
  }
}
