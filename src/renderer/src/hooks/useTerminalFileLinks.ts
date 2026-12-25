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
 *   the joined path names a real file
 */

import { useEffect, useRef, useMemo, useCallback, useState } from 'react'
import type { Terminal, ILinkProvider, ILink, ILinkDecorations } from '@xterm/xterm'
import type React from 'react'
import type { FileNode } from '../../../preload/index'
import {
  createPathCache,
  resolvePath,
  normalizePath,
  isSearchableBareName
} from '../utils/filePathLinks.logic'
import { detectTerminalFiles } from '../utils/fileUrlLinks.logic'
import { findRealFiles, type ProbeText } from '../utils/pathProbe.logic'
import { createTerminalFileLink } from './terminalFileLink'
import { useFilenameIndex } from './useFilenameIndex'
import { useLatestRef } from './useLatestRef'
import {
  extractFilenameFromPath,
  mergeNameSearch,
  resolvePathSmart,
  type SmartResolutionResult
} from '../utils/smartPathResolver.logic'
import type { PathScore } from '../utils/pathScoring'
import { findCliWrapGroup, findPathWrapGroup, joinedPosToBuffer, type JoinSegment } from '../utils/cliWrapJoin.logic'
import { logger } from '../utils/logger'
import { fileGateway } from '../services/fileGateway'
import { terminalGateway } from '../services/terminalGateway'
import { NOTHING_FOUND, searchProjectByName } from './projectNameSearch'

export { clearNameSearchCache, searchProjectByName } from './projectNameSearch'

