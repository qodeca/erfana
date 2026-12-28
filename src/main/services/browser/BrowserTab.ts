// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One browser tab: the owner of its page view and `webContents` (spec 025,
 * 025-FR-002, 025-FR-003, 025-FR-005, 025-FR-007, 025-FR-013; solution design
 * § 3.1, § 3.4; panel findings S2, A4, S21).
 *
 * Built by `BrowserTabService` right after `browserSessionRegistry.createView`
 * registered the view, in the same tick, so everything below is in place
 * before the first page loads:
 *
 * - **Window open: deny all** (A4). The registered id skips the app-wide
 *   baseline, so the tab sets its own handler; the service replaces it in the
 *   same tick with the popup policy (`popups/TabWindowOpen.ts`).
 * - **Leave-page prompt** (025-FR-058): every load the user starts arms
 *   {@link BrowserTabDeps.armLeave} with a way to repeat it first.
 * - **Navigation policy** (S2). What the user starts goes through
 *   {@link BrowserTab.navigate} and {@link BrowserTab.history}; what the page
 *   starts – a link, a script, a form, a redirect, a frame – is checked by
 *   `tabNavigationGuard.ts` under the `page` source and cancelled when not allowed.
 * - **Pending and committed address** (025-FR-002). A pending address exists
 *   only for a navigation the user started; it goes when the document
 *   commits, when the page starts its own navigation, and on abort, an error,
 *   a load that ends without a commit (HTTP 204, a download) and Stop (S21).
 * - **Hidden tabs keep their page** (025-FR-007, ADR 0011 decision 3): a
 *   hidden tab's view is detached from the window, never destroyed.
 * - **DevTools** (025-FR-013) open detached and close with the tab; the
 *   session registry is told to expect the front end Chromium creates in this
 *   tab's session, which it would otherwise close as unregistered.
 * - **Local files** (025-FR-005 rule 1, ADR 0012 option 4) load from their
 *   served folder ({@link BrowserTab.navigateLocal}); every load the user
 *   starts – the open, Reload, Back, Forward – arms its exact address, so only
 *   those get the folder's origin; the bar shows `file://<path>`. A tab the
 *   page opened never loads a local file (S-7). The pending load into a
 *   folder is tracked until it commits (`local/tabLocalLoad.ts`, ADR 0012
 *   amendment 2026-11-04).
 *
 * The tab-kind CDP session (`cdp/BrowserCdpSession.ts`) attaches before the
 * first load through {@link BrowserTabCdpHook}; the tab never touches the debugger.
 */
import type { BrowserWindow, Session, WebContents } from 'electron'
import type { NavigationSource, TabStateEvent } from '../../../shared/ipc/browser-tab-schema'
import { BROWSER_URL_MAX_CHARS } from '../../../shared/ipc/browser-tab-schema'
import { originParts, withoutUserInfo, type RegistrableDomainResolver } from '../../../shared/browser/originFormat'
import { logger } from '../LoggingService'
import type { RectLike } from '../preview/previewBoundsClamp'
import type { BrowserSurface, SurfaceFactory } from './surface/BrowserSurface'
import { focusPlaceOf, TabPageFocus } from './page/TabPageFocus'
import { PageDeviceMode, type PresetReloadOutcome } from './page/PageDeviceMode'
import { TabZoomSignal } from './page/TabZoomSignal'
import type { BrowserTabCdpHook, BrowserTabCdpLink, TabLocalFiles } from './browserTabLinks'
import type { LeaveOutcome } from './dialogs/leavePage'
import { mainClock } from '../../utils/mainClock'
import { TabFirstDocument } from './page/tabFirstDocument'
import { trackDocumentAddress, type TabDocumentAddress } from './page/tabDocumentAddress'
import { listenForLoadState } from './browserTabLoadState'
import { FocusDropLog } from './page/focusDropLog'
import { focusSourceReporter } from './page/focusSourceLog'
import { checkNavigation, isUserStarted, securityStateOf, type AppAddresses, type NavigationRefusal } from './browserNavigationPolicy'
import { guardPageNavigation } from './tabNavigationGuard'
import { TabLocalLoad } from './local/tabLocalLoad'
import { hardenBrowserContents } from './browserSessionPolicy'
import type { TabCertificateState } from './site/browserCertificates'

/** Chromium's net error for a navigation that was cancelled (Stop, or replaced). */
const ERR_ABORTED = -3

/** The window a tab lives in: its content view holds the page view. */
export type TabHost = Pick<BrowserWindow, 'id' | 'isDestroyed' | 'isFocused' | 'getContentBounds' | 'contentView' | 'webContents' | 'on' | 'removeListener'>

