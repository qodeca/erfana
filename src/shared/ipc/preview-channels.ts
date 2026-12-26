// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * HTML preview IPC channel names (Issue #74, work item 40; design §4.1).
 *
 * Type-safe channel name constants for the `WebContentsView`-backed HTML
 * preview. Using constants eliminates typos and enables refactoring across the
 * main/preload/renderer boundary.
 *
 * @see Issue #74 - HTML preview with CSS and JavaScript execution
 * @see docs/designs/html-preview/sd-074-html-preview.md §4.1 - Channels
 */

/**
 * Preview control channels (renderer → main).
 *
 * `setBounds`, `setVisibility` and `activeTab` use send/on (not invoke) — they
 * are fire-and-forget updates, the first two high-frequency. The rest use
 * invoke/handle.
 */
export const PreviewChannels = {
  /** Check whether a path is eligible to open as a running preview */
  CHECK_ELIGIBILITY: 'preview:checkEligibility',
  /** Open a preview for a panel (mints the view; may refuse if one is live) */
  OPEN: 'preview:open',
  /** Close and destroy the preview for a panel (bounded destroy) */
  CLOSE: 'preview:close',
  /** Update the native view bounds (send/on; stale seqs dropped) */
  SET_BOUNDS: 'preview:setBounds',
  /** Update view visibility with a diagnostic reason (send/on) */
  SET_VISIBILITY: 'preview:setVisibility',
  /**
   * A preview tab became the window's active tab, or stopped being it (send/on).
   * Main cannot see it for a page that is hidden or not running, and View >
   * Reload must act on that tab, never on Erfana's window.
   */
  ACTIVE_TAB: 'preview:activeTab',
  /** Reload the previewed page */
  RELOAD: 'preview:reload',
  /** Approve a remote host, writing back to the project allowlist */
  APPROVE_HOST: 'preview:approveHost',
  /** Start / advance an in-page find */
  FIND: 'preview:find',
  /** Stop the active in-page find */
  STOP_FIND: 'preview:stopFind',
  /** Export the live previewed page to PDF */
  EXPORT_PDF: 'preview:exportPdf',
  /**
   * Show another page in a tab, or step its history (issue #124). An invoke in
   * two phases: `check` before anything happens, `commit` once the renderer has
   * resolved the other tabs showing the target.
   */
  NAVIGATE: 'preview:navigate',
  /**
   * Put keyboard focus in the previewed page (issue #124, QG-8 U1).
   *
   * The keyboard's only way into a page that a pointer reaches by clicking it:
   * the native view is not in the renderer's tab order, and every forwarded
   * accelerator needs focus to be inside the page already. Escape is the way
   * back out (`preview:forwardedShortcut`).
   */
  FOCUS_PAGE: 'preview:focusPage',
  /**
   * Copy the text selected in the previewed page to the system clipboard
   * (#463): the right-click menu's Copy selection. Main runs the page's own
   * Copy command; the text never travels to the renderer.
   */
  COPY_SELECTION: 'preview:copySelection',
  /** Select all of the previewed page: the same menu's Select all. Nothing but a flag comes back. */
  SELECT_ALL: 'preview:selectAll'
} as const

/**
 * Preview event channels (main → renderer push, send/on pattern).
 */
export const PreviewEvents = {
  /** The failure log for a panel changed (coalesced) */
  FAILURES_CHANGED: 'preview:failuresChanged',
  /**
   * A remote host was blocked, with everything it was refused for.
   *
   * Drives the permission band's blocked list. De-duplicated main-side: an event
   * is sent only when a host is new to this view or its set of refused KINDS
   * grew, so a page pulling forty assets from one host sends one message, not
   * forty. It used to carry a `notify` flag — the verdict of a three-toast budget
   * — which went with the toasts it existed to ration.
   */
  HOST_BLOCKED: 'preview:hostBlocked',
  /**
   * The project's approved-host set, as main knows it.
   *
   * Sent on open (so a project opened tomorrow can SHOW what was granted
   * yesterday — nothing anywhere did that before) and after an approval, fanned
   * out to every live view of the project so a second panel is not stale.
   */
  ALLOWLIST_CHANGED: 'preview:allowlistChanged',
  /** An in-page find produced a final result */
  FIND_RESULT: 'preview:findResult',
  /** The still-frame captured on hide changed */
  STILL_FRAME_CHANGED: 'preview:stillFrameChanged',
  /** The load state for a panel changed */
  LOAD_STATE_CHANGED: 'preview:loadStateChanged',
  /** The colour painted behind the page changed (chrome vs the page's own paper) */
  BACKDROP_CHANGED: 'preview:backdropChanged',
  /** An enumerated keyboard accelerator was forwarded from the sealed page */
  FORWARDED_SHORTCUT: 'preview:forwardedShortcut',
  /** A link in the page resolved to a project file the renderer should open */
  OPEN_FILE_REQUESTED: 'preview:openFileRequested',
  /**
   * A bounds push has been APPLIED and the page has repainted at the new size.
   *
   * Only sent for a push that asked for it. `setBounds` is otherwise
   * fire-and-forget, which is fine for the steady state but not for a change
   * that REVEALS Erfana's own chrome: until the page has actually moved, it is
   * still painting over the area, and a native view takes input over its rect
   * whatever the DOM says. Anything that puts controls in newly revealed space
   * must wait for this.
   */
  BOUNDS_APPLIED: 'preview:boundsApplied',
  /**
   * A visibility change has been APPLIED — the native view is really hidden.
   *
   * The mirror of BOUNDS_APPLIED, and for the same reason. `setVisibility` is
   * fire-and-forget, and the hide path awaits a `capturePage` before it calls
   * `setVisible(false)`, so the view can still be on screen tens of milliseconds
   * after the renderer asked for it to go. Anything that reveals Erfana's own
   * controls BECAUSE the page was hidden has to wait for this, or it draws them
   * into space a frozen texture may still occupy.
   */
  VISIBILITY_APPLIED: 'preview:visibilityApplied',
  /**
   * A load main started has committed: the tab shows another page, or another
   * place in the same one (issue #124). The page named here always comes from
   * main's gated history entry, never from the URL that committed.
   */
  PAGE_CHANGED: 'preview:pageChanged',
  /**
   * A window-edge resize hid this panel's view (`held: true`) or ended
   * (`held: false`, issue #124). The renderer answers the end with a settled
   * bounds push, and main shows the view again once that push is applied.
   */
  RESIZE_HOLD: 'preview:resizeHold',
  /**
   * View > Reload was picked over this preview tab. Sent to the tab's own
   * window only: the panel does what its reload key does, also for a tab whose
   * page could not open, which main has no view of.
   */
  RELOAD_REQUESTED: 'preview:reloadRequested'
} as const

/**
 * Union types for channel-name validation.
 */
export type PreviewChannel = (typeof PreviewChannels)[keyof typeof PreviewChannels]
export type PreviewEvent = (typeof PreviewEvents)[keyof typeof PreviewEvents]
