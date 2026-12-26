// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * useTerminalFileLinks Hook
 *
 * React hook that detects file paths in terminal output and creates clickable links
 * that open files in the Monaco editor.
 *
 * Uses xterm.js ILinkProvider API to detect file paths in terminal lines,
 * validates them via IPC, and provides click handlers to open them.
 *
 * Features:
 * - Detects absolute, relative, and project-relative paths
 * - Supports line:column notation (:42:10, (15,3))
 * - Path validation with LRU cache to minimize IPC calls
 * - CWD resolution for relative paths
 * - Cross-platform path handling (Windows/POSIX)
 * - Smart resolution: Falls back to filename search when exact path not found
 * - File picker dialog when multiple matches exist
 * - CLI-wrap joining: Detects multi-line tool output (Write(, Saved to, etc.)
 *   and joins split paths before detection
 * - Hard-wrapped paths: a path any program broke over rows is one link, when
 *   the joined path names a real file; inside a table cell too
 *
 * The steps for one row are in `terminalRowLinks.ts`.
 */

import { useEffect, useRef, useMemo, useCallback, useState } from 'react'
import type { Terminal, ILinkProvider, ILink } from '@xterm/xterm'
import type React from 'react'
import type { FileNode } from '../../../preload/index'
import { findRowLinks } from './terminalRowLinks'
import { useFilenameIndex } from './useFilenameIndex'
import { useLatestRef } from './useLatestRef'
import type { PathScore } from '../utils/pathScoring'
import { logger } from '../utils/logger'
import { terminalGateway } from '../services/terminalGateway'

export { clearNameSearchCache, searchProjectByName } from './projectNameSearch'

export interface UseTerminalFileLinksOptions {
  /** Reference to xterm Terminal instance */
  terminalRef: React.RefObject<Terminal | null>
  /** Terminal ID for fetching CWD */
  terminalId: string | null
  /** Current project root for resolving project-relative paths */
  projectRoot: string | null
  /**
   * Project file tree for smart resolution.
   * When provided, enables smart file lookup when exact path validation fails.
   */
  files?: FileNode[]
  /**
   * `files` is incomplete: a walk bound left some folder unread (review
   * finding 32, `useMergedProjectFiles`). Links still come from `files` on
   * hover, so they show at once; a click then searches the project in main
   * (bounded, confined to the project) and offers every match in the picker,
   * a single one too. A bare file name `files` lacks is a link too, whose
   * click runs that search ({@link UseTerminalFileLinksOptions.onNameNotFound}
   * when it finds nothing).
   */
  treeTruncated?: boolean
  /**
   * A clicked name was searched for and nothing was found (an incomplete
   * tree). `cutShort`: the search did not finish – a bound stopped it, main
   * was busy, or it failed – so the file may still exist.
   */
  onNameNotFound?: (filename: string, details: { cutShort: boolean }) => void
  /**
   * Callback when a file link is clicked.
   * Should open the file in the Monaco editor at the specified position.
   *
   * @param filePath Absolute path to the file
   * @param line Optional line number (1-based)
   * @param column Optional column number (1-based)
   */
  onFileOpen: (filePath: string, line?: number, column?: number) => void
  /**
   * Callback to show file picker when multiple candidates match.
   * If not provided, the first (best-ranked) candidate is used automatically.
   *
   * @param candidates Ranked list of matching file paths
   * @param query The original query string
   * @returns Promise resolving to selected path, or null if cancelled
   */
  onShowPicker?: (candidates: PathScore[], query: string, options?: { incomplete?: boolean }) => Promise<string | null>
  /**
   * Optional error handler for link provider errors.
   * Note: Should be memoized (useCallback) to prevent unnecessary re-renders.
   */
  onError?: (error: Error) => void
}

export interface UseTerminalFileLinksReturn {
  /** The registered ILinkProvider instance (null if terminal not ready) */
  linkProvider: ILinkProvider | null
  /** Whether the link provider is ready and registered */
  isReady: boolean
}

/**
 * Hook for creating clickable file links in terminal output.
 *
 * Automatically:
 * - Detects file paths in terminal lines as they're rendered
 * - Validates paths exist via IPC (with caching)
 * - Resolves relative paths using terminal CWD and project root
 * - Creates clickable links that open files in the editor
 *
 * @param options Configuration and callbacks
 * @returns Object with linkProvider and isReady status
 *
 * @example
 * ```tsx
 * const { isReady } = useTerminalFileLinks({
 *   terminal: xtermRef.current,
 *   terminalId: terminalId,
 *   projectRoot: projectPath,
 *   onFileOpen: (filePath, line, column) => {
 *     // Open file in Monaco editor at line:column
 *     openFileInEditor(filePath, line, column)
 *   }
 * })
 * ```
 */
export function useTerminalFileLinks(
  options: UseTerminalFileLinksOptions
): UseTerminalFileLinksReturn {
  const {
    terminalRef,
    terminalId,
    projectRoot,
    files = [],
    treeTruncated = false,
    onFileOpen,
    onShowPicker,
    onNameNotFound,
    onError
  } =
    options

  // The terminal instance, mirrored from the caller's ref into state so render
  // never reads the ref (null until the terminal is created). The caller
  // (TerminalPanel) sets its ref before it reports the new terminal's id and
  // clears it together with the id, so re-reading on an id change sees every
  // instance. The mirror remembers which id it was read for and counts only
  // for that id: on the render where the id changes (a teardown disposes the
  // old xterm first) the stale instance is already gone, so nothing is ever
  // registered on a disposed terminal while the effect catches up.
  const [mirror, setMirror] = useState<{ terminalId: string | null; terminal: Terminal | null }>({
    terminalId: null,
    terminal: null
  })
  const terminal = mirror.terminalId === terminalId ? mirror.terminal : null
  // The ref object itself is read through a latest ref, NOT listed as a
  // dependency: a caller that builds a fresh `{ current }` each render (the
  // tests do) would otherwise re-run the check every render, find a "new"
  // instance every time and loop.
  const terminalRefLatest = useLatestRef(terminalRef)

  // Check terminal availability when terminalId changes (terminal created)
  useEffect(() => {
    const checkTerminal = () => {
      const current = terminalRefLatest.current.current
      // Same id and instance: keep the old object, so React bails out
      setMirror((prev) =>
        prev.terminalId === terminalId && prev.terminal === current ? prev : { terminalId, terminal: current }
      )
    }

    // Check immediately
    checkTerminal()

    // If no terminal yet but we have terminalId, poll briefly
    // (terminal ref is set synchronously after terminal creation)
    if (terminalId && !terminalRefLatest.current.current) {
      const timeoutId = setTimeout(checkTerminal, 100)
      return () => clearTimeout(timeoutId)
    }

    return undefined
  }, [terminalId, terminalRefLatest])

  // Use filename index for smart resolution
  const { getIndex } = useFilenameIndex({ files })

  // Cache CWD to avoid repeated IPC calls
  const cwdRef = useRef<string | null>(null)

  // Fetch CWD from terminal service
  const fetchCwd = useCallback(async (): Promise<string | null> => {
    if (!terminalId) return null

    try {
      const result = await terminalGateway.getInfo(terminalId)
      if (result.success && result.info) {
        cwdRef.current = result.info.cwd
        return result.info.cwd
      }
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : String(e)
      logger.warn(`[FileLinks] Failed to get terminal CWD: ${errorMsg}`)
    }

    return cwdRef.current
  }, [terminalId])

  // Create ILinkProvider
  const linkProvider = useMemo<ILinkProvider | null>(() => {
    if (!terminal) return null

    return {
      provideLinks: async (
        bufferLineNumber: number,
        callback: (links: ILink[] | undefined) => void
      ) => {
        try {
          // Asked once per row, and only when a relative path is on it
          let cwd: Promise<string | null> | null = null
          const getCwd = (): Promise<string | null> => (cwd ??= fetchCwd())
          const links = await findRowLinks(
            terminal,
            bufferLineNumber,
            { getCwd, projectRoot, files, treeTruncated, getIndex },
            { onFileOpen, onShowPicker, onNameNotFound }
          )
          callback(links.length > 0 ? links : undefined)
        } catch (e) {
          logger.error('[FileLinks] Error providing file links:', e instanceof Error ? e : undefined)
          onError?.(e instanceof Error ? e : new Error(String(e)))
          callback(undefined)
        }
      }
    }
  }, [
    terminal,
    fetchCwd,
    projectRoot,
    files,
    treeTruncated,
    getIndex,
    onFileOpen,
    onShowPicker,
    onNameNotFound,
    onError
  ])

  // Register the link provider with xterm
  useEffect(() => {
    if (!terminal || !linkProvider) return

    // Guard: Check if registerLinkProvider exists (may not exist in mocked terminals)
    if (typeof terminal.registerLinkProvider !== 'function') {
      logger.warn('[FileLinks] Terminal does not support registerLinkProvider')
      return
    }

    const disposable = terminal.registerLinkProvider(linkProvider)

    return () => {
      disposable.dispose()
    }
  }, [terminal, linkProvider])

  return {
    linkProvider,
    // The provider is null exactly when there is no terminal (see the memo);
    // reading the provider object here would count as reading its refs
    isReady: terminal !== null
  }
}
