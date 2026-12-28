// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The built-in browser's process-wide wiring (spec 025, solution design § 15
 * rows for `src/main/index.ts`), kept out of `index.ts`, which has no room to
 * grow (`scripts/max-lines-baseline.json`).
 *
 * Before ready: the app's one privileged-scheme registration, the disk-cache
 * cap and the `webContents` baseline with the browser view exemption.
 * After ready: `erfana-local` refused in Erfana's own session, the profile
 * service (which hardens each browser session it creates), the tab service
 * and its `browser-tab:*` handlers, the staged teardown and the deletes left
 * by the last run. The teardown runs for a project switch or close and, through
 * {@link closeBrowserWindow} (called where the window's previews are torn
 * down), for a closing window: pick mode ends, capture writes finish, then the
 * tabs close in its `closeViews` stage (`browserProjectTeardown.ts`). Each tab
 * also gets the popup policy, the leave-page prompt and the right-click menu;
 * popup windows close with the tab that opened them.
 */
import { homedir, tmpdir } from 'node:os'
import { is } from '@electron-toolkit/utils'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  Menu,
  safeStorage,
  session as electronSession,
  shell,
  webContents as electronWebContents,
  View,
  WebContentsView,
  type App,
  type Session,
  type WebContents
} from 'electron'
import { pinnedRegistrableDomain } from '../../../shared/browser/publicSuffixList'
import { registerBrowserTabHandlers } from '../../ipc/browser-tab-handlers'
import { RENDERER_FILE_URL } from '../../ipc/senderValidation'
import { registerAppSchemes } from '../appSchemes'
import { registerWebContentsBaseline } from '../../utils/webContentsBaseline'
import { detectPublicPassword, linuxStorageBackend } from '../../utils/linuxKeyring'
import { hasHmacKey, loadLockHmacKey, signForPurpose, verifyForPurpose } from '../../utils/lockHmac'
import { menuLayerOf } from '../menuLayer/menuLayerWindows'
import { mainClock } from '../../utils/mainClock'
import { redactedLogError } from '../../utils/redactUserInput'
import type { IProjectLockService } from '../../interfaces/IProjectLockService'
import type { ProjectSession } from '../session/ProjectSession'
import { logger } from '../LoggingService'
import { browserSessionRegistry } from './browserSessionRegistry'
import { refuseLocalScheme } from './browserLocalScheme'
import { BrowserProfileService, storageBackendFor } from './BrowserProfileService'
import { BrowserProjectTeardown } from './browserProjectTeardown'
import { isBrowserFolderTrackedByGit } from './browserProfileGit'
import { markIgnoredBySync } from './browserSyncIgnore'
import { markDownloadQuarantined } from './downloads/downloadQuarantine'
import type { PurposeSigner } from './browserProfileMarker'
import { hardenBrowserSession } from './browserSessionPolicy'
import { currentBrowserUserAgentOverride } from './site/browserUserAgent'
import { adoptedBrowserViewOptions, buildBrowserWebPreferences } from './browserWebPreferences'
import { installWebviewHost } from './webview/webviewMode'
import { installAppRequestFilter } from './browserAppRequestFilter'
import type { AppAddresses } from './browserNavigationPolicy'
import { BrowserTabService, type TabCdpLink, type TabInputSetup } from './BrowserTabService'
import { BrowserPages } from './page/BrowserPages'
import { registerBrowserTabPageHandlers } from '../../ipc/browserTab/page-handlers'
import { registerBrowserTabPopupHandlers } from '../../ipc/browserTab/popup-handlers'
import { BROWSER_TAB_EVENTS } from '../../../shared/ipc/browser-tab-channels'
import { NoticeEventSchema } from '../../../shared/ipc/browser-tab-schema'
import { BrowserCdpSession } from './cdp/BrowserCdpSession'
import { deviceEmulationPort } from './cdp/cdpDeviceEmulation'
import { electronPrintsSecurityWarnings } from './cdp/cdpLogCollector'
import { BrowserSite } from './permissions/BrowserSite'
import { installSiteRequestHooks } from './site/siteRequestHooks'
import { electronMacAppKeys } from './input/macAppRoles'
import { LocalFileServers } from './local/LocalFileServers'
import { disposeWithin } from '../../utils/disposeWithin'
import { openExternalSafe, openExternalSafeDetached } from '../../utils/openExternalSafe'
import { BrowserPopups } from './popups/BrowserPopups'
import { electronPopupWindows } from './popups/popupWindowElectron'
import { enablePageDialogEvents } from './dialogs/pageDialogs'
import { browserWebPreferencesFor } from './browserWebPreferences'
import { installBrowserPicks, registerPickSession } from './pick/pickAppSetup'
import type { BrowserCommentAccess } from './comments/BrowserComments'
import type { BrowserPicks } from './pick/BrowserPicks'
import type { TargetTerminals } from './capture/BrowserTargetStatus'
import { PageClipboardMarks, watchPageClipboard } from './site/pageClipboardMarks'