// Create a module-level cache shared across hook instances
// This ensures cache hits across terminal restarts and multiple terminals
const pathCache = createPathCache(100, 30000)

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
// Visual decoration for smart-resolved links (blue underline)
const SMART_LINK_DECORATIONS: ILinkDecorations = {
  underline: true,
  pointerCursor: true
}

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

  // Validate path via IPC with caching
  const validatePath = useCallback(
    async (path: string): Promise<{ exists: boolean; absolutePath?: string }> => {
      // Check cache first
      const cached = pathCache.get(path)
      if (cached) {
        return {
          exists: cached.exists,
          absolutePath: cached.absolutePath || undefined
        }
      }

      try {
        const result = await fileGateway.validatePath({ filePath: path })

        // Inside the project or not: main warns before the first one outside opens
        const { exists } = result

        // Cache the result
        pathCache.set(path, {
          exists,
          absolutePath: exists ? result.absolutePath || null : null,
          timestamp: Date.now()
        })

        return {
          exists,
          absolutePath: exists ? result.absolutePath : undefined
        }
      } catch (e) {
        const errorMsg = e instanceof Error ? e.message : String(e)
        logger.warn(`[FileLinks] Path validation error: ${errorMsg}`)
        return { exists: false }
      }
    },
    []
  )

  // Create ILinkProvider
  const linkProvider = useMemo<ILinkProvider | null>(() => {
    if (!terminal) return null

    return {
      provideLinks: async (
        bufferLineNumber: number,
        callback: (links: ILink[] | undefined) => void
      ) => {
        try {
          const buffer = terminal.buffer.active
          const bufferIndex = bufferLineNumber - 1

          // Get the line content from xterm buffer
          const line = buffer.getLine(bufferIndex)
          if (!line) {
            callback(undefined)
            return
          }

          // Phase 1: Build full logical line by joining xterm-wrapped continuations.
          // xterm.js marks continuation lines with isWrapped when content
          // exceeds terminal.cols and wraps to the next row.
          let logicalStart = bufferIndex
          while (logicalStart > 0) {
            const checkLine = buffer.getLine(logicalStart)
            if (!checkLine?.isWrapped) break
            logicalStart--
          }

          let logicalEnd = bufferIndex
          while (true) {
            const nextLine = buffer.getLine(logicalEnd + 1)
            if (!nextLine?.isWrapped) break
            logicalEnd++
          }

          // Join all lines in the logical group
          let logicalText = ''
          let lineWidths: number[] = []
          for (let i = logicalStart; i <= logicalEnd; i++) {
            const bufLine = buffer.getLine(i)
            if (bufLine) {
              const text = bufLine.translateToString(true)
              lineWidths.push(text.length)
              logicalText += text
            }
          }

          // Phase 2: CLI-wrap joining for tool-formatted line breaks.
          // CLI tools (e.g., Claude Code) insert explicit \n + indentation
          // to wrap long paths. These are separate buffer lines with
          // isWrapped: false, so Phase 1 doesn't catch them.
          let cliSegments: JoinSegment[] | null = null

          const getBufferLine = (idx: number): string | null => {
            const bufLine = buffer.getLine(idx)
            if (!bufLine) return null
            return bufLine.translateToString(true)
          }

          const cliGroup = findCliWrapGroup(logicalStart, getBufferLine)

          if (cliGroup) {
            // Phase 2 replaces Phase 1 data entirely – the CLI group is the
            // authoritative context for file-path detection. This is safe
            // because CLI-formatted lines (explicit \n + indentation) are
            // short and do not also trigger xterm wrapping.
            logicalText = cliGroup.joinedText
            logicalStart = cliGroup.groupStart
            logicalEnd = cliGroup.groupEnd
            lineWidths = cliGroup.segments.map((s) => s.text.length)
            cliSegments = cliGroup.segments
          }

          // Detect file paths in the full logical line
          const matches = detectTerminalFiles(logicalText)

          // Get CWD for relative path resolution
          const cwd = await fetchCwd()

          // Paths that are real files, whatever their spelling; one a program
          // broke over rows comes first, so its half never becomes a link
          const findFile = async (path: string): Promise<string | null> => {
            const isAbsolute = /^(?:[\\/]|~[\\/]|[A-Za-z]:)/.test(path)
            const asked = isAbsolute ? path : normalizePath(resolvePath(path, cwd || '', projectRoot || ''))
            const answer = await validatePath(asked)
            return answer.exists ? (answer.absolutePath ?? asked) : null
          }
          const broken = logicalStart === logicalEnd
            ? [findPathWrapGroup(bufferIndex, getBufferLine), findPathWrapGroup(bufferIndex, getBufferLine, ' ')]
            : []
          const texts: ProbeText[] = [
            ...broken.flatMap((g) => (g ? [{ text: g.joinedText, segments: g.segments, crossingOnly: true }] : [])),
            { text: logicalText, segments: cliSegments, crossingOnly: false }
          ]
          const realFiles = (await Promise.all(texts.map((text) => findRealFiles(text, findFile)))).flat()
          if (matches.length === 0 && realFiles.length === 0) {
            callback(undefined)
            return
          }

          // Helper: convert logical text position to buffer coordinates (1-based)
          // xterm underlines and marks the end cell too: a range ends ON the last character
          const logicalToBuffer = (pos: number, segments: readonly JoinSegment[] | null = cliSegments): { x: number; y: number } => {
            // When CLI-wrap joining is active, delegate to the tested
            // joinedPosToBuffer and convert 0-based output to xterm 1-based
            if (segments) {
              const mapped = joinedPosToBuffer(pos, segments)
              return {
                x: mapped.columnOffset + 1,
                y: mapped.bufferIndex + 1
              }
            }

            let remaining = pos
            for (let i = 0; i < lineWidths.length; i++) {
              if (remaining < lineWidths[i]) {
                return { x: remaining + 1, y: logicalStart + i + 1 }
              }
              remaining -= lineWidths[i]
            }
            const lastIdx = lineWidths.length - 1
            return { x: lineWidths[lastIdx] + 1, y: logicalStart + lastIdx + 1 }
          }

          // Resolve a candidate path via smart resolution (with file tree) or simple validation
          const tryResolveCandidate = async (
            candidatePath: string
          ): Promise<{
            finalPath: string | null
            wasSmartResolved: boolean
            pendingCandidates: PathScore[] | null
            incomplete: boolean
          }> => {
            let finalPath: string | null = null
            let wasSmartResolved = false
            let pendingCandidates: PathScore[] | null = null
            let incomplete = false

            if (files.length > 0) {
              const smartResult: SmartResolutionResult = await resolvePathSmart({
                path: candidatePath,
                cwd,
                projectRoot,
                index: getIndex(),
                files,
                validateExactPath: async (p) => {
                  const v = await validatePath(p)
                  return v.exists
                },
                treeTruncated
              })

              if (smartResult.status === 'exact') {
                finalPath = smartResult.resolvedPath!
              } else if (smartResult.status === 'single-match') {
                finalPath = smartResult.resolvedPath!
                wasSmartResolved = true
              } else if (smartResult.status === 'multiple-matches') {
                pendingCandidates = smartResult.candidates!
                finalPath = smartResult.candidates![0].path
                wasSmartResolved = true
                incomplete = smartResult.incomplete === true
              }
            } else {
              const validation = await validatePath(candidatePath)
              if (validation.exists) {
                finalPath = validation.absolutePath || candidatePath
              }
            }

            return { finalPath, wasSmartResolved, pendingCandidates, incomplete }
          }

          // Convert matches to ILinks
          const links: ILink[] = []

          const cell = ({ x, y }: { x: number; y: number }): number => y * terminal.cols + x
          // On the asked row, and not a part of a link already there
          const isFree = (range: ILink['range']): boolean =>
            range.start.y <= bufferLineNumber &&
            range.end.y >= bufferLineNumber &&
            !links.some((link) => cell(range.start) <= cell(link.range.end) && cell(link.range.start) <= cell(range.end))

          for (const { match, absolutePath, segments } of realFiles) {
            const range = { start: logicalToBuffer(match.startIndex, segments), end: logicalToBuffer(match.endIndex - 1, segments) }
            if (!isFree(range)) continue
            links.push(createTerminalFileLink({
              range,
              text: match.fullMatch,
              path: absolutePath,
              open: () => onFileOpen(absolutePath, match.line, match.column)
            }))
          }

          for (const match of matches) {
            // Strip @-prefix from file references (e.g., @/path or @src/path from Claude Code CLI)
            // Keep original path for fallback (e.g., @types/node/index.d.ts is a valid npm scope)
            const hasAtPrefix = match.path.startsWith('@')
            const strippedPath = hasAtPrefix ? match.path.slice(1) : match.path

            // Resolve relative paths
            let resolvedPath = strippedPath
            if (!strippedPath.startsWith('/') && !strippedPath.match(/^[A-Za-z]:/)) {
              // Relative path - resolve against CWD or project root
              resolvedPath = resolvePath(strippedPath, cwd || '', projectRoot || '')
            }

            // Normalize the path
            resolvedPath = normalizePath(resolvedPath)

            // Try smart resolution (includes exact path validation as first step)
            const { finalPath: resolvedFinalPath, wasSmartResolved, pendingCandidates, incomplete } =
              await tryResolveCandidate(resolvedPath)
            let finalPath = resolvedFinalPath

            // For @-prefixed paths, try the original path with @ if stripped version failed
            // This handles npm scoped packages like @types/node/index.d.ts
            if (!finalPath && hasAtPrefix) {
              let originalResolvedPath = match.path
              if (!match.path.startsWith('/') && !match.path.match(/^[A-Za-z]:/)) {
                originalResolvedPath = resolvePath(match.path, cwd || '', projectRoot || '')
              }
              originalResolvedPath = normalizePath(originalResolvedPath)

              const fallbackValidation = await validatePath(originalResolvedPath)
              if (fallbackValidation.exists) {
                finalPath = fallbackValidation.absolutePath || originalResolvedPath
              }
            }

            // On an incomplete tree a bare name the index lacks may still be on
            // disk: it is a link whose click searches for it
            const searchOnly =
              !finalPath &&
              treeTruncated &&
              projectRoot !== null &&
              isSearchableBareName({ path: strippedPath, line: match.line, column: match.column })

            // Skip if no valid path found
            if (!finalPath && !searchOnly) continue

            const absolutePath = finalPath ?? ''
            const searchesOnClick = searchOnly || incomplete

            // Map logical positions to buffer coordinates (handles wrapped lines)
            const range = { start: logicalToBuffer(match.startIndex), end: logicalToBuffer(match.endIndex - 1) }
            if (!isFree(range)) continue

            // Create the link with optional smart-resolved decoration
            links.push(createTerminalFileLink({
              range,
              text: match.fullMatch, // includes @ prefix intentionally – shows CLI tool reference context
              path: searchesOnClick || pendingCandidates ? null : absolutePath,
              decorations: wasSmartResolved || searchOnly ? SMART_LINK_DECORATIONS : undefined,
              open: async () => {
                if (searchesOnClick) {
                  // The search runs on the click, never on hover (review of #320)
                  const name = extractFilenameFromPath(strippedPath)
                  const found = projectRoot ? await searchProjectByName(projectRoot, name) : NOTHING_FOUND
                  const candidates = mergeNameSearch(pendingCandidates?.map((c) => c.path) ?? [], found, match.path)
                  if (candidates.length === 0) {
                    onNameNotFound?.(name, { cutShort: found.truncated })
                    return
                  }
                  if (!onShowPicker) {
                    onFileOpen(candidates[0].path, match.line, match.column)
                    return
                  }
                  const selected = await onShowPicker(candidates, match.path, { incomplete: true })
                  if (selected) onFileOpen(selected, match.line, match.column)
                  return
                }
                // If multiple candidates and picker available, show picker
                if (pendingCandidates && onShowPicker) {
                  const selected = await onShowPicker(pendingCandidates, match.path)
                  if (selected) {
                    onFileOpen(selected, match.line, match.column)
                  }
                  // If null (cancelled), do nothing
                } else {
                  onFileOpen(absolutePath, match.line, match.column)
                }
              }
            }))
          }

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
    validatePath,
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