export type { BrowserTabCdpHook, BrowserTabCdpLink, TabLocalFiles } from './browserTabLinks'

export interface BrowserTabDeps {
  readonly id: string
  /** The renderer panel that asked for the tab; `null` for a tab the page opened. */
  readonly panelId: string | null
  readonly host: TabHost
  /** Builds the page's surface – the one way the tab reaches its page view (`surface/BrowserSurface.ts`, engine plan A2). */
  readonly surface: SurfaceFactory
  /** The project's canonical root and case rule, for project teardown. */
  readonly projectRoot: string
  readonly caseSensitive: boolean
  readonly appAddresses: () => AppAddresses
  readonly resolveDomain: RegistrableDomainResolver
  /** `browserSessionRegistry.expectDevTools`. */
  readonly expectDevTools: (session: Session) => () => void
  /** Told after every change of what {@link BrowserTab.state} returns. */
  readonly onStateChange: (tab: BrowserTab) => void
  /** Told once when the page's `webContents` is gone, whoever closed it. */
  readonly onDestroyed: (tab: BrowserTab) => void
  readonly attachCdp?: BrowserTabCdpHook
  /** Told when a shown page's top edge moved – a row above it appeared or went – for the click guard (025-FR-047, `input/BrowserTabInput.ts`). */
  readonly onPageMoved?: () => void
  /** Erfana is about to move keyboard focus into the page (`page/TabPageFocus.ts`): the window's key guard lets go. */
  readonly onFocusPage?: () => void
  /** Served local folders; without them no local file loads. */
  readonly local?: TabLocalFiles
  /**
   * Told before each load the user starts, with a way to repeat it and what hears of its prompt
   * (`dialogs/leavePage.ts`); returns what disarms that arm while it is still the armed one.
   */
  readonly armLeave?: (repeat: () => void, outcome?: LeaveOutcome) => (() => void) | void
}

/** A `navigate` answer: started, or refused by 025-FR-005. */
export type NavigateResult = { readonly ok: true } | { readonly refused: NavigationRefusal }

export type HistoryStep = 'back' | 'forward' | 'reload' | 'stop'

/** An address for the renderer: no user info (no `accounts.example.com@` before the host, even while edited), capped. */
function capUrl(url: string | null): string | null {
  if (url === null || url === '') return null
  const shown = withoutUserInfo(url)
  return shown.length > BROWSER_URL_MAX_CHARS ? shown.slice(0, BROWSER_URL_MAX_CHARS) : shown
}

export class BrowserTab {
  readonly id: string
  readonly panelId: string | null
  readonly windowId: number
  readonly projectRoot: string
  readonly caseSensitive: boolean
  readonly contents: WebContents
  /** Arms and the pending load into a served folder (`local/tabLocalLoad.ts`). */
  private readonly localLoad: TabLocalLoad
  private readonly deps: BrowserTabDeps
  private committedUrl: string | null = null
  private pendingUrl: string | null = null
  private title = ''
  /** The main frame's document address, in-page navigations aside: Add comment's key (#530 QG-7 S4). */
  readonly documentAddress: TabDocumentAddress
  /** The page in its window: shown, hidden, placed for the page mode (`surface/BrowserSurface.ts`). */
  readonly surface: BrowserSurface
  /** The width preset and device mode, the one owner of the page's size, scale and identity (#499, `page/PageDeviceMode.ts`). */
  readonly deviceMode: PageDeviceMode
  /** Told of each new zoom of the page (`page/BrowserTabPage.ts`); Select mode listens. */
  readonly zoomSignal = new TabZoomSignal()
  /** An empty tab's first document at Phone or Tablet: `about:blank` first (#499 probe P1). */
  readonly firstDocument: TabFirstDocument
  private withdrawDevTools: (() => void) | null = null
  private cdp: BrowserTabCdpLink | null = null
  private closed = false
  /** The certificate warning page and the address bar's warning sign (025-FR-021, `site/browserCertificates.ts`). */
  private certificate: TabCertificateState = { warning: null, sign: null }
  private readonly pageFocus: TabPageFocus
  /** Where a focus request came to nothing, rate-capped (`page/focusDropLog.ts`). */
  private readonly focusDrops: FocusDropLog