/**
 * Chromium's per-disk-cache maximum: 512 MB (025-FR-015; ADR 0009 decision 9).
 * There is no per-session setter, and the switch caps each session's disk
 * cache (inferred, spec change S-5), so Erfana's own session gets the same cap.
 */
export const BROWSER_DISK_CACHE_BYTES = 512 * 1024 * 1024

/** `lockHmac`'s purpose-bound functions as a {@link PurposeSigner}. */
export const lockHmacSigner: PurposeSigner = { ready: () => detectPublicPassword().then(loadLockHmacKey), hasKey: hasHmacKey, sign: signForPurpose, verify: verifyForPurpose }

/**
 * Must run at module scope of `index.ts`, before `app.whenReady()`.
 *
 * The process's default user agent becomes the browser's desktop identity
 * (025-FR-024): no tab session attaches to a shared worker, and a service
 * worker's own `navigator` is not overridden, so both report this default –
 * Electron's ("… ERFANA/<version> … Electron/<version> …") otherwise, at
 * every preset (#499 probe P8). Erfana's own windows and previews present it
 * too; nothing of Erfana's reads its user agent.
 */
export function installBrowserBeforeReady(app: Pick<App, 'on' | 'commandLine' | 'userAgentFallback'>): void {
  app.userAgentFallback = currentBrowserUserAgentOverride().userAgent
  registerAppSchemes()
  app.commandLine.appendSwitch('disk-cache-size', String(BROWSER_DISK_CACHE_BYTES))
  // Deny-by-default window open and navigation for every webContents; only
  // registered browser view ids are exempt, and an unregistered one in a
  // browser session is closed (ADR 0009 decision 5)
  registerWebContentsBaseline<WebContents>(app, browserSessionRegistry)
}

export interface BrowserAfterReadyDeps {
  readonly defaultSession: Pick<Session, 'protocol'>
  readonly projectSession: ProjectSession
  readonly lockService: Pick<IProjectLockService, 'checkLock' | 'acquireLock'>
  /** Registers the `browser-tab:*` handlers; a test seam. */
  readonly registerTabHandlers?: typeof registerBrowserTabHandlers
  /** Registers the page-feature `browser-tab:*` handlers; a test seam. */
  readonly registerPageHandlers?: typeof registerBrowserTabPageHandlers
  /** Registers `browser-tab:contextAction` and the popup channels; a test seam. */
  readonly registerPopupHandlers?: typeof registerBrowserTabPopupHandlers
  /** The terminals' output (`TerminalService`'s `data` and `exit` events), for the empty tab's local addresses (025-FR-063); none without it. */
  readonly terminalOutput?: TerminalOutputSource & Partial<TargetTerminals>
  /** What Add comment writes with (#530 slice 13: unsaved editors, reviewer, Settings); none – its item greys out. */
  readonly commentAccess?: BrowserCommentAccess | null
}

/** The part of `TerminalService` the empty tab's local-address scan listens to. */
export interface TerminalOutputSource {
  on(event: 'data', listener: (event: { terminalId: string; data: string; webContentsId: number }) => void): unknown
  on(event: 'exit', listener: (event: { terminalId: string }) => void): unknown
}

