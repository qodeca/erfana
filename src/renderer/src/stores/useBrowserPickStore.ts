// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pick mode of each built-in browser tab as the renderer knows it (spec 025,
 * 025-FR-025 to 025-FR-031, 025-FR-053, 025-FR-065; solution design § 9.1,
 * commit 19). Main is the record: this store mirrors its `browser-tab:pick`
 * events – pick mode on or off, the hovered element's label, the status-slot
 * notes, "Capturing…", the held capture's summary, the freeze and the end of
 * a capture. The still image itself lives in `useBrowserStillStore`.
 *
 * - **`captured`** holds the capture's id, summary and – for a pointer
 *   confirm – the point the Select menu opens at (plan D12).
 * - **`refined`** replaces the summary (main adding the element's text and
 *   source once read); a summary for another element stamps the change.
 * - **`highlight`** with `byKey` (Up, Down, the keyboard start target) is
 *   counted in `keySeq`, so the tab's polite region says the outlined
 *   element; a pointer hover stays silent (plan D30).
 * - **`ended`** ends the capture. `pageChanged` – the page navigated while
 *   the menu or the dialog was open, and main kept the capture – keeps it,
 *   marked `afterNavigation` with main's `reload` or `elsewhere`: after a
 *   reload the dialog still sends it; after another address Send is refused
 *   with "select again"; the menu closes either way (025-FR-053, plan D32).
 * - A **note** carries a sequence number, so the same note twice restarts
 *   its timer.
 * - **`draft`** is the tab's typed instruction (plan D9): kept here, not in
 *   the dialog, so it survives the dialog unmounting while its tab is hidden.
 */
import { create } from 'zustand'
import type { PickEvent } from '../../../shared/ipc/browser-tab-schema'

export type PickNote = Extract<PickEvent, { kind: 'note' }>['note']
/** A status-slot note: main's, or the renderer's own "page changed" (025-FR-053). */
export type StatusNote = PickNote | 'pageChanged'
export type PickSummary = Extract<PickEvent, { kind: 'captured' }>['summary']
export type PickEndReason = Extract<PickEvent, { kind: 'ended' }>['reason']

/** How the page navigated under a held capture (plan D32), or `null` while it has not. */
export type AfterNavigation = 'reload' | 'elsewhere' | null

/** The capture main holds for the open Select menu or dialog. */
export interface HeldCapture {
  readonly captureId: string
  readonly summary: PickSummary
  /** Renderer clock (`performance.now()`) of a summary for another element, or `null`. */
  readonly changedAt: number | null
  /** The page navigated since the pick: a reload still sends from the dialog; another address does not. */
  readonly afterNavigation: AfterNavigation
  /** A pointer confirm's point in the page view (DIP), or `null` for a key confirm (plan D12). */
  readonly pickPoint: { readonly x: number; readonly y: number } | null
}

/** One tab's pick state. */
export interface BrowserPickTab {
  readonly on: boolean
  /** The hovered element's label (025-FR-026), echoed in the status slot. */
  readonly label: string | null
  readonly note: StatusNote | null
  /** Bumped with every note, so a repeated note restarts its timer. */
  readonly noteSeq: number
  readonly capturing: boolean
  readonly capture: HeldCapture | null
  readonly frozen: boolean
  /** The label a key last outlined (Up, Down, the keyboard start); spoken, never a pointer hover's (plan D30). */
  readonly keyLabel: string | null
  /** Bumped with every key outline, so the same label said twice is said again. */
  readonly keySeq: number
  /** The tab's typed instruction for Ask…, Change… and Prompt… (plan D9). */
  readonly draft: string
}

/**
 * A tab's pick state without the hover label and the key outlines: what the
 * panel subscribes to, so a hover crossing the page does not re-render it (the
 * pick row reads the label alone, the announcer the key outlines).
 */
export type PickTabView = Omit<BrowserPickTab, 'label' | 'keyLabel' | 'keySeq'>

export const IDLE_PICK: BrowserPickTab = Object.freeze({
  on: false,
  label: null,
  note: null,
  noteSeq: 0,
  capturing: false,
  capture: null,
  frozen: false,
  keyLabel: null,
  keySeq: 0,
  draft: ''
})

/** Store contract. */
export interface BrowserPickStoreState {
  readonly byTab: ReadonlyMap<string, BrowserPickTab>
  /** Apply one `browser-tab:pick` event. */
  apply: (event: PickEvent, now?: number) => void
  /** Show a note the renderer itself decided (a refused Pick element on an empty tab). */
  showNote: (tabId: string, note: StatusNote) => void
  /** The note `seq` timed out; a newer note stays. */
  clearNote: (tabId: string, seq: number) => void
  /** The renderer closed the menu or dialog: the capture is no longer shown. */
  dropCapture: (tabId: string, captureId: string) => void
  /** The tab's typed instruction changed (plan D9). */
  setDraft: (tabId: string, text: string) => void
  /** The tab is gone. */
  forget: (tabId: string) => void
}