  constructor(deps: BrowserTabDeps) {
    this.deps = deps
    this.id = deps.id
    this.panelId = deps.panelId
    this.windowId = deps.host.id
    this.projectRoot = deps.projectRoot
    this.caseSensitive = deps.caseSensitive
    // Built before the trackers and listeners below: a SurfaceFactory must not call these events while it builds.
    this.surface = deps.surface({
      onShown: (shown) => {
        this.cdp?.setVisible(shown)
        this.pageFocus.shownChanged(shown)
      },
      onPageMoved: () => this.deps.onPageMoved?.(),
      // The toolbar shows the scale while the page is fitted (#497, #499).
      onPlacement: (fit) => {
        this.deviceMode.placement(fit)
        this.changed()
      }
    })
    this.contents = this.surface.contents
    this.focusDrops = new FocusDropLog(this.id)
    this.localLoad = new TabLocalLoad(deps.local, this.contents.id)
    this.documentAddress = trackDocumentAddress(this.contents)
    this.pageFocus = new TabPageFocus({ contents: this.contents, host: deps.host, isShown: () => this.surface.isAttached(), clock: mainClock, onDrop: (level, reason, context) => this.focusDrops.report(level, reason, context), onFocus: focusSourceReporter(this.id, deps.onFocusPage), focusPlace: () => focusPlaceOf(deps.host, this.contents) })
    this.deviceMode = new PageDeviceMode({
      contents: this.contents,
      frame: this.surface,
      clock: mainClock,
      reloadForPreset: (outcome) => this.reloadForPreset(outcome),
      hasDocument: () => this.committedUrl !== null,
      erfanaPage: () => this.erfanaPage() !== null,
      stateChanged: () => this.changed()
    })
    this.firstDocument = new TabFirstDocument({ contents: this.contents, deviceMode: this.deviceMode, isClosed: () => this.closed, startsBlank: this.surface.engine === 'webview' && this.contents.isLoading() })
    this.contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    hardenBrowserContents(this.contents)
    guardPageNavigation(this.contents, {
      appAddresses: deps.appAddresses,
      local: deps.local,
      committedUrl: () => this.committedUrl,
      contentsId: this.contents.id
    })
    listenForLoadState(this.contents, {
      firstDocument: this.firstDocument,
      deviceMode: this.deviceMode,
      localLoad: this.localLoad,
      committedUrl: () => this.committedUrl,
      setCommitted: (url, newDocument) => {
        this.committedUrl = url
        if (newDocument) this.title = ''
      },
      setPending: (url, alwaysEmit) => this.setPending(url, alwaysEmit),
      title: () => this.title,
      setTitle: (title) => (this.title = title),
      changed: () => this.changed()
    })
    this.listenForDevTools()
    this.contents.once('destroyed', () => this.handleDestroyed())
    this.cdp = deps.attachCdp?.(this.contents) ?? null
    this.deviceMode.connectCdp(this.cdp?.device ?? null)
  }

  /**
   * A preset change's reload (#499 § 1.8): Reload's path, cache bypassed; Leave repeats it, `outcome` hears the
   * prompt. Returns what abandons it when it never starts (a POST result): the leave-page arm, the pending
   * address and the local-load arm go, as they would at a commit.
   */
  reloadForPreset(outcome: PresetReloadOutcome): () => void {
    // The latest arm only: each Leave repeat re-arms, and the abandon must disarm the one in force.
    let disarm: (() => void) | undefined
    const url = this.committedUrl
    const start = (): void => {
      const armed = this.deps.armLeave?.(() => {
        outcome.repeated()
        start()
      }, outcome)
      disarm = typeof armed === 'function' ? armed : undefined
      this.localLoad.arm(url)
      this.setPending(url)
      this.contents.reloadIgnoringCache()
    }
    start()
    return () => {
      disarm?.()
      this.localLoad.abandon(url)
      this.setPending(null)
    }
  }

  /** Load `url` for a navigation the user started (`source` is never `page`). */
  navigate(url: string, source: Exclude<NavigationSource, 'page'>): NavigateResult {
    const verdict = checkNavigation(url, source, 'main', this.deps.appAddresses())
    if (!verdict.allowed) {
      // `local-file` is the cue to open the file through its served folder, not a refusal yet.
      if (verdict.reason === 'local-file') logger.debug('Browser tab navigation names a local file', { source })
      else logger.warn('Refused a browser tab navigation', { source, reason: verdict.reason })
      return { refused: verdict.reason }
    }
    this.deps.armLeave?.(() => this.navigate(url, source))
    this.localLoad.end()
    this.load(url, source)
    return { ok: true }
  }

  /**
   * Load a served local file: `url` is the loopback address
   * `LocalFileServers.open` answered. Armed first, so the document gets the
   * folder's origin; shown as `file://<path>`.
   */
  navigateLocal(url: string, source: Exclude<NavigationSource, 'page'>): void {
    this.deps.armLeave?.(() => this.navigateLocal(url, source))
    this.localLoad.arm(url)
    this.load(url, source)
  }