export interface BrowserRuntime {
  readonly profiles: BrowserProfileService
  readonly teardown: BrowserProjectTeardown
  readonly tabs: BrowserTabService
  /** Erfana's own addresses, refused to every tab (025-FR-005 rule 3). */
  readonly appAddresses: AppAddresses
  /** Site requests, certificates and sign-ins of every tab. */
  readonly site: BrowserSite
  /** Served local folders (ADR 0012 option 4). */
  readonly localFiles: LocalFileServers
  /** Load errors, crash and hang notices, find, zoom, presets, Clear, Forget and history. */
  readonly pages: BrowserPages
  /** Page-opened tabs, popup windows, the popup blocker and pop-up exceptions. */
  readonly popups: BrowserPopups
  /** Which clipboard text a browser page wrote, for the terminal's paste guard (S-17). */
  readonly pageClipboard: PageClipboardMarks
  /** Pick mode, captures, the shell guard and capture expiry. */
  readonly picks: BrowserPicks
}

/** How long quitting waits for the served local folders to close. */
const LOCAL_SERVERS_QUIT_MS = 2_000

/** Erfana's own addresses in this build: the renderer entry, the resources folder, the dev server. */
export function currentAppAddresses(): AppAddresses {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  let devServerOrigin: string | null = null
  if (is.dev && devUrl) {
    try {
      devServerOrigin = new URL(devUrl).origin
    } catch {
      devServerOrigin = null
    }
  }
  return { rendererEntry: RENDERER_FILE_URL, resourcesDir: process.resourcesPath, devServerOrigin }
}

/**
 * Attach a tab-kind CDP session to a new tab's page before its first load. A
 * refused attach (another client holds the debugger) leaves the tab without
 * one rather than without a page.
 */
function attachTabCdp(contents: WebContents): TabCdpLink | null {
  const cdp = new BrowserCdpSession({ kind: 'tab', dropElectronSecurityWarnings: electronPrintsSecurityWarnings(!is.dev, process.env) })
  try {
    cdp.attach(contents)
  } catch (error) {
    logger.warn('Browser tab opened without a CDP session', { error: redactedLogError(error)?.message ?? String(error) })
    return null
  }
  // Native page dialogs then pause the hang probe (025-FR-058, Q6).
  void enablePageDialogEvents(cdp)
  registerPickSession(contents, cdp)
  return {
    setVisible: (visible) => cdp.hangProbe.setVisible(visible),
    setLoading: (loading) => (loading ? cdp.hangProbe.suspend('loading') : cdp.hangProbe.resume('loading')),
    detach: () => cdp.detach(),
    onHang: (listener) => cdp.on('hang', listener),
    waitHang: () => cdp.hangProbe.wait(),
    // Named device operations only (#499 plan § 1.3); `PageDeviceMode` is their one user.
    device: deviceEmulationPort(cdp)
  }
}

/** The terminal service's guard surface (025-FR-061), when the terminals passed in carry it. */
function terminalTargets(terminals: (TerminalOutputSource & Partial<TargetTerminals>) | undefined): TargetTerminals | null {
  const { getOwner, getActivity, getForeground, getForegroundAtSend } = terminals ?? {}
  if (getOwner === undefined || getActivity === undefined) return null
  return {
    getOwner: (id) => getOwner.call(terminals, id),
    getActivity: (id) => getActivity.call(terminals, id),
    ...(getForeground === undefined ? {} : { getForeground: (id: string) => getForeground.call(terminals, id) }),
    ...(getForegroundAtSend === undefined ? {} : { getForegroundAtSend: (id: string) => getForegroundAtSend.call(terminals, id) })
  }
}

/** A `localAddressSeen` notice to the window whose renderer is `webContentsId` (025-FR-063). */
function noticeLocalAddress(webContentsId: number, address: string): void {
  const target = electronWebContents.fromId(webContentsId)
  if (target === undefined || target.isDestroyed()) return
  const notice = NoticeEventSchema.safeParse({ tabId: null, kind: 'localAddressSeen', text: address })
  if (notice.success) target.send(BROWSER_TAB_EVENTS.notice, notice.data)
}

