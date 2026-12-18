// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Browser keys on Erfana's own window while a browser tab's toolbar has
 * keyboard focus (spec 025, 025-FR-050, 025-FR-051; ADR 0011 decision 13;
 * solution design § 7).
 *
 * With focus in the tab's own controls (address bar, find bar, toolbar
 * buttons, and the tab's Erfana surfaces) the keys go to Erfana's renderer,
 * where the application menu's accelerators also act: Ctrl/Cmd+R would
 * reload Erfana's window and the zoom keys would zoom it. The renderer tells
 * main which tab holds toolbar focus (`browser-tab:toolbarFocus`); while one
 * does, this `before-input-event` listener on Erfana's window consumes every
 * browser key – so neither the menu nor the renderer's own shortcuts see it –
 * and hands the ones the tab's routing state lets act to that tab
 * ({@link ToolbarKeyTarget}). The menu's force-reload (Ctrl/Cmd+Shift+R) is
 * consumed too. Every other key – typing, Esc, Tab, the reserved keys, the
 * Edit roles – passes to the renderer and the menu unchanged.
 *
 * **The menu layer** (#530 D14, ADR 0011 amended): a menu drawn in the
 * window's layer view holds the keyboard in that view's own `webContents`,
 * where a DOM menu holds it in the window's. The same listener hears that view
 * ({@link AppWindowBrowserKeys.listenToLayer}), so a browser key in a layer
 * menu acts as it does in the DOM menu – Ctrl/Cmd+L closes the Select menu and
 * focuses the address bar. A key there goes to the toolbar that has focus, or
 * else to the tab whose Select menu is open: that menu opens from a press on
 * the page, so no toolbar reported focus first.
 */
import { isKeyPress, matchBrowserKey, type BrowserKeyInput } from '../../../../shared/browser/browserKeys'
import { ConsumedKeys, type PreventableEvent } from './browserKeyRouter'

/** The tab whose toolbar has focus: acts on a browser key, or says it does nothing here. */
export interface ToolbarKeyTarget {
  /**
   * Act on browser key `input` in the tab's current routing state.
   * @returns whether the key acted (false: it does nothing in this state)
   */
  toolbarBrowserKey(input: BrowserKeyInput): boolean
}

/** A tab of the window that may hold an open Select menu in the menu layer. */
export interface LayerKeyTarget extends ToolbarKeyTarget {
  /** The tab's Select menu is open. */
  pickMenuOpen(): boolean
}

/** The part of Erfana window's `webContents` the listener needs. */
export interface AppWindowContents {
  on(event: 'before-input-event', listener: (event: PreventableEvent, input: BrowserKeyInput) => void): unknown
  removeListener(
    event: 'before-input-event',
    listener: (event: PreventableEvent, input: BrowserKeyInput) => void
  ): unknown
}

/** The View menu's force reload: Ctrl/Cmd+Shift+R. Not a browser key, but it would reload Erfana. */
export function isAppMenuForceReload(input: BrowserKeyInput, platform: string): boolean {
  if (!isKeyPress(input) || input.alt || !input.shift) return false
  const mac = platform === 'darwin'
  const primary = mac ? input.meta : input.control
  const other = mac ? input.control : input.meta
  return primary && !other && (input.key.toLowerCase() === 'r' || input.code === 'KeyR')
}

export class AppWindowBrowserKeys {
  private target: ToolbarKeyTarget | null = null
  private readonly consumed = new ConsumedKeys()
  private readonly listener = (event: PreventableEvent, input: BrowserKeyInput): void => this.handle(event, input, null)
  /** The window's menu-layer view, once heard. */
  private layer: AppWindowContents | null = null
  private readonly layerListener = (event: PreventableEvent, input: BrowserKeyInput): void => this.handle(event, input, this.pickMenuTab())
  /** The window's tabs, for a key in the layer while no toolbar has focus. */
  private readonly tabs = new Set<LayerKeyTarget>()

  constructor(
    private readonly contents: AppWindowContents,
    private readonly platform: string
  ) {
    contents.on('before-input-event', this.listener)
  }

  /** The tab whose toolbar now has focus, or `null` when none does. */
  setTarget(target: ToolbarKeyTarget | null): void {
    // Held keys stay remembered: their key-ups still arrive on this window.
    this.target = target
  }

  /** Clear the target if it is `target` (its toolbar lost focus, or the tab closed). */
  clearTarget(target: ToolbarKeyTarget): void {
    if (this.target === target) this.setTarget(null)
  }

  /** Also hear the window's menu-layer view (once; later calls are ignored). */
  listenToLayer(contents: AppWindowContents): void {
    if (this.layer !== null) return
    this.layer = contents
    contents.on('before-input-event', this.layerListener)
  }

  /** `tab` is in this window (`true`) or gone (`false`). */
  trackTab(tab: LayerKeyTarget, inWindow: boolean): void {
    if (inWindow) this.tabs.add(tab)
    else this.tabs.delete(tab)
  }

  /** Whether some tab's toolbar has focus in this window. */
  hasTarget(): boolean {
    return this.target !== null
  }

  dispose(): void {
    this.target = null
    this.tabs.clear()
    this.contents.removeListener('before-input-event', this.listener)
    this.layer?.removeListener('before-input-event', this.layerListener)
    this.layer = null
  }

  private pickMenuTab(): ToolbarKeyTarget | null {
    for (const tab of this.tabs) if (tab.pickMenuOpen()) return tab
    return null
  }

  /** @param fallback - Who a key goes to when no toolbar has focus (the layer's Select-menu tab), or `null` */
  private handle(event: PreventableEvent, input: BrowserKeyInput, fallback: ToolbarKeyTarget | null): void {
    if (this.consumed.isFollowUp(input)) {
      event.preventDefault()
      return
    }
    const target = this.target ?? fallback
    if (target === null || !isKeyPress(input)) return
    const isBrowserKey = matchBrowserKey(input, this.platform) !== null
    if (!isBrowserKey && !isAppMenuForceReload(input, this.platform)) return
    event.preventDefault()
    this.consumed.remember(input)
    if (isBrowserKey) target.toolbarBrowserKey(input)
  }
}
