// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Prompt dialog drafts (#530 slice 6, QG F11; Routine choice "Drafts"): the
 * text typed in a prompt dialog is kept per target until it is sent or its tab
 * closes, so Esc or Cancel never loses it.
 *
 * - Keyed `{tab}|{target}|{action}` ({@link promptDraftKey}): the tab is the
 *   editor panel id (the browser: its tab id), the target the selected thing
 *   (a line range, a DOM path, an element's chain), the action the prompt.
 * - `PromptDialog` reads and writes it through its config's `draftKey`; the
 *   body and the field stay controlled and never import it.
 * - Comment drafts are not here: they stay in the comments' own session drafts.
 * - In memory only: nothing typed is written to disk.
 */
import { create } from 'zustand'

/** The separator between the key's parts. */
const SEP = '|'

/**
 * The draft key of one prompt.
 *
 * @param tab - The editor panel id, or the browser tab id
 * @param target - What was selected, as one string
 * @param action - The prompt template id
 * @returns `{tab}|{target}|{action}`
 */
export function promptDraftKey(tab: string, target: string, action: string): string {
  return [tab, target, action].join(SEP)
}

/** Store contract. */
export interface PromptDraftStoreState {
  readonly drafts: ReadonlyMap<string, string>
  /** The draft under `key`, or `''`. */
  get: (key: string) => string
  /** Keep `text` under `key`; an empty text removes the draft. */
  set: (key: string, text: string) => void
  /** The prompt was sent: its draft goes. */
  clear: (key: string) => void
  /** The tab closed: every draft it held goes. */
  forgetTab: (tab: string) => void
}

export const usePromptDraftStore = create<PromptDraftStoreState>((set, get) => ({
  drafts: new Map(),

  get: key => get().drafts.get(key) ?? '',

  set: (key, text) =>
    set(state => {
      if ((state.drafts.get(key) ?? '') === text) return state
      const drafts = new Map(state.drafts)
      if (text === '') drafts.delete(key)
      else drafts.set(key, text)
      return { drafts }
    }),

  clear: key =>
    set(state => {
      if (!state.drafts.has(key)) return state
      const drafts = new Map(state.drafts)
      drafts.delete(key)
      return { drafts }
    }),

  forgetTab: tab =>
    set(state => {
      const prefix = `${tab}${SEP}`
      const kept = [...state.drafts].filter(([key]) => !key.startsWith(prefix))
      return kept.length === state.drafts.size ? state : { drafts: new Map(kept) }
    })
}))