/**
 * Build a browser page view in `session`, registered before its constructor
 * returns; with `adopt`, around a page-opened `webContents` Chromium created
 * with the frozen settings (registered by `expectPageWindow`), given those
 * settings again because the view would reset them (`adoptedBrowserViewOptions`).
 */
function createBrowserView(session: Session, adopt?: WebContents): WebContentsView {
  return browserSessionRegistry.createView(
    session,
    () =>
      new WebContentsView(
        adopt === undefined
          ? { webPreferences: buildBrowserWebPreferences(session, process.platform) }
          : adoptedBrowserViewOptions(adopt, process.platform)
      ),
    (view) => view.webContents
  )
}

let runtime: BrowserRuntime | null = null

/** The browser runtime, once {@link installBrowserAfterReady} ran. */
export function getBrowserRuntime(): BrowserRuntime | null {
  return runtime
}

/** Run once, after `app.whenReady()`. */
export function installBrowserAfterReady(deps: BrowserAfterReadyDeps): BrowserRuntime {
  refuseLocalScheme(deps.defaultSession)
  const site = createBrowserSite()
  const profiles = new BrowserProfileService({
    projectSession: deps.projectSession,
    lockService: deps.lockService,
    fromPath: (path) => electronSession.fromPath(path),
    registerSession: (ses) => browserSessionRegistry.registerSession(ses),
    hardenSession: (ses) =>
      hardenBrowserSession(ses as Session, { platform: process.platform, chromeVersion: process.versions.chrome, site }),
    signer: lockHmacSigner,
    keyringCrypto: safeStorage,
    storageBackend: () => storageBackendFor(process.platform, linuxStorageBackend),
    isTrackedByGit: (canonical) => isBrowserFolderTrackedByGit(canonical),
    markIgnoredBySync: (dir) => markIgnoredBySync(dir),
    homeDir: homedir(),
    // The macOS network-service sandbox writes only below sessionData (ADR 0009 decision 1)
    dataDir: app.getPath('sessionData'),
    platform: process.platform,
    clock: mainClock
  })
  const appAddresses = currentAppAddresses()
  const pageClipboard = new PageClipboardMarks(clipboard, mainClock)
  watchPageClipboard(
    { on: (event: string, listener: (...args: never[]) => void) => app.on(event as 'browser-window-blur', listener as () => void) },
    pageClipboard,
    (contents) => browserSessionRegistry.isRegisteredView(contents as unknown as WebContents)
  )
  const localFiles = new LocalFileServers({ now: () => mainClock.now(), appAddresses: () => appAddresses, userFolders: userFolderPaths })
  const popups = createBrowserPopups(appAddresses, localFiles, (tabId) => tabs.list().find((t) => t.id === tabId)?.windowId ?? null)
  const teardown = new BrowserProjectTeardown({ clock: mainClock })
  const pickSetup = installBrowserPicks({
    clock: mainClock,
    tabs: () => tabs,
    projectSession: deps.projectSession,
    terminals: () => terminalTargets(deps.terminalOutput),
    teardown,
    displayAddress: (url) => localFiles.displayAddress(url),
    commentAccess: deps.commentAccess ?? null
  })
  const pages = new BrowserPages({
    clock: mainClock,
    signer: lockHmacSigner,
    homeDir: homedir(),
    site: {
      clearCertificates: (root) => site.clearCertificates(root),
      clearCredentials: (root) => site.clearCredentials(root),
      // **Site permissions, certificate exceptions and pop-up exceptions** (025-FR-023).
      clearPermissions: async (root) => {
        await Promise.all([site.clearPermissions(root), popups.clearExceptions(root)])
      }
    },
    openProfile: () => profiles.openForTab(),
    deleteBrowserData: (rel) => profiles.deleteBrowserData(rel),
    closeProject: (projectRoot) => tabs.closeProject(projectRoot),
    noticeToRenderer: noticeLocalAddress,
    displayAddress: (url) => localFiles.displayAddress(url)
  })
  const tabs = new BrowserTabService({
    openProfile: () => profiles.openForTab(),
    currentProject: () => deps.projectSession.current(),
    prepareSession: (ses) => {
      installAppRequestFilter(ses, () => appAddresses, localFiles)
      installSiteRequestHooks(ses, site)
    },
    createView: createBrowserView,
    expectDevTools: (ses) => browserSessionRegistry.expectDevTools(ses),
    appAddresses: () => appAddresses,
    resolveDomain: pinnedRegistrableDomain,
    attachCdp: attachTabCdp,
    site,
    input: tabInputSetup(),
    local: localFiles,
    pages: pickSetup.withPicks(pages),
    createClip: () => new View(),
    webviewTickets: installWebviewHost(),
    extras: {
      clock: mainClock,
      resolveDomain: pinnedRegistrableDomain,
      popups,
      menuActions: {
        openInSystemBrowser: (url) => openExternalSafeDetached(url),
        writeClipboardText: (text) => clipboard.writeText(text),
        copied: () => pageClipboard.expectWrite(),
        pickAt: (tabId, at) => pickSetup.picks.pickAt(tabId, at)
      }
    },
    keyring: {
      clock: mainClock,
      take: () => profiles.takeKeyringNotices(),
      dismissWeak: () => profiles.dismissWeakProtectionNotice()
    }
  })
  ;(deps.registerTabHandlers ?? registerBrowserTabHandlers)({ service: tabs, openInSystemBrowser: (url) => openExternalSafe(url) })
  ;(deps.registerPageHandlers ?? registerBrowserTabPageHandlers)({
    tabs,
    pages,
    pageClipboard,
    currentProject: () => deps.projectSession.current()
  })
  ;(deps.registerPopupHandlers ?? registerBrowserTabPopupHandlers)({ tabs, popups, resolveDomain: pinnedRegistrableDomain })
  deps.terminalOutput?.on('data', (event) => pages.terminalOutput(event.webContentsId, event.terminalId, event.data))
  deps.terminalOutput?.on('exit', (event) => pages.terminalGone(event.terminalId))
  teardown.onStage('closeViews', (scope) => (scope.kind === 'window' ? closeWindowTabs(tabs, scope.windowId) : tabs.closeProject(scope.projectRoot)))
  teardown.onStage('closeViews', (scope) => (scope.kind === 'project' ? localFiles.closeProject(scope.projectRoot) : undefined))
  teardown.onStage('closeViews', (scope) => (scope.kind === 'project' ? pages.projectChanged() : undefined))
  teardown.attach(deps.projectSession)
  profiles.runPendingDeletes().catch((error: unknown) => {
    logger.warn('Browser pending deletes could not run', { error: redactedLogError(error)?.message ?? String(error) })
  })
  runtime = { profiles, teardown, tabs, appAddresses, site, localFiles, pages, popups, pageClipboard, picks: pickSetup.picks }
  return runtime
}

