// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser tab's one always-mounted, visually hidden polite region for
 * Select mode and send (spec 025, 025-FR-025, 025-FR-027, 025-FR-060; design
 * § Announcements, M-45; plan D15, D24, D30, M9). The visible status has no
 * live role, so the pointer's hover label stays silent; this region says only
 * what is listed (`pickAnnouncement`):
 *
 * - "Sent {action} to {terminal}." – the only sign of a send (plan D24);
 * - the outlined element after Up or Down, and the walk's end notes
 *   ("Top of the page", "Back at the element you started from") – the user's
 *   own key press, which the outline alone does not tell a screen reader
 *   (plan D30); a pointer hover is never said;
 * - "Capturing…" for each capture, and "Page paused." once per Select
 *   session – after the first, the user knows what the freeze means (M9);
 * - the page change, element gone and load-a-page notes; Select mode on and off;
 * - "1 site request waiting." when a site request arrives while the Select
 *   menu or the dialog holds the strip still (S-28, plan T10): the request
 *   shows as its own strip row once the menu or dialog closes, and the status
 *   bar that used to count it is gone (#530).
 *
 * Each sentence replaces the region's child under a new key, so the same
 * sentence said twice in a row is still announced.
 */
import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { IDLE_PICK, useBrowserPickStore, type BrowserPickTab } from '../../../stores/useBrowserPickStore'
import { heldRequestsText, pickAnnouncement, type PickAnnounceFacts } from './pickRow.logic'
import type { SentAnnouncement } from './useBrowserPick'
import { BROWSER_TEST_IDS } from './browserTestIds'

/** Props for {@link PickAnnouncer}. */
export interface PickAnnouncerProps {
  readonly tabId: string | null
  /** The last successful send's sentence, numbered (`useBrowserPick.sent`), or `null`. */
  readonly sent: SentAnnouncement | null
  /** Site requests held while the Select menu or dialog is open (S-28); 0 when none. */
  readonly heldRequests?: number
}

/** The facts of `tab` the region speaks about – never its pointer hover label. */
function storeFacts(tab: BrowserPickTab): Omit<PickAnnounceFacts, 'sent' | 'sentSeq'> {
  return {
    on: tab.on,
    frozen: tab.frozen,
    captureId: tab.capture?.captureId ?? null,
    capturing: tab.capturing,
    note: tab.note,
    noteSeq: tab.noteSeq,
    keyLabel: tab.keyLabel,
    keySeq: tab.keySeq
  }
}

function sameFacts(a: PickAnnounceFacts, b: PickAnnounceFacts): boolean {
  return (Object.keys(a) as Array<keyof PickAnnounceFacts>).every(key => a[key] === b[key])
}

/**
 * Renders the region.
 *
 * @param props - {@link PickAnnouncerProps}
 * @returns The hidden live region
 */
export function PickAnnouncer({ tabId, sent, heldRequests = 0 }: PickAnnouncerProps): JSX.Element {
  const fromStore = useBrowserPickStore(useShallow(s => storeFacts(tabId === null ? IDLE_PICK : (s.byTab.get(tabId) ?? IDLE_PICK))))
  const facts: PickAnnounceFacts = { ...fromStore, sent: sent?.text ?? null, sentSeq: sent?.seq ?? 0 }
  const [seen, setSeen] = useState(facts)
  /** "Page paused." was said in this Select session (M9); a new session starts when Select mode turns on. */
  const [pausedSaid, setPausedSaid] = useState(false)
  const [said, setSaid] = useState({ text: '', seq: 0 })
  const [seenHeld, setSeenHeld] = useState(heldRequests)
  // A new held request is said once; the count going back to 0 (released into the strip) is not.
  if (seenHeld !== heldRequests) {
    setSeenHeld(heldRequests)
    const text = heldRequests > seenHeld ? heldRequestsText(heldRequests) : null
    if (text !== null) setSaid(prev => ({ text: `${text}.`, seq: prev.seq + 1 }))
  }
  // A change of state is said once, adjusted during render (React's pattern for state derived from a change).
  if (!sameFacts(seen, facts)) {
    setSeen(facts)
    const newSession = facts.on && !seen.on
    const text = pickAnnouncement(seen, facts, pausedSaid && !newSession)
    if (newSession) setPausedSaid(false)
    if (text === 'Page paused.') setPausedSaid(true)
    if (text !== null) setSaid(prev => ({ text, seq: prev.seq + 1 }))
  }
  return (
    <span className="erf-brw-hidden" aria-live="polite" data-testid={BROWSER_TEST_IDS.PICK_ANNOUNCER}>
      <span key={said.seq}>{said.text}</span>
    </span>
  )
}