  /**
   * Load `url` for the page itself – a tab the page opened (`createFromPage`).
   * Checked under the `page` source; never shows a pending address.
   */
  navigateForPage(url: string): NavigateResult {
    if (this.deps.local?.isLocalAddress(url)) return { refused: 'local-file' }
    const verdict = checkNavigation(url, 'page', 'main', this.deps.appAddresses())
    if (!verdict.allowed) return { refused: verdict.reason }
    this.localLoad.end()
    this.load(url, 'page')
    return { ok: true }
  }

  /** Back, Forward, Reload or Stop (025-FR-003). */
  history(step: HistoryStep): void {
    const history = this.contents.navigationHistory
    if (step === 'stop') {
      this.contents.stop()
      this.localLoad.end()
      this.setPending(null)
      return
    }
    if (step === 'reload') {
      this.deps.armLeave?.(() => this.history('reload'))
      this.localLoad.arm(this.committedUrl)
      this.setPending(this.committedUrl)
      this.contents.reload()
      return
    }
    const offset = step === 'back' ? -1 : 1
    const canGo = step === 'back' ? history.canGoBack() : history.canGoForward()
    if (!canGo) return
    this.deps.armLeave?.(() => this.history(step))
    const target = history.getEntryAtIndex(history.getActiveIndex() + offset)
    this.localLoad.arm(target?.url ?? null)
    this.setPending(target?.url ?? null)
    if (step === 'back') history.goBack()
    else history.goForward()
  }

  /**
   * Place or hide the page (the renderer's `bounds` push) inside the page
   * area `clip`, for the tab's width preset (`surface/BrowserSurface.ts`). A push
   * older than the last applied one is dropped. Hidden – or a rectangle that
   * clamps to nothing – detaches the view: the page keeps running, unseen
   * (025-FR-007).
   *
   * @returns whether the page is shown after the push, or null when the push
   *   was dropped (stale, closed tab, gone window) – the `ack` answer
   */
  applyBounds(bounds: RectLike, seq: number, visible: boolean, clip: RectLike = bounds): boolean | null {
    if (this.closed) return null
    return this.surface.push({ bounds, clip }, seq, visible)
  }

  /** Move keyboard focus into the page, now or – while it is out of its window – once it is shown again. */
  focusPage(): void {
    this.pageFocus.request()
  }

  /** Drop a page focus still waiting for the page to show: focus moved elsewhere first (`page/TabPageFocus.ts`). */
  cancelPendingFocus(): void {
    this.pageFocus.cancel()
  }

  /**
   * Toggle DevTools in its own window, or – with `inspectAt` (page CSS px) –
   * open it on the element there (025-FR-013).
   */
  devTools(inspectAt?: { x: number; y: number }): void {
    if (inspectAt === undefined && this.contents.isDevToolsOpened()) {
      this.contents.closeDevTools()
      return
    }
    if (!this.contents.isDevToolsOpened()) {
      this.expectDevTools()
      this.contents.openDevTools({ mode: 'detach', activate: true })
    }
    if (inspectAt !== undefined) this.contents.inspectElement(Math.round(inspectAt.x), Math.round(inspectAt.y))
  }

  /** Whether the view is in its window now. */
  isAttached(): boolean {
    return this.surface.isAttached()
  }

  /** Show the certificate warning page or the warning sign, or neither (`site/browserCertificates.ts`). */
  setCertificateState(state: TabCertificateState): void {
    this.certificate = state
    this.deviceMode.erfanaPageMayShow()
    this.changed()
  }

  /** Whether a navigation the user started is pending: a sign-in box for it takes focus (025-FR-022). */
  hasPendingUserNavigation(): boolean {
    return this.pendingUrl !== null
  }

  /** **Proceed anyway**: load `url` again as a user-started reload (025-FR-021). */
  reloadAt(url: string): void {
    this.navigate(url, 'reload')
  }

  /** **Back to safety** over the failed load's history entry (025-FR-021). */
  goBack(): void {
    this.history('back')
  }

