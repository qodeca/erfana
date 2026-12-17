// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The one owner of the child views on an app window's own `contentView`
 * (#530 plan slice 12 step 1, QG A5; design D14).
 *
 * The order of a window's child views decides what is on top: the last one
 * added is drawn above the others, and re-adding a child moves it to the top.
 * Erfana's menu layer (`menuLayer/`) must stay above every page view, but
 * page views are added and re-added all the time – a browser tab shown, a
 * preview shown or re-raised. If each of those call sites added its view on
 * its own, the next one would bury the layer. So every page-kind add and
 * remove on a window goes through here, and after any page add the layers
 * registered for that window are re-added last, in the order they were
 * registered: a layer is never under a page.
 *
 * - `page` views: browser tab pages (`TabViewFrame`) and HTML previews
 *   (`previewLiveVisibility`, `previewLiveWiring`, `previewLiveTeardown`).
 * - `layer` views: the menu layer's views, attached hidden for the window's
 *   life (plan addendum: a layer is shown with `setVisible`, never by adding
 *   it, because a first add can take a second to draw on Linux).
 *
 * Not here, on purpose: a view added into a tab's own clip view
 * (`TabViewFrame`'s `clip.addChildView`), a popup's own window and the pick
 * band's own child window – none of them is the app window's `contentView`.
 * An ESLint rule keeps every other `contentView.addChildView` /
 * `removeChildView` in `src/main/` out, except tests and the files listed
 * in `WINDOW_VIEW_STACK_EXEMPT` (eslint.config.mjs).
 *
 * One stack per window object, kept in a `WeakMap`, so a closed window takes
 * its stack with it.
 */

/** The part of a window this module touches; structural so unit tests can pass a fake. */
export interface ViewStackHost {
  readonly contentView: {
    addChildView(view: never): void
    removeChildView(view: never): void
  }
  isDestroyed?(): boolean
  /** The window's own page (`BrowserWindow.webContents`). */
  readonly webContents?: object
}

/** How deep {@link WindowViewStack.ownsContents} looks into a stacked view's children (a tab's clip view holds its page). */
const OWNED_VIEW_DEPTH = 3

/** A view's contents and children, as Electron's `View` / `WebContentsView` carry them. */
interface ViewLike {
  readonly webContents?: unknown
  readonly children?: readonly unknown[]
}

/** What a registered view is: a page (browser tab, HTML preview) or a layer that must stay above them. */
export type StackedViewKind = 'page' | 'layer'

export class WindowViewStack {
  /** The layers, in the order they were registered (the last one drawn on top). */
  private readonly layers: object[] = []
  /** Every view on the window through this stack, page or layer. */
  private readonly views = new Set<object>()

  constructor(private readonly host: ViewStackHost) {}

  /**
   * Put `view` on the window, on top of what is there (re-adding an attached
   * view moves it to the top). A page add re-adds every layer after it, so the
   * layers stay above it; a layer add registers the layer once.
   *
   * @param view - An Electron `View` (or a test fake)
   * @param kind - `page` or `layer`
   */
  add(view: object, kind: StackedViewKind): void {
    if (this.host.isDestroyed?.() === true) return
    this.host.contentView.addChildView(view as never)
    this.views.add(view)
    if (kind === 'layer') {
      if (!this.layers.includes(view)) this.layers.push(view)
      return
    }
    this.raiseLayers()
  }

  /**
   * Take `view` off the window. A layer is also unregistered.
   *
   * @param view - A view added through {@link add}
   */
  remove(view: object): void {
    const at = this.layers.indexOf(view)
    if (at >= 0) this.layers.splice(at, 1)
    this.views.delete(view)
    if (this.host.isDestroyed?.() === true) return
    this.host.contentView.removeChildView(view as never)
  }

  /** Re-add every layer, in registration order, so they are the topmost children. */
  raiseLayers(): void {
    if (this.host.isDestroyed?.() === true) return
    for (const layer of this.layers) this.host.contentView.addChildView(layer as never)
  }

  /**
   * Whether `contents` is this window's: its own page, or the contents of a view on it through this stack – a page,
   * a layer, or a page inside a stacked view (a tab's clip view). Keyboard focus is handed only to contents of the
   * window it is taken from (`previewLoadFocusGuard`).
   *
   * @param contents - A `WebContents`
   */
  ownsContents(contents: object): boolean {
    if (this.host.webContents === contents) return true
    for (const view of this.views) if (holds(view, contents, OWNED_VIEW_DEPTH)) return true
    return false
  }

  /** The registered layers, bottom first (for tests and the test hook). */
  layerViews(): readonly object[] {
    return [...this.layers]
  }
}

/** Whether `view`, or a child of it within `depth` levels, shows `contents`. */
function holds(view: unknown, contents: object, depth: number): boolean {
  if (typeof view !== 'object' || view === null) return false
  const { webContents, children } = view as ViewLike
  if (webContents === contents) return true
  if (depth <= 0 || !Array.isArray(children)) return false
  return children.some((child) => holds(child, contents, depth - 1))
}

const stacks = new WeakMap<object, WindowViewStack>()

/**
 * The stack of `host`, created on first use.
 *
 * @param host - An app window (or a test fake)
 * @returns Its one {@link WindowViewStack}
 */
export function windowViewStack(host: ViewStackHost): WindowViewStack {
  let stack = stacks.get(host)
  if (stack === undefined) {
    stack = new WindowViewStack(host)
    stacks.set(host, stack)
  }
  return stack
}
