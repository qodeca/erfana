// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One held capture (spec 025, 025-FR-027, 025-FR-046, 025-FR-053; solution
 * design § 3.1 "held capture", § 4 "refinement on the still image", § 6;
 * spec change S-34).
 *
 * Created when a pick is confirmed and kept in memory only while the menu or
 * dialog is open; written at send, and released on every other exit. What
 * was taken at the pick ({@link CaptureMoment}: the image, the logs, the
 * page address and title, the chain with every entry's box) never changes.
 *
 * A held capture is never refined: once the Select menu is open, Up and Down
 * move between its items (plan D34), so {@link BrowserCapture.index} stays on
 * the element first picked. Every entry's facts can still be read – before a
 * freeze, so a frozen page needs no page function.
 */
import { ancestorPathNames, elementName, elementSize } from '../../../../shared/browser/elementLabel'
import type { PickEvent } from '../../../../shared/ipc/browser-tab-schema'
import type { BrowserCommentTarget } from '../comments/BrowserComments'
import type { ChainEntry, ElementChain } from '../pick/pickElement'
import type { Box } from '../pick/pickGeometry'
import type { CaptureElement, CaptureMoment } from './captureRender'
import type { Bitmap } from './captureImage'
import type { ElementFacts } from './captureFacts'
import type { SourceHints } from './sourceHints'
import { elementText, sourceLine } from './pickDetails'

export type PickSummary = Extract<PickEvent, { kind: 'captured' }>['summary']

/** Reads the facts and hints of one chain entry; supplied by the tab's pick controller. */
export interface EntryReader {
  facts(entry: ChainEntry, index: number): Promise<ElementFacts>
  hints(index: number): Promise<SourceHints>
  /** What the snapshot alone says of an entry whose facts were cut off, marked not read (plan D10). */
  notRead(entry: ChainEntry, index: number): ElementFacts
}

/**
 * How the page navigated while the menu or dialog held the capture (plan
 * D32): `reload` – the same address, fragment aside, so the dialog may still
 * send it; `elsewhere` – another address, so a send is refused.
 */
export type NavigationKind = 'reload' | 'elsewhere'

const ZERO: Box = { x: 0, y: 0, width: 0, height: 0 }

export class BrowserCapture {
  /** The chain entry picked: the element first picked (the last entry). */
  private readonly current: number
  readonly firstIndex: number
  private readonly factsByIndex = new Map<number, Promise<ElementFacts>>()
  private readonly hintsByIndex = new Map<number, Promise<SourceHints>>()
  /** The text and source line of each entry whose facts or hints have arrived, for {@link summary}. */
  private readonly textByIndex = new Map<number, string | null>()
  private readonly sourceByIndex = new Map<number, string | null>()
  private goneFlag = false
  /** The page froze after the hints (a second-Ctrl/Cmd+E pick). */
  frozen = false
  /** The page navigated while the menu or dialog was open, and how; `null` while it has not (025-FR-053, plan D32). */
  afterNavigation: NavigationKind | null = null
  /** Add comment on this element (#530 slice 13): null – the page is no project file; decided at the confirm, held from menu open (QG SEC-8). */
  comment: BrowserCommentTarget | null = null
  /** Names of the files the last send wrote, for `discardCaptureFiles`. */
  written: readonly string[] = []
  /** A write in flight: a second submit joins it, so each confirmation writes once (025-FR-031). */
  writing: Promise<unknown> | null = null
  /** The device-size image taken after the menu showed (#499), or `null` – the moment's own image stays. */
  private deviceImage: Promise<Bitmap | null> = Promise.resolve(null)
  private cut = false
  /** Resolves {@link readsCut}; assigned by its executor, which runs synchronously in the initializer below. */
  private cutNow!: () => void
  /** Resolves when the reads are cut off before a freeze ({@link cutReads}). */
  private readonly readsCut = new Promise<void>((resolve) => {
    this.cutNow = resolve
  })

  constructor(
    readonly id: string,
    readonly moment: CaptureMoment,
    readonly chain: ElementChain,
    private readonly reader: EntryReader
  ) {
    this.firstIndex = chain.entries.length - 1
    this.current = this.firstIndex
  }

  /** The device-size image that replaces the moment's view-size one in the files (#499 plan § 3). Never rejects. */
  setDeviceImage(image: Promise<Bitmap | null>): void {
    this.deviceImage = image.catch(() => null)
  }

  /** The moment the files are rendered from: the device-size image when one was taken, else the moment as picked. */
  async renderMoment(): Promise<CaptureMoment> {
    const image = await this.deviceImage
    return image === null || image.width <= 0 || image.height <= 0 ? this.moment : { ...this.moment, image }
  }

  get index(): number {
    return this.current
  }

  get entry(): ChainEntry {
    return this.chain.entries[this.current]
  }

  get gone(): boolean {
    return this.goneFlag
  }

  /** The menu header's summary of the element picked now (025-FR-026, 025-FR-027). */
  summary(changedAfterPick = false): PickSummary {
    const entry = this.entry
    const box = entry.boxInView ?? ZERO
    return {
      name: elementName(entry.name),
      size: elementSize(box.width, box.height),
      ancestors: ancestorPathNames(this.chain.entries.slice(0, this.current + 1).map((e) => e.name)),
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
      atTop: this.goneFlag || this.current === 0,
      atStart: this.goneFlag || this.current === this.firstIndex,
      gone: this.goneFlag,
      changedAfterPick,
      ...this.details(),
      ...(this.moment.selectedText === undefined ? {} : { selection: this.moment.selectedText }),
      ...this.commentItem()
    }
  }

  /** The menu's comment item: none, greyed out, or what the dialog shows. */
  private commentItem(): Pick<PickSummary, 'comment'> {
    const comment = this.comment
    if (comment === null) return {}
    return { comment: comment.state === 'enabled' ? comment.item : { state: 'unavailable' } }
  }

  /** The element's text and confirmed source, once read (`pickDetails.ts`); nothing before. */
  private details(): { text?: string; source?: string } {
    const text = this.textByIndex.get(this.current) ?? null
    const source = this.sourceByIndex.get(this.current) ?? null
    return { ...(text === null ? {} : { text }), ...(source === null ? {} : { source }) }
  }

  /** The page removed the picked element; the capture stays (025-FR-027). */
  markGone(): void {
    this.goneFlag = true
  }

  /**
   * Stop waiting for the page (plan D10): every facts read still running, and
   * every later one, resolves at once to what the snapshot holds, marked not
   * read – so a send completes while the page's main thread is blocked.
   */
  cutReads(): void {
    this.cut = true
    this.cutNow()
  }

  /** The facts of entry `index`, read once. */
  facts(index = this.current): Promise<ElementFacts> {
    let facts = this.factsByIndex.get(index)
    if (facts === undefined) {
      const entry = this.chain.entries[index]
      facts = this.cut
        ? Promise.resolve(this.reader.notRead(entry, index))
        : Promise.race([this.reader.facts(entry, index), this.readsCut.then(() => this.reader.notRead(entry, index))])
      // A failed read is retried at the next ask, not cached.
      facts.then((f) => this.textByIndex.set(index, elementText(f.outerHtml)), () => this.factsByIndex.delete(index))
      this.factsByIndex.set(index, facts)
    }
    return facts
  }

  /** The hints of entry `index`, read once (never rejects). */
  hints(index = this.current): Promise<SourceHints> {
    let hints = this.hintsByIndex.get(index)
    if (hints === undefined) {
      hints = this.reader.hints(index)
      hints.then((h) => this.sourceByIndex.set(index, sourceLine(h)), () => undefined)
      this.hintsByIndex.set(index, hints)
    }
    return hints
  }

  /** Read every entry's facts now – before a freeze, so refinement needs no page function while frozen. */
  async prefetchAll(): Promise<void> {
    await Promise.all(this.chain.entries.map((_e, i) => this.facts(i).catch(() => undefined)))
  }

  /** What the send renders for the element picked now. */
  async element(): Promise<CaptureElement> {
    const index = this.current
    const [facts, hints] = await Promise.all([this.facts(index), this.hints(index)])
    const entry = this.chain.entries[index]
    return { tag: entry.name.tagName, facts, hints, snapshotBox: entry.boxInView }
  }
}