function update(
  byTab: ReadonlyMap<string, BrowserPickTab>,
  tabId: string,
  change: (tab: BrowserPickTab) => BrowserPickTab
): ReadonlyMap<string, BrowserPickTab> {
  const next = new Map(byTab)
  next.set(tabId, change(byTab.get(tabId) ?? IDLE_PICK))
  return next
}

type EndedEvent = Extract<PickEvent, { kind: 'ended' }>

/**
 * What an `ended` event leaves: nothing held, except a page change's capture
 * (025-FR-053), marked with main's kind of navigation. A page change that
 * names none is taken as another address, the kind that refuses a send.
 */
function ended(tab: BrowserPickTab, event: EndedEvent): BrowserPickTab {
  const keep = event.reason === 'pageChanged' && tab.capture !== null
  return {
    ...tab,
    capturing: false,
    frozen: false,
    capture: keep && tab.capture !== null ? { ...tab.capture, afterNavigation: event.navigation ?? 'elsewhere' } : null
  }
}

/** Whether two summaries name the same element of the chain (its path and name). */
function sameElement(a: PickSummary, b: PickSummary): boolean {
  return a.name === b.name && a.ancestors.length === b.ancestors.length && a.ancestors.every((name, i) => name === b.ancestors[i])
}

function reduce(tab: BrowserPickTab, event: PickEvent, now: number): BrowserPickTab {
  switch (event.kind) {
    case 'mode':
      return event.on ? { ...tab, on: true } : { ...tab, on: false, label: null, capturing: false }
    case 'highlight':
      return event.byKey === true ? { ...tab, label: event.label, keyLabel: event.label, keySeq: tab.keySeq + 1 } : { ...tab, label: event.label }
    case 'note':
      return { ...tab, note: event.note, noteSeq: tab.noteSeq + 1 }
    case 'capturing':
      return { ...tab, capturing: true }
    case 'captured':
      return {
        ...tab,
        capturing: false,
        frozen: false,
        capture: {
          captureId: event.captureId,
          summary: event.summary,
          changedAt: null,
          afterNavigation: null,
          pickPoint: event.pickPoint === undefined ? null : { x: event.pickPoint.x, y: event.pickPoint.y }
        }
      }
    case 'captureFailed':
      return { ...tab, capturing: false }
    case 'refined': {
      if (tab.capture?.captureId !== event.captureId) return tab
      const moved = !sameElement(tab.capture.summary, event.summary)
      return { ...tab, capture: { ...tab.capture, summary: event.summary, changedAt: moved ? now : tab.capture.changedAt } }
    }
    case 'frozen':
      return tab.capture?.captureId === event.captureId ? { ...tab, frozen: true } : tab
    case 'ended':
      return ended(tab, event)
  }
}

export const useBrowserPickStore = create<BrowserPickStoreState>(set => ({
  byTab: new Map(),

  apply: (event, now = performance.now()) =>
    set(state => ({ byTab: update(state.byTab, event.tabId, tab => reduce(tab, event, now)) })),

  showNote: (tabId, note) =>
    set(state => ({ byTab: update(state.byTab, tabId, tab => ({ ...tab, note, noteSeq: tab.noteSeq + 1 })) })),

  clearNote: (tabId, seq) =>
    set(state => {
      const tab = state.byTab.get(tabId)
      if (tab === undefined || tab.noteSeq !== seq || tab.note === null) return state
      return { byTab: update(state.byTab, tabId, current => ({ ...current, note: null })) }
    }),

  dropCapture: (tabId, captureId) =>
    set(state => {
      const tab = state.byTab.get(tabId)
      if (tab?.capture?.captureId !== captureId) return state
      return { byTab: update(state.byTab, tabId, current => ({ ...current, capture: null, frozen: false })) }
    }),

  setDraft: (tabId, text) =>
    set(state => {
      if ((state.byTab.get(tabId) ?? IDLE_PICK).draft === text) return state
      return { byTab: update(state.byTab, tabId, current => ({ ...current, draft: text })) }
    }),

  forget: tabId =>
    set(state => {
      if (!state.byTab.has(tabId)) return state
      const byTab = new Map(state.byTab)
      byTab.delete(tabId)
      return { byTab }
    })
}))