/**
 * Page-opened tabs and popup windows: the popup blocker on the
 * app clock, pop-up exceptions signed per project, page-opened `webContents`
 * expected by the session registry and given the frozen settings.
 */
function createBrowserPopups(
  appAddresses: AppAddresses,
  localFiles: LocalFileServers,
  windowIdOf: (tabId: string) => number | null
): BrowserPopups {
  return new BrowserPopups({
    clock: mainClock,
    signer: lockHmacSigner,
    homeDir: homedir(),
    resolveDomain: pinnedRegistrableDomain,
    appAddresses: () => appAddresses,
    isLocalAddress: (url) => localFiles.isLocalAddress(url),
    expectPageWindow: (ses) => browserSessionRegistry.expectPageWindow(ses),
    isRegisteredView: (contents) => browserSessionRegistry.isRegisteredView(contents),
    childPreferences: () => ({ ...browserWebPreferencesFor(process.platform) }),
    windows: electronPopupWindows(windowIdOf)
  })
}

/** The OS user folders never served whole to a local page (`local/LocalFileServers.ts`). */
const USER_FOLDER_NAMES = ['home', 'desktop', 'documents', 'downloads', 'pictures', 'videos', 'music'] as const

/** The user folders' paths on this machine; a name the platform does not know is left out. */
function userFolderPaths(): string[] {
  return USER_FOLDER_NAMES.flatMap((name) => {
    try {
      return [app.getPath(name)]
    } catch {
      return []
    }
  })
}