  /** What the toolbar and the editor tab show (`browser-tab:state`). */
  state(): TabStateEvent {
    const committed = this.shownAddress(this.committedUrl)
    // A refused certificate load commits nothing and drops the pending address:
    // the warning page names the address that failed, and so does the bar (025-FR-021).
    const failed = this.certificate.warning === null ? null : (this.certificate.failedUrl ?? null)
    const pending = this.shownAddress(failed ?? this.pendingUrl)
    const shown = pending ?? committed
    const history = this.contents.navigationHistory
    return {
      tabId: this.id,
      committedUrl: capUrl(committed),
      pendingUrl: capUrl(pending),
      origin: shown === null ? null : originParts(shown, this.deps.resolveDomain),
      // The last page's title is not this address's: the tab is named after the failed host.
      title: failed === null ? this.title : '',
      canGoBack: history.canGoBack(),
      canGoForward: history.canGoForward(),
      loading: !this.firstDocument.isUntouched && this.contents.isLoading(),
      zoomPercent: 100,
      widthPreset: this.deviceMode.chosen,
      ...(this.deviceMode.applied !== 'full' && this.deviceMode.drawnScale < 1 ? { fitScale: this.deviceMode.drawnScale } : {}),
      ...(this.deviceMode.deviceNote === undefined ? {} : { deviceNote: this.deviceMode.deviceNote }),
      ...(this.deviceMode.reloading ? { presetReloading: true as const } : {}),
      security: this.certificate.warning !== null ? 'warningUp' : (this.certificate.sign ?? securityStateOf(shown)),
      erfanaPage: this.erfanaPage(),
      ...(this.certificate.warning === null ? {} : { certificate: this.certificate.warning }),
      devToolsOpen: this.contents.isDevToolsOpened()
    }
  }

  /** The committed address whole – not capped like {@link state}'s – without user info; `file://` for a served file (**Open in system browser**). */
  pageAddress(): string | null {
    const shown = this.shownAddress(this.committedUrl)
    return shown === null ? null : withoutUserInfo(shown)
  }

  /** Close DevTools, take the view out of its window and destroy the page. */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.pageFocus.cancel()
    this.deviceMode.dispose()
    this.withdrawDevToolsExpectation()
    this.cdp?.detach()
    this.cdp = null
    this.detach()
    if (this.contents.isDestroyed()) return
    if (this.contents.isDevToolsOpened()) this.contents.closeDevTools()
    // No leave-page prompt when Erfana closes a tab (S-31).
    this.contents.close({ waitForBeforeUnload: false })
  }

  /** What the bar shows for `url`: `file://<path>` for a served local address (S-6). */
  private shownAddress(url: string | null): string | null {
    if (url === null) return null
    return this.deps.local?.displayAddress(url) ?? url
  }

  private load(url: string, source: NavigationSource): void {
    this.setPending(isUserStarted(source) ? url : null)
    this.firstDocument.load(url, (next) => this.loadNow(next))
  }

  private loadNow(url: string): void {
    this.contents.loadURL(url).catch((error: unknown) => {
      // Stop or a newer navigation rejects the older load with ERR_ABORTED;
      // every other failure is the page's own load error (did-fail-load).
      const code = (error as { errno?: unknown } | null)?.errno
      if (code !== ERR_ABORTED) logger.debug('Browser tab load ended without a commit', { errno: String(code) })
    })
  }

  private listenForDevTools(): void {
    this.contents.on('devtools-opened', () => {
      this.withdrawDevToolsExpectation()
      this.deviceMode.devToolsChanged(true)
      this.changed()
    })
    this.contents.on('devtools-closed', () => {
      this.withdrawDevToolsExpectation()
      this.deviceMode.devToolsChanged(false)
      this.changed()
    })
  }

  private expectDevTools(): void {
    this.withdrawDevToolsExpectation()
    this.withdrawDevTools = this.deps.expectDevTools(this.contents.session)
  }

  private withdrawDevToolsExpectation(): void {
    this.withdrawDevTools?.()
    this.withdrawDevTools = null
  }

  private erfanaPage(): TabStateEvent['erfanaPage'] {
    if (this.certificate.warning !== null) return 'certificate'
    return this.committedUrl === null && this.pendingUrl === null ? 'empty' : null
  }

  private setPending(url: string | null, alwaysEmit = false): void {
    if (this.pendingUrl === url && !alwaysEmit) return
    this.pendingUrl = url
    this.changed()
  }

  private detach(): void {
    this.surface.detach()
  }

  private changed(): void {
    if (this.closed || this.contents.isDestroyed()) return
    this.deps.onStateChange(this)
  }

  private handleDestroyed(): void {
    this.closed = true
    this.pageFocus.cancel()
    this.deviceMode.dispose()
    this.localLoad.end()
    this.withdrawDevToolsExpectation()
    this.cdp?.detach()
    this.cdp = null
    this.detach()
    this.deps.onDestroyed(this)
  }
}
