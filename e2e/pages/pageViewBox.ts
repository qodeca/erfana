// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where a browser tab's page sits in its window, on either page engine (engine plan T3):
 * - the native page view: a `WebContentsView` somewhere in a window's view tree – its box is the
 *   sum of the offsets of the views it sits in;
 * - the `<webview>` page host: a guest `webContents` – its box is its `<webview>` element's box in
 *   the window whose page holds that element.
 * All in DIP; `windowX`/`windowY` are the window's content origin on the screen.
 */
import type { ElectronApplication } from '@playwright/test'
import { EXEC_READ_CAP_MS, installBoundedExec, type BoundedExecGlobal } from '../utils/bounded-exec'

export interface PageViewBox {
  x: number
  y: number
  width: number
  height: number
  windowX: number
  windowY: number
  /** The `BaseWindow` id of the window that holds the page. */
  windowId: number
}

export async function pageViewBox(app: ElectronApplication, contentsId: number): Promise<PageViewBox> {
  await installBoundedExec(app)
  return app.evaluate(async ({ BaseWindow, BrowserWindow, WebContentsView, webContents }, [id, capMs]) => {
    type Rect = { x: number; y: number; width: number; height: number }
    const find = (view: Electron.View, ox: number, oy: number): Rect | null => {
      const b = view.getBounds()
      const x = ox + b.x
      const y = oy + b.y
      if (view instanceof WebContentsView && view.webContents.id === id) return { x, y, width: b.width, height: b.height }
      for (const child of view.children) {
        const found = find(child, x, y)
        if (found !== null) return found
      }
      return null
    }
    for (const host of BaseWindow.getAllWindows()) {
      if (host.isDestroyed()) continue
      const content = host.getContentBounds()
      const at = find(host.contentView, 0, 0)
      if (at !== null) return { ...at, windowX: content.x, windowY: content.y, windowId: host.id }
    }
    // A `<webview>` guest: its embedder is not exposed here (`hostWebContents` is undefined on this Electron), so ask
    // each window's page for the element that holds guest `id`.
    if (webContents.fromId(id)?.getType() === 'webview') {
      const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
      for (const host of BrowserWindow.getAllWindows()) {
        if (host.isDestroyed()) continue
        const rect = await exec<Rect | null>(
          host.webContents,
          `(() => { const el = [...document.querySelectorAll('webview')].find((w) => { try { return w.getWebContentsId() === ${id} } catch { return false } }); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`,
          capMs,
          'webview element box'
        )
        if (rect !== null) {
          const content = host.getContentBounds()
          return { ...rect, windowX: content.x, windowY: content.y, windowId: host.id }
        }
      }
    }
    throw new Error(`No window holds the page view of web contents ${id}`)
  }, [contentsId, EXEC_READ_CAP_MS] as const)
}
