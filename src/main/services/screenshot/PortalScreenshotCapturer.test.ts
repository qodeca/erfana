// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Screenshots on a Linux Wayland desktop: every mode goes to the desktop's own
 * screenshot portal, the picture is moved to Erfana's temp file, and each way
 * it can end has its own error code.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCode } from '../../../shared/errors'
import type { PortalAnswer } from './portal/portalScreenshot'

const fsMock = vi.hoisted(() => ({ lstat: vi.fn(), rm: vi.fn(), readFile: vi.fn(), writeFile: vi.fn() }))
vi.mock('fs/promises', () => fsMock)

const image = vi.hoisted(() => ({
  isEmpty: vi.fn(() => false),
  getSize: vi.fn(() => ({ width: 4480, height: 1440 })),
  crop: vi.fn(),
  toPNG: vi.fn(() => Buffer.from('cropped'))
}))
const DISPLAYS = [
  { id: 1, bounds: { x: 0, y: 0, width: 2560, height: 1440 } },
  { id: 2, bounds: { x: 2560, y: 0, width: 1920, height: 1080 } }
]
vi.mock('electron', () => ({
  nativeImage: { createFromBuffer: vi.fn(() => image) },
  screen: { getAllDisplays: () => DISPLAYS, getPrimaryDisplay: () => DISPLAYS[0] }
}))
vi.mock('./sharedHelpers', async (original) => ({
  ...(await original<typeof import('./sharedHelpers')>()),
  generateScreenshotPath: () => '/tmp/erfana-screenshot-1.png'
}))
vi.mock('../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { PortalScreenshotCapturer } from './PortalScreenshotCapturer'

const PICTURE = '/home/me/Pictures/Screenshot.png'
/** A new file that only this user can read. */
const OWNER_ONLY = { mode: 0o600, flag: 'wx' }
const taken: PortalAnswer = { status: 'taken', filePath: PICTURE }

function capturer(answer: PortalAnswer | Error = taken) {
  const request = vi.fn(async () => {
    if (answer instanceof Error) throw answer
    return answer
  })
  return { request, capturer: new PortalScreenshotCapturer(request) }
}

beforeEach(() => {
  vi.clearAllMocks()
  fsMock.lstat.mockResolvedValue({ isFile: () => true })
  fsMock.rm.mockResolvedValue(undefined)
  fsMock.readFile.mockResolvedValue(Buffer.from('png'))
  fsMock.writeFile.mockResolvedValue(undefined)
  image.isEmpty.mockReturnValue(false)
  image.crop.mockReturnValue(image)
})

describe('PortalScreenshotCapturer', () => {
  it('says the desktop picks the window and the area itself', () => {
    expect(capturer().capturer.getCapabilities()).toEqual({
      supported: true,
      hasNativeWindowPicker: true,
      areaCaptureMode: 'native'
    })
  })

  it.each([
    ['screen', false],
    ['window-native', true],
    ['area', true]
  ] as const)('%s asks the portal with interactive %s and hands over the picture', async (mode, interactive) => {
    const { request, capturer: subject } = capturer()

    expect(await subject.capture({ mode })).toEqual({ success: true, filePath: '/tmp/erfana-screenshot-1.png' })
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ interactive }))
    expect(fsMock.readFile).toHaveBeenCalledWith(PICTURE)
    expect(fsMock.writeFile).toHaveBeenCalledWith('/tmp/erfana-screenshot-1.png', Buffer.from('png'), OWNER_ONLY)
    // GNOME leaves its own copy in the user's Pictures folder: Erfana takes it away again.
    expect(fsMock.rm).toHaveBeenCalledWith(PICTURE, { force: true })
  })

  // Regression: without the cut, "Capture screen 2" returns both screens in one picture.
  it('cuts the chosen display out of the picture of all displays', async () => {
    const result = await capturer().capturer.capture({ mode: 'screen', displayId: 2 })

    expect(result.success).toBe(true)
    expect(image.crop).toHaveBeenCalledWith({ x: 2560, y: 0, width: 1920, height: 1080 })
    expect(fsMock.writeFile).toHaveBeenCalledWith('/tmp/erfana-screenshot-1.png', Buffer.from('cropped'), OWNER_ONLY)
  })

  it('scales the cut on a display with a scale factor', async () => {
    image.getSize.mockReturnValueOnce({ width: 8960, height: 2880 })
    await capturer().capturer.capture({ mode: 'screen', displayId: 2 })
    expect(image.crop).toHaveBeenCalledWith({ x: 5120, y: 0, width: 3840, height: 2160 })
  })

  it('names a display that is gone, before it asks the desktop', async () => {
    const { request, capturer: subject } = capturer()
    expect(await subject.capture({ mode: 'screen', displayId: 9 })).toMatchObject({
      success: false,
      errorCode: ErrorCode.SCREENSHOT_DISPLAY_NOT_FOUND
    })
    expect(request).not.toHaveBeenCalled()
  })

  // In the plain mode there is no dialog to cancel: GNOME answers "no" only when the user refused the permission.
  it.each([
    ['screen', ErrorCode.SCREENSHOT_PERMISSION_DENIED],
    ['area', ErrorCode.SCREENSHOT_CANCELLED],
    ['window-native', ErrorCode.SCREENSHOT_CANCELLED]
  ] as const)('a declined %s capture is %s', async (mode, errorCode) => {
    expect(await capturer({ status: 'declined' }).capturer.capture({ mode })).toMatchObject({ success: false, errorCode })
  })

  it('reports the time limit', async () => {
    expect(await capturer({ status: 'timeout' }).capturer.capture({ mode: 'area' })).toMatchObject({
      success: false,
      errorCode: ErrorCode.SCREENSHOT_TIMEOUT
    })
  })

  it('says in plain words what is missing on a desktop with no portal', async () => {
    const result = await capturer(new Error('D-Bus error: x')).capturer.capture({ mode: 'screen' })
    expect(result).toMatchObject({ success: false, errorCode: ErrorCode.SCREENSHOT_FAILED })
    expect(result.error).toMatch(/xdg-desktop-portal/)
  })

  it('fails when the picture cannot be read', async () => {
    fsMock.readFile.mockRejectedValue(new Error('ENOENT'))
    expect(await capturer().capturer.capture({ mode: 'area' })).toMatchObject({
      success: false,
      errorCode: ErrorCode.SCREENSHOT_FAILED
    })
  })

  // Regression: the user's picture was removed before Erfana had its own.
  it.each([
    ['is no picture', () => image.isEmpty.mockReturnValue(true)],
    ['is no plain file', () => fsMock.lstat.mockResolvedValue({ isFile: () => false })],
    ['cannot be saved', () => fsMock.writeFile.mockRejectedValue(new Error('ENOSPC'))]
  ])('leaves the file of the desktop alone when it %s', async (_name, broken) => {
    broken()
    expect(await capturer().capturer.capture({ mode: 'screen' })).toMatchObject({ errorCode: ErrorCode.SCREENSHOT_FAILED })
    expect(fsMock.rm).not.toHaveBeenCalled()
  })

  it('still hands over the picture when the copy of the desktop cannot be removed', async () => {
    fsMock.rm.mockRejectedValue(new Error('EROFS'))
    expect(await capturer().capturer.capture({ mode: 'area' })).toMatchObject({ success: true })
  })

  // xdg-desktop-portal answers 2 for a refused permission in the plain mode, and for a failure in the others.
  it.each([
    ['screen', ErrorCode.SCREENSHOT_PERMISSION_DENIED],
    ['area', ErrorCode.SCREENSHOT_FAILED],
    ['window-native', ErrorCode.SCREENSHOT_FAILED]
  ] as const)('a failed %s capture is %s', async (mode, errorCode) => {
    expect(await capturer({ status: 'failed' }).capturer.capture({ mode })).toMatchObject({ success: false, errorCode })
  })

  it('refuses the window-id mode, which only the in-app picker uses', async () => {
    const { request, capturer: subject } = capturer()
    expect(await subject.capture({ mode: 'window', windowId: 'window:1:0' })).toMatchObject({
      errorCode: ErrorCode.SCREENSHOT_NOT_SUPPORTED
    })
    expect(request).not.toHaveBeenCalled()
  })
})