/** Key and mouse routing for every tab: the platform, the app clock and the macOS app keys. */
function tabInputSetup(): TabInputSetup {
  return {
    platform: process.platform,
    clock: mainClock,
    macAppKeys: (host) =>
      electronMacAppKeys({
        app,
        sendActionToFirstResponder: (action) => Menu.sendActionToFirstResponder(action),
        window: () => BrowserWindow.fromId(host.id)
      }),
    menuLayer: (host) => menuLayerOf(host.webContents)
  }
}

/**
 * The process-wide site hooks: permission prompts, screen
 * sharing, downloads, certificate errors and HTTP sign-in of every browser
 * session, routed to the owning tab. Saved sign-ins are encrypted with
 * `safeStorage`, and kept in memory only on Linux `basic_text`.
 * No screen source chooser is passed, so screen sharing is refused (the
 * screen approval is on the spec 025 owner queue).
 */
function createBrowserSite(): BrowserSite {
  return new BrowserSite({
    clock: mainClock,
    signer: lockHmacSigner,
    homeDir: homedir(),
    credentialCrypto: safeStorage,
    storageBackend: () => storageBackendFor(process.platform, linuxStorageBackend),
    resolveDomain: pinnedRegistrableDomain,
    fromFrame: (frame) => electronWebContents.fromFrame(frame),
    downloads: {
      downloadsDir: () => app.getPath('downloads'),
      stagingRoot: () => tmpdir(),
      showSaveDialog: async (parent, request) => {
        const options = { ...request }
        const result =
          parent instanceof BrowserWindow
            ? await dialog.showSaveDialog(parent, options)
            : await dialog.showSaveDialog(options)
        return result.canceled ? null : (result.filePath ?? null)
      },
      showItemInFolder: (path) => shell.showItemInFolder(path),
      markQuarantined: (path) => markDownloadQuarantined(path)
    }
  })
}

/**
 * Write every browser profile's cookies and storage to disk. Chromium commits
 * cookies on a timer, and the app ends with `app.exit`, so without this a
 * sign-in shortly before quitting would be lost (025-FR-015). Called from the
 * quit sequence's best-effort disposers; never rejects.
 */
export async function flushBrowserProfiles(): Promise<void> {
  if (runtime === null) return
  const sessions = (await runtime.profiles.openSessions()) as Session[]
  await Promise.allSettled(
    sessions.flatMap((ses) => [ses.cookies.flushStore(), Promise.resolve().then(() => ses.flushStorageData())])
  )
}

/**
 * The browser's quit step: flush every profile ({@link flushBrowserProfiles})
 * and close the served local folders, the latter bounded by `disposeWithin`
 * so a socket that will not close cannot hold the quit. Never rejects.
 */
export async function disposeBrowserForQuit(): Promise<void> {
  const localFiles = runtime?.localFiles
  await Promise.allSettled([
    flushBrowserProfiles(),
    localFiles === undefined
      ? Promise.resolve()
      : disposeWithin('browser local-file servers', () => localFiles.closeAll(), LOCAL_SERVERS_QUIT_MS)
  ])
}

/** The window-close `closeViews` step: close the window's tabs, logging a failure as the window's. */
function closeWindowTabs(tabs: BrowserTabService, windowId: number): void {
  try {
    tabs.closeWindow(windowId)
  } catch (error) {
    logger.warn('Browser teardown on window close failed', { windowId, error: redactedLogError(error)?.message ?? String(error) })
  }
}

/**
 * Tear down the browser work of a window that closed, through the same staged
 * sequence as a project switch (ADR 0009 decision 14): end pick mode, let
 * capture writes finish, close the window's tabs. Never throws or rejects (it
 * runs in a window event).
 */
export function closeBrowserWindow(windowId: number): Promise<void> {
  return runtime?.teardown.runForWindow(windowId) ?? Promise.resolve()
}
