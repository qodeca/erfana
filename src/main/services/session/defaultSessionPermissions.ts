// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { Session, WebContents } from 'electron'
import { isTrustedAppWebContents } from '../../ipc/senderValidation'

/**
 * The only thing the app's own pages ask the browser for: the camera preview in
 * the photo-capture dialog (`useCameraCapture` requests `video`, `audio: false`).
 * Clipboard goes through the main process and screen capture through
 * `desktopCapturer`, so neither needs a page-level permission.
 */
const CAMERA_MEDIA_TYPE = 'video'

/**
 * The permissions a window's `<webview>` element needs to mirror its page's full screen (engine fix 6):
 * the `fullscreen` request and the `automatic-fullscreen` check Chromium 160 consults even with a gesture
 * (`electron-46-breaking-changes.md` row 46-11). See `browser/webview/hostFullscreen.ts`.
 */
const PAGE_FULLSCREEN_PERMISSIONS: ReadonlySet<string> = new Set(['fullscreen', 'automatic-fullscreen'])

export interface DefaultSessionPermissionOptions {
  /**
   * Whether the window `webContents` may go full screen now: one of its `<webview>` pages is in page
   * full screen (`hostFullscreenGrants.allows`). Absent: never.
   */
  readonly pageFullscreenHost?: (webContents: WebContents) => boolean
}

interface PermissionQuery {
  /**
   * The `webContents` asking. Must be one of Erfana's own registered windows:
   * a browser tab that loaded the renderer entry carries the same URL but not
   * the same identity (spec 025, 025-NFR-001). `null` – which Electron passes
   * for some checks, e.g. cross-origin sub-frames – is never trusted.
   */
  webContents: WebContents | null
  permission: string
  /** URL of the frame asking (full URL, not just an origin). */
  requestingUrl: string | undefined
  isMainFrame: boolean
  /** Media kinds being asked for; empty or unknown kinds are never allowed. */
  mediaTypes: readonly string[]
}

/**
 * Allow/deny decision shared by the request and check handlers.
 *
 * Allowed: `media` for video only, from the top-level page of one of the app's
 * own windows – identity and the renderer URL both required – and, from the same
 * page, full screen while one of that window's `<webview>` pages is in page full
 * screen (`options.pageFullscreenHost`). Everything else is denied, including
 * audio-capable media requests.
 */
export function isPermissionAllowed(query: PermissionQuery, options: DefaultSessionPermissionOptions = {}): boolean {
  if (!query.isMainFrame) return false
  if (!isTrustedAppWebContents(query.webContents, query.requestingUrl)) return false
  if (PAGE_FULLSCREEN_PERMISSIONS.has(query.permission)) {
    return query.webContents !== null && options.pageFullscreenHost?.(query.webContents) === true
  }
  if (query.permission !== 'media') return false
  return query.mediaTypes.length > 0 && query.mediaTypes.every((t) => t === CAMERA_MEDIA_TYPE)
}

/**
 * Install permission handlers on the default session (the one the main window
 * uses). Without them Electron grants every permission request.
 */
export function installDefaultSessionPermissions(defaultSession: Session, options: DefaultSessionPermissionOptions = {}): void {
  defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const mediaTypes =
      'mediaTypes' in details && details.mediaTypes ? details.mediaTypes : []
    callback(
      isPermissionAllowed({
        webContents,
        permission,
        requestingUrl: details.requestingUrl,
        isMainFrame: details.isMainFrame,
        mediaTypes
      }, options)
    )
  })

  defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    const mediaType = details.mediaType
    return isPermissionAllowed({
      webContents,
      permission,
      requestingUrl: details.requestingUrl ?? requestingOrigin,
      isMainFrame: details.isMainFrame,
      mediaTypes: mediaType ? [mediaType] : []
    }, options)
  })
}
