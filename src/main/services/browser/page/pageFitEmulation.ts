// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The width-only fit (spec 025, 025-FR-012; issue #497; #499 plan § 1.1,
 * § 1.4): the fallback when device mode cannot run (`desktop-fit`). A page
 * whose preset is wider than its page area is emulated at the preset's width
 * and drawn scaled down, through `webContents.enableDeviceEmulation` – an
 * Electron API, not the DevTools protocol (ADR 0007 amendment).
 *
 * - **Not device emulation in the spec's sense.** `screenPosition: 'desktop'`
 *   and `deviceScaleFactor: 0` (the screen's own) keep the desktop user
 *   agent, no touch points and a fine pointer; only the viewport's size and
 *   the drawn scale change. Input is mapped by Chromium: a mouse event at view
 *   DIP x reaches the page at x / scale (CSS px at 100% page zoom).
 * - **Page zoom multiplies.** The page's zoom factor applies on top of the
 *   scale: `innerWidth` is the preset width over the zoom, as it is unscaled.
 * - **Stateless.** A commit drops Chromium's emulation; `PageDeviceMode`
 *   applies it again at each `did-navigate` while in `desktop-fit`.
 */
import type { WebContents } from 'electron'
import type { PageFit } from './widthPresetLayout'

/** The part of a page's `webContents` the width-only fit drives. */
export type FitContents = Pick<WebContents, 'isDestroyed' | 'enableDeviceEmulation' | 'disableDeviceEmulation'>

/** Emulate the page at `fit`'s size on a desktop screen, drawn at its scale. Nothing on a destroyed page. */
export function enableWidthFit(contents: FitContents, fit: PageFit): void {
  if (contents.isDestroyed()) return
  const size = { width: fit.width, height: fit.height }
  contents.enableDeviceEmulation({
    screenPosition: 'desktop',
    screenSize: size,
    viewSize: size,
    viewPosition: { x: 0, y: 0 },
    deviceScaleFactor: 0,
    scale: fit.scale
  })
}

/** Clear the width-only fit. Nothing on a destroyed page. */
export function disableWidthFit(contents: FitContents): void {
  if (!contents.isDestroyed()) contents.disableDeviceEmulation()
}
