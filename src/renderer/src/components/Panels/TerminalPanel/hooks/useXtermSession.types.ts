// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What `useXtermSession` takes and returns.
 *
 * @module TerminalPanel/hooks/useXtermSession.types
 */

import type { MutableRefObject, RefObject } from 'react'
import type { Terminal } from '@xterm/xterm'
import type { FitAddon } from '@xterm/addon-fit'
import type { ShellKind } from '../../../../utils/shellPathEscape'
import type { TerminalMenuTarget } from '../terminalMenuTarget'

/** Anything with a `dispose()` – xterm disposables, parser hooks */
export interface Disposable {
  dispose: () => void
}

/**
 * Options for `useXtermSession`. The functions are read when a session
 * starts or tears down, never captured at mount, so passing new ones on each
 * render is fine.
 */
export interface UseXtermSessionOptions {
  /**
   * Ref holding the live xterm instance. Created by the panel because the
   * scroll, clipboard and screenshot hooks read it too.
   */
  xtermRef: MutableRefObject<Terminal | null>
  /** The element xterm opens in */
  containerRef: RefObject<HTMLDivElement | null>
  /** Registers the scroll-preserving parser hooks; called right after `open()` */
  registerParserHooks: (xterm: Terminal) => Disposable[]
  /** Custom key handler (clipboard keys, wrapped by scroll lock) */
  keyEventHandler: (event: KeyboardEvent) => boolean
  /** Custom wheel handler (scroll lock) */
  wheelEventHandler: (event: WheelEvent) => boolean
  /** Opens the terminal context menu at viewport coordinates */
  onContextMenu: (x: number, y: number, target?: TerminalMenuTarget) => void
  /** Attaches the external file-drop listeners for this instance and session */
  attachFileDrop: (xterm: Terminal, terminalIdRef: RefObject<string | null>) => void
  /** Detaches the external file-drop listeners */
  detachFileDrop: () => void
}

/**
 * Options for {@link UseXtermSessionReturn.teardownTerminal}.
 */
export interface TeardownOptions {
  /**
   * Also clear `terminalId` and `error` state. True when another session
   * follows (restart, project switch); false on unmount, where setting state
   * on an unmounting component is pointless.
   */
  resetState: boolean
}

/**
 * What `useXtermSession` returns.
 */
export interface UseXtermSessionReturn {
  /** Id of the live PTY session, or null while none exists */
  terminalId: string | null
  /** Same id, for callbacks that must read it without re-rendering */
  terminalIdRef: MutableRefObject<string | null>
  /** Quoting flavour of the live session's shell (#164), from `terminal:create` */
  shellKindRef: MutableRefObject<ShellKind | null>
  /** Fit addon of the live instance */
  fitAddonRef: MutableRefObject<FitAddon | null>
  /** Output before this timestamp is start-up noise and not counted as activity */
  warmupUntilRef: MutableRefObject<number>
  /** Start-up or runtime error shown by the panel */
  error: string | null
  /** Set or clear the panel error (PTY `terminal:error` events report here) */
  setError: (error: string | null) => void
  /**
   * Create the xterm instance and its PTY. Waits for the container to become
   * visible first when it is hidden. Errors are reported through `error`,
   * never thrown. A call while a start of the same generation is running
   * returns that start's promise; a call while a session is live does nothing.
   */
  start: () => Promise<void>
  /**
   * Start again only if the last start found no container – the panel showed
   * its error box in its place – and nothing tore the session down since.
   * The panel calls it when the container is rendered again. A teardown
   * clears the claim, so closing a project or a restart that is still
   * waiting for its kill never gets a shell from here.
   */
  startIfMissed: () => void
  /**
   * The single teardown. Synchronously, in this order: clears the session's
   * id, invalidates a start in flight (see the module doc), clears every
   * timer, stops a deferred start, removes every listener, releases the
   * session in the app stores, disposes xterm and nulls its refs; then kills
   * the PTY. Every step runs even if an earlier one throws; such errors are
   * logged, never thrown, so a caller that does not catch always gets here.
   *
   * @returns Resolves once the PTY kill has been answered (kill errors are logged)
   */
  teardownTerminal: (options: TeardownOptions) => Promise<void>
  /** Debounced Claude-status re-check for activity on `id` (#216) */
  nudgeClaudeStatus: (id: string) => void
  /**
   * Report that the `terminal:data` listener for `id` is attached. A clear
   * confirmation waiting for it is sent now: main flushes the output it held
   * back as soon as it gets the confirmation, so the listener must exist first.
   */
  onDataListenerAttached: (id: string) => void
  /** Report that the `terminal:data` listener for `id` is gone */
  onDataListenerDetached: (id: string) => void
}
