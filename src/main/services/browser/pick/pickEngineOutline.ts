// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode's outlines drawn by the engine itself (engine plan A6, `docs/engine/plan/03-app-migration.md`
 * § 3.7 and P6; `04-security.md` § 4.7): where the own Electron build carries the outline patch (fix 4),
 * the hover and the selected element's line are `Overlay.setPersistentOutline` outlines. Chromium paints them
 * with the node's own scroll, transform and clip, so they move with the page in the same frame, and nothing is
 * added to the page's document, style, hit testing or accessibility tree.
 *
 * - **Feature-detect.** Whether the engine has the commands is asked once per CDP session
 *   (`cdpOutlineSupport.ts`), at the first draw; until it answers `present`, and wherever it answers `missing`,
 *   Select mode keeps today's surfaces: the band (or `Overlay.highlightQuad`) for the hover, the in-page mark
 *   for the selected element (`pickPageMark.ts`, the 025-FR-054 fallback).
 * - **Pinned.** Every command goes through the tab's CDP allow-list (`cdpAllowList.ts`): the node by
 *   `backendNodeId` only, the `hover` or `selected` id, a token colour as RGBA 0–255, width
 *   {@link ENGINE_OUTLINE_WIDTH}, never a fill. The "…" bubble stays host-drawn (secondary default O-12,
 *   design-system card "Host-drawn bubble") but for one case: while its menu is open over a live page the patch's
 *   own badge stands in for it, under the menu ({@link EngineOutlineBubble}, `pickHeldBubble.ts`).
 * - **Out of every screenshot.** {@link PickEngineOutline.conceal} stops the painting
 *   (`Overlay.setPersistentOutlinesHidden`) before a capture's picture, on every session that has an outline,
 *   and it stays stopped while the Select menu is open – the device-size image is taken then;
 *   {@link PickEngineOutline.reveal} paints them again. An outline set meanwhile is hidden on its session first.
 * - **Gone at the end.** {@link PickEngineOutline.end} clears every outline and lifts the hiding, while pick mode
 *   is still on (the allow-list refuses Overlay commands once it is off).
 *
 * Every command is fire-and-forget for the caller's flow and never rejects; a failed set leaves the caller's
 * fallback to draw (see {@link PickEngineOutline.show}).
 */
import { CdpRefusedError } from '../cdp/cdpAllowList'
import { persistentOutlineSupport, type OutlineProbeSession, type OutlineSupport } from '../cdp/cdpOutlineSupport'
import { sameNode, TOP_SESSION, type PickNode } from './pickCdp'

/** The line's width, DIP – the band's `BAND_LINE_PX` (`--border-width-thick`), just outside the border box. */
export const ENGINE_OUTLINE_WIDTH = 2

/** The two outlines Select mode draws (the allow-list's `PERSISTENT_OUTLINE_IDS`). */
export type EngineOutlineId = 'hover' | 'selected'

/** What the engine outline sends commands with: the pick reader (`PickReader.call`), so the allow-list and the send log apply. */
export interface EngineOutlineSender {
  call(method: string, params: unknown, sessionKey: string): Promise<unknown>
}

/** The three-dot badge the engine paints with an outline: paint only, it takes no press. */
export interface EngineOutlineBubble {
  /** Its top left corner from the top left corner of the node's first box, DIP. */
  readonly offsetX: number
  readonly offsetY: number
  /** Its side, DIP. */
  readonly size: number
  /** Its body and its dots, `#rrggbb`. */
  readonly body: string
  readonly ink: string
}

/** One outline as the engine was asked to draw it. */
export interface EngineOutlineRecord {
  readonly node: PickNode
  /** The line, `#rrggbb`. */
  readonly line: string
  /** The badge drawn with it, or null. */
  readonly bubble: EngineOutlineBubble | null
}

/** What the engine draws now, for the test hook. */
export interface EngineOutlineState {
  /** The last answer of the check, or null before it was asked. */
  readonly support: OutlineSupport | null
  readonly hover: EngineOutlineRecord | null
  readonly selected: EngineOutlineRecord | null
  /** The outlines are kept but not painted (a capture and its menu). */
  readonly hidden: boolean
}

/** `#rrggbb` as the protocol's RGBA, opaque; null for anything else. */
export function rgbaOf(hex: string): { r: number; g: number; b: number; a: number } | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (match === null) return null
  return { r: parseInt(match[1], 16), g: parseInt(match[2], 16), b: parseInt(match[3], 16), a: 1 }
}

/** The badge as the protocol's `bubble`; nothing without one, or with a colour that is none. */
function badgeOf(bubble: EngineOutlineBubble | null): { bubble?: object } {
  if (bubble === null) return {}
  const [color, dotColor] = [rgbaOf(bubble.body), rgbaOf(bubble.ink)]
  if (color === null || dotColor === null) return {}
  return { bubble: { offsetX: bubble.offsetX, offsetY: bubble.offsetY, size: bubble.size, color, dotColor } }
}

function sameBubble(a: EngineOutlineBubble | null, b: EngineOutlineBubble | null): boolean {
  if (a === null || b === null) return a === b
  return a.offsetX === b.offsetX && a.offsetY === b.offsetY && a.size === b.size && a.body === b.body && a.ink === b.ink
}

