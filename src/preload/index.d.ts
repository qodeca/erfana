// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { Api } from './index'
import type { LogEntry } from '../shared/ipc/logging-schema'

/**
 * The only bridges still on `window.api`'s type. Every bridge has a gateway in
 * `src/renderer/src/services/`; these two stay typed only because the
 * TerminalPanel hooks `useScreenshotCapture` (screenshot) and
 * `useTerminalDragDrop` (utils) still read them directly, and ESLint allows
 * exactly those reads in exactly those files. Empty this list when they move
 * to `screenshotGateway` and `utilsGateway`.
 */
type TerminalPanelBridges = 'utils' | 'screenshot'

declare global {
  interface Window {
    electron: {
      shell: {
        openExternal: (url: string) => Promise<void>
      }
    }
    /**
     * Derived from the preload object itself, so it cannot drift from it. The
     * renderer reaches every bridge through its gateway in `services/` (see
     * docs/ipc-patterns.md § Renderer gateways), so only the bridges the
     * TerminalPanel files still read are on this type.
     */
    api: Pick<Api, TerminalPanelBridges>
    /**
     * Area-select overlay API exposed only by the per-display overlay
     * BrowserWindows via `src/preload/screenshotOverlay.ts`. `undefined`
     * in every other renderer — declared optional so callers must guard.
     *
     * @see Issue #164 (lens-review F[6]) - split preload bundle.
     */
    overlayApi?: {
      areaSelected: (
        selection: import('../shared/ipc/screenshot-schema').AreaSelection
      ) => void
      areaCancelled: () => void
      /**
       * One-way log forward over the shared `logging:log` channel — the only
       * evidence trail the overlay window can produce (#60). Optional so a
       * stale bundle without it still type-checks at the call site.
       */
      log?: (entry: LogEntry) => void
    }
    /**
     * A browser popup host's own API (spec 025, commit 18), exposed only by
     * `src/preload/browserPopup.ts`. `undefined` in every other renderer.
     */
    browserPopupApi?: import('../shared/ipc/browser-popup-bridge-types').BrowserPopupBridge
    /**
     * E2E crash-injection flag, exposed by `src/preload/index.ts` only when the
     * main process appended `--erfana-force-crash` (unpackaged +
     * `ERFANA_E2E_FORCE_CRASH=1`). `undefined` in every normal run — declared
     * optional and literal `true` so callers must test for it explicitly.
     *
     * @see docs/designs/large-projects/design-issue-60.md §2.8
     */
    __ERFANA_FORCE_CRASH__?: true
    /** Installed by the renderer only when `api.testHooks.enabled` is true. */
    __erfanaTest?: {
      /** The text of a terminal's xterm buffer, or null for an unknown id */
      terminalText: (terminalId: string) => string | null
      /** The cursor position in a terminal's buffer, or null for an unknown id */
      terminalCursor: (terminalId: string) => { x: number; y: number } | null
      /**
       * The model value of the Monaco editor rendered inside `container`, or
       * null when no live editor is there
       */
      editorValue: (container: Element) => string | null
      /**
       * Where the Monaco editor inside `container` is scrolled and the line
       * its cursor is on, or null when no live editor (or no cursor) is there
       */
      editorView: (container: Element) => { scrollTop: number; cursorLine: number } | null
      /**
       * Put the cursor of the Monaco editor inside `container` at a model
       * position (1-based; clamped to the model) and scroll it into view.
       * Returns where the cursor ended up, or null when no live editor is there
       */
      editorSetCursor: (
        container: Element,
        lineNumber: number,
        column: number
      ) => { lineNumber: number; column: number } | null
      /**
       * Hold (`on`) or let go the autosave of the editor tab `panelId`; a
       * release re-arms the autosave delay. Returns whether it is held now
       */
      autosaveHold: (panelId: string, on: boolean) => boolean
      /** Drive the editor area's dockview (engine plan A3 e2e): see `src/renderer/src/testHooks/dockTestHook.ts` */
      dock: (op: import('../renderer/src/testHooks/dockTestHook').DockTestOp) => string | number | boolean | null
    }
  }
}
