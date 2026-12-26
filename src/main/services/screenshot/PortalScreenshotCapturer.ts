// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Screenshots on a Linux Wayland desktop.
 *
 * Wayland lets no program read the screen by itself, so every mode asks the
 * desktop's portal (`portal/portalScreenshot.ts`): the whole screen in one go,
 * a window or an area through the desktop's own screenshot screen – the same
 * shape as macOS, whose tool also picks the window and the area itself. An X11
 * session uses `DesktopCapturerScreenshotCapturer`, as Windows does.
 *
 * The desktop saves its picture in the user's Pictures folder. Erfana copies
 * it to its own temp file and removes that one: the user asked for a picture
 * in the terminal, not for a file.
 */
import { lstat, readFile, rm, writeFile } from 'fs/promises'
import { nativeImage, screen, type NativeImage, type Rectangle } from 'electron'
import { SCREENSHOT } from '../../../shared/constants'
import { ERROR_MESSAGES, ErrorCode } from '../../../shared/errors'
import type {
  ScreenshotCapabilities,
  ScreenshotCaptureRequest,
  ScreenshotCaptureResponse,
  WindowSource
} from '../../../shared/ipc/screenshot-schema'
import { logger } from '../LoggingService'
import { requestPortalScreenshot, type PortalAnswer } from './portal/portalScreenshot'
import { generateScreenshotPath, resolveDisplay } from './sharedHelpers'
import type { IScreenshotCapturer } from './types'

const NO_PORTAL_MESSAGE =
  'Your desktop could not take the screenshot. Make sure that xdg-desktop-portal and the part for your desktop (for example xdg-desktop-portal-gnome or xdg-desktop-portal-kde) are installed, then sign in again.'

type PortalRequest = (request: { interactive: boolean; timeoutMs: number }) => Promise<PortalAnswer>

type CaptureError = NonNullable<ScreenshotCaptureResponse['errorCode']>

const failure = (errorCode: CaptureError, error: string = ERROR_MESSAGES[errorCode as ErrorCode]): ScreenshotCaptureResponse => ({
  success: false,
  error,
  errorCode
})

export class PortalScreenshotCapturer implements IScreenshotCapturer {
  constructor(private readonly request: PortalRequest = requestPortalScreenshot) {}

  getCapabilities(): ScreenshotCapabilities {
    return { supported: true, hasNativeWindowPicker: true, areaCaptureMode: 'native' }
  }

  /** The desktop shows its own window picker; there is nothing to list. */
  async enumerateWindowsRaw(): Promise<WindowSource[]> {
    return []
  }

  async capture(request: ScreenshotCaptureRequest): Promise<ScreenshotCaptureResponse> {
    if (request.mode === 'window') return failure(ErrorCode.SCREENSHOT_NOT_SUPPORTED)
    const displayId = request.mode === 'screen' ? request.displayId : undefined
    const display = displayId === undefined ? null : resolveDisplay(displayId)
    if (displayId !== undefined && display === null) return failure(ErrorCode.SCREENSHOT_DISPLAY_NOT_FOUND)

    const interactive = request.mode !== 'screen'
    let answer: PortalAnswer
    try {
      answer = await this.request({ interactive, timeoutMs: SCREENSHOT.OVERLAY_TIMEOUT_MS })
    } catch (error) {
      logger.warn('Screenshot portal request failed', { error: error instanceof Error ? error.message : 'unknown' })
      return failure(ErrorCode.SCREENSHOT_FAILED, NO_PORTAL_MESSAGE)
    }
    if (answer.status === 'timeout') return failure(ErrorCode.SCREENSHOT_TIMEOUT)
    if (answer.status !== 'taken') {
      // The plain mode shows no dialog to cancel, only the permission question; its "no" arrives as `failed`.
      if (!interactive) return failure(ErrorCode.SCREENSHOT_PERMISSION_DENIED)
      return answer.status === 'declined' ? failure(ErrorCode.SCREENSHOT_CANCELLED) : failure(ErrorCode.SCREENSHOT_FAILED, NO_PORTAL_MESSAGE)
    }
    try {
      if (!(await lstat(answer.filePath)).isFile()) throw new Error('not a plain file')
      const bytes = await readFile(answer.filePath)
      const picture = nativeImage.createFromBuffer(bytes)
      if (picture.isEmpty()) throw new Error('unreadable picture')
      const filePath = generateScreenshotPath()
      await writeFile(filePath, display === null ? bytes : cropToDisplay(picture, display.bounds), { mode: 0o600, flag: 'wx' })
      // Last, so that a failure above never costs the user their picture.
      await rm(answer.filePath, { force: true }).catch((error: NodeJS.ErrnoException) =>
        logger.warn("The desktop's copy of the screenshot stays", { code: error.code ?? 'unknown' })
      )
      return { success: true, filePath }
    } catch (error) {
      logger.warn('Screenshot portal picture could not be read', {
        code: (error as NodeJS.ErrnoException | null)?.code ?? 'unknown'
      })
      return failure(ErrorCode.SCREENSHOT_FAILED)
    }
  }
}

/** Cut one display out of a picture of them all, whose scale is the picture's width over the desktop's. */
function cropToDisplay(picture: NativeImage, bounds: Rectangle): Buffer {
  const all = screen.getAllDisplays().map((display) => display.bounds)
  const left = Math.min(...all.map((area) => area.x))
  const top = Math.min(...all.map((area) => area.y))
  const width = Math.max(...all.map((area) => area.x + area.width)) - left
  const scale = picture.getSize().width / width
  return picture.crop({
    x: Math.round((bounds.x - left) * scale),
    y: Math.round((bounds.y - top) * scale),
    width: Math.round(bounds.width * scale),
    height: Math.round(bounds.height * scale)
  }).toPNG()
}
