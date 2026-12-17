// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Each browser tab's Select-mode label over its page (#530 plan slice 12
 * step 10): the renderer sends the words on `browser-tab:selectLabel`
 * (`null` for none), and this keeps one label window per tab
 * (`pickLabelWindow.ts`) top centre of the tab's page area – following the
 * page area as it moves, hidden while the page is out of its window, and
 * gone with the tab – or with the label window itself, when it closes on its
 * own (its parent window closed), so the next words open a new one (QG-8 #6).
 *
 * Generic over the tab type, so the wiring reads the app's own tab
 * (`BrowserTab`) with no casts.
 */
import type { LabelState, LabelSurface } from './pickLabelWindow'
import type { Box } from './pickGeometry'

/** The parts of a browser tab the labels read. */
export interface LabelTab {
  readonly id: string
  readonly contents: { once(event: 'destroyed', listener: () => void): unknown }
}

export interface SelectLabelsDeps<T extends LabelTab = LabelTab> {
  /**
   * Open the label window over `tab`'s window; `null` when the window is gone.
   * `closed` is called when the label window closes on its own.
   */
  readonly open: (tab: T, closed: () => void) => LabelSurface | null
  /** `tab`'s page area in screen DIP, or `null` while the page is out of its window. */
  readonly pageArea: (tab: T) => Box | null
  /** Hear `tab`'s page area move; returns the unsubscribe. */
  readonly watch: (tab: T, moved: () => void) => () => void
  /** The layer surfaces over `tab`'s window (screen DIP) the label keeps off – the find bar (UAT U15); absent: none. */
  readonly covered?: (tab: T) => readonly Box[]
  /** Hear {@link covered} change; returns the unsubscribe. */
  readonly watchCovered?: (tab: T, moved: () => void) => () => void
}

interface TabLabel {
  readonly surface: LabelSurface
  readonly unwatch: () => void
  text: string | null
}

export class SelectLabels<T extends LabelTab = LabelTab> {
  private readonly labels = new Map<string, TabLabel>()

  constructor(private readonly deps: SelectLabelsDeps<T>) {}

  /**
   * Draw `text` over `tab`'s page, or take the label away (`null`).
   *
   * @param tab - A tab the sender's window owns (checked by the handler)
   * @param text - The fitted label words
   */
  set(tab: T, text: string | null): void {
    let label = this.labels.get(tab.id)
    if (text === null) {
      if (label === undefined) return
      label.text = null
      label.surface.hide()
      return
    }
    if (label === undefined) {
      let opened: LabelSurface | null = null
      // Only this window's own close forgets the tab: a later label for it is another window.
      const surface = this.deps.open(tab, () => {
        if (opened !== null && this.labels.get(tab.id)?.surface === opened) this.forget(tab.id)
      })
      if (surface === null) return
      opened = surface
      const created: TabLabel = { surface, text: null, unwatch: () => undefined }
      const offs = [this.deps.watch(tab, () => this.moved(tab)), this.deps.watchCovered?.(tab, () => this.moved(tab))]
      label = {
        ...created,
        unwatch: () => {
          for (const off of offs) off?.()
        }
      }
      this.labels.set(tab.id, label)
      tab.contents.once('destroyed', () => this.forget(tab.id))
    }
    label.text = text
    this.draw(tab, label)
  }

  /** The tab is gone: its label window goes too. */
  forget(tabId: string): void {
    const label = this.labels.get(tabId)
    if (label === undefined) return
    this.labels.delete(tabId)
    label.unwatch()
    label.surface.destroy()
  }

  /** `tabId`'s label as drawn now, or `null` with no label window (the test hook). */
  state(tabId: string): LabelState | null {
    return this.labels.get(tabId)?.surface.state() ?? null
  }

  /** Whether `tabId` has a label window (for tests and the test hook). */
  has(tabId: string): boolean {
    return this.labels.has(tabId)
  }

  private moved(tab: T): void {
    const label = this.labels.get(tab.id)
    if (label !== undefined && label.text !== null) label.surface.move()
  }

  private draw(tab: T, label: TabLabel): void {
    if (label.text === null) {
      label.surface.hide()
      return
    }
    const covered = this.deps.covered
    label.surface.show(label.text, () => this.deps.pageArea(tab), () => covered?.(tab) ?? [])
  }
}
