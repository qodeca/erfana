// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The question before the window closes or the app quits: main holds the close, the main page asks about unsaved
 * text and a busy terminal (`useQuitHandler.ts`), and its answer lets the app go or keeps it open.
 *
 * Main asks only a page that said it listens (`quit:listening`). The recovery screen, a page that still starts and a
 * page that was just loaded again are alive and stay silent for ever, so a quit goes on without a question there.
 * Silence alone proves nothing: the user may be reading the question.
 *
 * State for ONE window, as the app has one main window; {@link QuitQuestion.attach} starts it afresh.
 */
import type { BrowserWindow } from 'electron'
import { logger } from './services/LoggingService'
import { cancelRelaunch } from './utils/relaunchRequest'

/**
 * How long the close flow waits before it checks that the page can still answer (#60).
 *
 * The check forces the close only when the renderer is provably gone ({@link isRendererGone}). Silence from a live
 * one means the user is reading the question, and closing then would destroy their work.
 */
export const QUIT_CONFIRM_TIMEOUT_MS = 2_000

export interface QuitQuestion {
  /** Guard this window's close; call once, when the window is made. */
  attach(win: BrowserWindow): void
  /** The page says whether it hears `quit:requested`. */
  setListening(listening: boolean): void
  /** The page's answer: `true` lets the app quit, `false` keeps it open. */
  answer(proceed: boolean): void
  /**
   * Sends a quit from the menu, the keyboard, the Dock or a restart through the window's close handler, so it asks
   * like the close button does (DT-002). The confirmed answer destroys the window before it quits, so that second
   * `before-quit` finds no window and goes on.
   *
   * @returns true when the window was asked, or its question is still open; false when nobody can answer: no window,
   * a dead page, a page that does not listen, or a second quit while the window hangs
   */
  askBeforeQuit(): boolean
}

/** A quit from the Dock, a restart or a log-out can come while the window is minimised or hidden: nobody would see the question. */
function bringToView(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
}

/**
 * Whether the window's renderer can no longer run JavaScript, and therefore can never answer.
 *
 * Reading `win.webContents` off a destroyed window throws, so the window is tested first.
 */
function isRendererGone(win: BrowserWindow): boolean {
  if (win.isDestroyed()) return true
  const { webContents } = win
  return webContents.isDestroyed() || webContents.isCrashed()
}

/**
 * @param quit - quits the app (`app.quit()`), once the window is gone
 */
export function createQuitQuestion(quit: () => void): QuitQuestion {
  let mainWindow: BrowserWindow | null = null
  /** The page hears `quit:requested`. */
  let isListening = false
  /** The page was asked and has not answered; also while it saves before the quit. */
  let isOpen = false
  /** The window reports that it does not answer: it cannot show the question then. */
  let isHung = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const cancelTimer = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  /** The user stays: the next close asks again, and a later quit must not start the app again. */
  const stay = (): void => {
    cancelTimer()
    isOpen = false
    cancelRelaunch()
  }

  const stopListening = (): void => {
    isListening = false
    if (!isOpen) return
    logger.warn('The page stopped listening while the quit question was open; the quit is cancelled')
    stay()
  }

  /** The page is gone, and what it reported about itself with it. */
  const pageEnded = (): void => {
    isHung = false
    stopListening()
  }

  /** The page went while it was asked: nothing is left to save or to ask, so the quit goes on. */
  const closeWithoutPage = (win: BrowserWindow): void => {
    cancelTimer()
    logger.warn('No quit confirmation from renderer (renderer gone), closing anyway')
    try {
      if (!win.isDestroyed()) win.destroy()
      quit()
    } catch (error) {
      logger.error('Error closing a window without its renderer', error instanceof Error ? error : undefined)
    }
  }

  const closeIfRendererGone = (win: BrowserWindow): void => {
    timer = null
    // A throw here would be an uncaught exception inside a timer callback, i.e. a main-process crash
    try {
      if (!isRendererGone(win)) {
        logger.warn('Quit confirmation still pending after timeout; renderer is alive', {
          timeoutMs: QUIT_CONFIRM_TIMEOUT_MS
        })
        return
      }
      closeWithoutPage(win)
    } catch (error) {
      logger.error('Error closing window after quit-confirmation timeout', error instanceof Error ? error : undefined)
    }
  }

  const onClose = (win: BrowserWindow, event: { preventDefault(): void }): void => {
    if (isRendererGone(win)) return
    if (isOpen) {
      // A second click must not close the window under the question, or under the save it started
      if (!isHung) event.preventDefault()
      return
    }
    if (!isListening) return
    event.preventDefault()
    isOpen = true
    win.webContents.send('quit:requested', { reason: 'close' })
    cancelTimer()
    timer = setTimeout(() => closeIfRendererGone(win), QUIT_CONFIRM_TIMEOUT_MS)
  }

  return {
    attach(win) {
      cancelTimer()
      mainWindow = win
      isListening = false
      isOpen = false
      isHung = false
      win.on('close', (event) => onClose(win, event))
      win.on('unresponsive', () => {
        isHung = true
      })
      win.on('responsive', () => {
        isHung = false
      })
      // A new document only: an in-page navigation has its own event
      win.webContents.on('did-navigate', pageEnded)
      win.webContents.on('render-process-gone', () => {
        isListening = false
        if (isOpen) closeWithoutPage(win)
      })
    },
    setListening(listening) {
      if (listening) isListening = true
      else stopListening()
    },
    answer(proceed) {
      if (!isOpen) {
        // The page stopped listening after it was asked: that quit is over
        logger.debug('Ignored an answer to a quit question that is not open', { proceed })
        return
      }
      cancelTimer()
      if (!proceed || mainWindow === null || mainWindow.isDestroyed()) return stay()
      try {
        mainWindow.destroy()
        quit()
      } catch (error) {
        logger.error('Error during quit', error instanceof Error ? error : undefined)
        isOpen = false // allow a retry
      }
    },
    askBeforeQuit() {
      if (mainWindow === null || isRendererGone(mainWindow)) return false
      if (isOpen) {
        if (!isHung) bringToView(mainWindow)
        return !isHung
      }
      if (!isListening) return false
      bringToView(mainWindow)
      mainWindow.close()
      return true
    }
  }
}
