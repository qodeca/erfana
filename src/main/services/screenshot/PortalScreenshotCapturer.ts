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
import { copyFile, readFile, rm, writeFile } from 'fs/promises'
import { nativeImage, screen, type Rectangle } from 'electron'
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
  'Your desktop did not answer the screenshot request. Install xdg-desktop-portal and the part for your desktop (for example xdg-desktop-portal-gnome or xdg-desktop-portal-kde), then sign in again.'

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
    if (answer.status === 'declined') {
      // The plain mode shows no dialog to cancel, only the permission question.
      return failure(interactive ? ErrorCode.SCREENSHOT_CANCELLED : ErrorCode.SCREENSHOT_PERMISSION_DENIED)
    }
    try {
      const filePath = generateScreenshotPath()
      await copyFile(answer.filePath, filePath)
      await rm(answer.filePath, { force: true })
      if (display !== null) await cropToDisplay(filePath, display.bounds)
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
async function cropToDisplay(filePath: string, bounds: Rectangle): Promise<void> {
  const all = screen.getAllDisplays().map((display) => display.bounds)
  const left = Math.min(...all.map((area) => area.x))
  const top = Math.min(...all.map((area) => area.y))
  const width = Math.max(...all.map((area) => area.x + area.width)) - left
  const picture = nativeImage.createFromBuffer(await readFile(filePath))
  if (picture.isEmpty()) throw new Error('unreadable picture')
  const scale = picture.getSize().width / width
  const cut = picture.crop({
    x: Math.round((bounds.x - left) * scale),
    y: Math.round((bounds.y - top) * scale),
    width: Math.round(bounds.width * scale),
    height: Math.round(bounds.height * scale)
  })
  await writeFile(filePath, cut.toPNG())
}