export class PickEngineOutline {
  private readonly probe: OutlineProbeSession
  private answer: OutlineSupport | null = null
  private readonly shown = new Map<EngineOutlineId, EngineOutlineRecord>()
  private hiding = false
  /** Sessions told to stop painting while {@link hiding}, with the engine's answer. */
  private readonly hiddenOn = new Map<string, Promise<unknown>>()
  /** Sessions an outline was set on since the last {@link end}: the end clears them all. */
  private readonly used = new Set<string>()

  constructor(private readonly sender: EngineOutlineSender) {
    this.probe = { send: (method, params, sessionKey) => sender.call(method, params, sessionKey ?? TOP_SESSION) }
  }

  /** Whether the engine draws Select mode's outlines, as last answered (false before the first answer). */
  get drawing(): boolean {
    return this.answer === 'present'
  }

  /** What the engine draws now. */
  get state(): EngineOutlineState {
    return { support: this.answer, hover: this.shown.get('hover') ?? null, selected: this.shown.get('selected') ?? null, hidden: this.hiding }
  }

  /** Ask (once per session, `cdpOutlineSupport.ts`) whether the engine has the outline; false on any doubt. Never rejects. */
  async available(): Promise<boolean> {
    try {
      this.answer = await persistentOutlineSupport(this.probe)
    } catch (error) {
      // Pick mode went off under the check (a refusal): nothing may be drawn now anyway.
      if (!(error instanceof CdpRefusedError)) this.answer = 'unknown'
      return false
    }
    return this.answer === 'present'
  }

  /**
   * Outline `node` under `id` in `line` (`#rrggbb`), with `bubble` when given; the same outline already drawn is not sent again. False when
   * the engine has no outline or refused it – the caller then draws its fallback.
   */
  async show(id: EngineOutlineId, node: PickNode, line: string, bubble: EngineOutlineBubble | null = null): Promise<boolean> {
    const colour = rgbaOf(line)
    // Known present: nothing is awaited before the outline is recorded and sent, so a clear made right after this
    // call starts is sent after the set (commands go out in order).
    if (colour === null || (this.answer !== 'present' && !(await this.available()))) return false
    const was = this.shown.get(id)
    if (was !== undefined && was.line === line && sameNode(was.node, node) && sameBubble(was.bubble, bubble)) return true
    if (was !== undefined && was.node.sessionKey !== node.sessionKey) this.send('Overlay.clearPersistentOutlines', { outlineId: id }, was.node.sessionKey)
    this.shown.set(id, { node, line, bubble })
    this.used.add(node.sessionKey)
    if (this.hiding) this.hideOn(node.sessionKey)
    const params = { outlineId: id, backendNodeId: node.backendNodeId, style: { color: colour, width: ENGINE_OUTLINE_WIDTH }, ...badgeOf(bubble) }
    const sent = await this.sender.call('Overlay.setPersistentOutline', params, node.sessionKey).then(
      () => true,
      () => false
    )
    if (!sent && this.shown.get(id)?.node === node) this.shown.delete(id)
    return sent
  }

  /** Take the outline `id` away, when one is drawn. */
  clear(id: EngineOutlineId): void {
    const was = this.shown.get(id)
    if (was === undefined) return
    this.shown.delete(id)
    this.send('Overlay.clearPersistentOutlines', { outlineId: id }, was.node.sessionKey)
  }

  /**
   * Before a capture's picture: stop painting every outline, kept, until {@link reveal}. Resolves once the engine
   * answered. It asks every session an outline was set on, not only those that show one now: commands of a session
   * are answered in order, so the answer also means that a {@link clear} sent just before has taken effect.
   */
  async conceal(): Promise<void> {
    this.hiding = true
    await Promise.all([...new Set([...this.used, ...this.sessions()])].map((key) => this.hideOn(key)))
  }

  /** Paint the outlines again after a capture and its menu. */
  reveal(): void {
    if (!this.hiding) return
    this.hiding = false
    for (const key of this.hiddenOn.keys()) this.send('Overlay.setPersistentOutlinesHidden', { hidden: false }, key)
    this.hiddenOn.clear()
  }

  /** Select mode ends: every outline goes and the hiding is lifted, while pick mode still lets the commands through. */
  async end(): Promise<void> {
    const keys = new Set([...this.used, ...this.hiddenOn.keys()])
    this.reveal()
    this.shown.clear()
    this.used.clear()
    await Promise.all([...keys].map((key) => this.sender.call('Overlay.clearPersistentOutlines', {}, key).catch(() => undefined)))
  }

  /**
   * Forget what is drawn without a command: a new document (its outlines went with its nodes). A capture's hiding
   * is kept – the engine keeps it per target – so {@link reveal} or {@link end} still lifts it.
   */
  forget(): void {
    this.shown.clear()
  }

  private sessions(): Set<string> {
    return new Set([...this.shown.values()].map((record) => record.node.sessionKey))
  }

  private hideOn(sessionKey: string): Promise<unknown> {
    const asked = this.hiddenOn.get(sessionKey)
    if (asked !== undefined) return asked
    const answer = this.sender.call('Overlay.setPersistentOutlinesHidden', { hidden: true }, sessionKey).catch(() => undefined)
    this.hiddenOn.set(sessionKey, answer)
    return answer
  }

  private send(method: string, params: unknown, sessionKey: string): void {
    this.sender.call(method, params, sessionKey).catch(() => undefined)
  }
}
