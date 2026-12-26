// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Where a link clicked in the terminal opens (spec 025, 025-FR-009,
 * 025-FR-045; solution design § 9.2).
 *
 * - A plain click on an `http` or `https` link opens it in a new browser tab
 *   (source `terminalLink`).
 * - Cmd-click on macOS, Ctrl-click elsewhere, opens it in the operating
 *   system's default browser through the existing checked external-open path
 *   (`shell:openExternal`, validated in main) – what a plain click did before.
 * - Any other scheme, or no editor area to open a tab in (no project open),
 *   goes the external-open path too, which main checks as before.
 * - A hyperlink a program set (OSC 8) is a web link main asks about first, or a
 *   `file://` one (`fileHyperlink.ts`); any other scheme is refused.
 *
 * The URL is never logged (025-FR-064).
 *
 * @module TerminalPanel/terminalLinks
 */
import { WebLinksAddon } from '@xterm/addon-web-links'
import type { ITerminalOptions, Terminal } from '@xterm/xterm'
import { terminalGateway } from '../../../services/terminalGateway'
import { terminalHover, type HoveredWebLink } from '../../../services/terminalHover'
import { useProjectStore } from '../../../stores/useProjectStore'
import { openBrowserTabAt } from '../../../utils/openBrowserTabAt'
import { isMacOS } from '../../../utils/platform'
import { showWarningToast } from '../../../utils/toastHelpers'
import { hoverFileHyperlink, openFileHyperlink } from './fileHyperlink'
import { HyperlinkFilterAddon } from './hyperlinkFilterAddon'
import { hyperlinkKind } from './hyperlinkKind.logic'
import { LINK_NOT_OPENED_TITLE, warnTerminalLinkNotOpened } from './linkNotOpened'
import { LinkProvidersAddon } from './terminalLinkAtCursor'
import { createTerminalLinkHandler } from './terminalPanel.logic'

export { warnTerminalLinkNotOpened } from './linkNotOpened'

/** What {@link openTerminalLink} uses; the defaults are the app's. */
export interface TerminalLinkDeps {
  readonly isMac: () => boolean
  /** The checked external-open path. */
  readonly openExternal: (url: string) => Promise<void>
  /** A new browser tab at `url`; `false` when there is no editor area. */
  readonly openInTab: (url: string) => Promise<boolean>
}

const APP_DEPS: TerminalLinkDeps = {
  isMac: isMacOS,
  openExternal: url => window.electron.shell.openExternal(url),
  openInTab: url => openBrowserTabAt(useProjectStore.getState().dockviewApi, { kind: 'url', url, source: 'terminalLink' })
}

/**
 * Whether a click asks for the system browser: Cmd on macOS, Ctrl elsewhere.
 *
 * @param event - The click's modifier keys
 * @param mac - Whether this is macOS
 */
export function wantsSystemBrowser(event: Pick<MouseEvent, 'metaKey' | 'ctrlKey'>, mac: boolean): boolean {
  return mac ? event.metaKey : event.ctrlKey
}

/**
 * Open a link the user clicked in the terminal.
 *
 * @param url - The link (the web-links addon matches `http` and `https` only)
 * @param event - The click
 * @param deps - {@link TerminalLinkDeps}
 * @throws Whatever the external-open path throws (the caller reports it)
 */
export async function openTerminalLink(url: string, event: MouseEvent, deps: TerminalLinkDeps = APP_DEPS): Promise<void> {
  await openLinkIn(url, wantsSystemBrowser(event, deps.isMac()) ? 'system' : 'tab', deps)
}

async function openLinkIn(url: string, where: 'tab' | 'system', deps: TerminalLinkDeps): Promise<void> {
  if (where === 'tab' && hyperlinkKind(url) === 'web' && (await deps.openInTab(url))) return
  await deps.openExternal(url)
}

/**
 * Whether main lets a web hyperlink open. The visible text of one can differ
 * from where it goes, so main asks before the first of a session and names the
 * destination.
 *
 * @throws When main refuses the address (the caller reports it)
 */
async function hyperlinkAccepted(url: string): Promise<boolean> {
  const { status } = await terminalGateway.confirmHyperlink({ url })
  if (status === 'refused') throw new Error('Main refused the address')
  return status === 'accepted'
}

/**
 * Open a hyperlink a program printed with OSC 8. The web-links addon does not
 * see these; without a handler xterm asks on every click and then calls
 * `window.open()`, which main refuses.
 *
 * @param url - The link's destination, of any scheme
 * @param event - The click
 * @param accepted - Whether a web link may open
 * @param deps - {@link TerminalLinkDeps}
 */
export async function openTerminalHyperlink(
  url: string,
  event: MouseEvent,
  accepted: (url: string) => Promise<boolean> = hyperlinkAccepted,
  deps: TerminalLinkDeps = APP_DEPS
): Promise<void> {
  switch (hyperlinkKind(url)) {
    case 'web':
      if (await accepted(url)) await openTerminalLink(url, event, deps)
      return
    case 'file':
      await openFileHyperlink(url)
      return
    default:
      showWarningToast(LINK_NOT_OPENED_TITLE, 'Erfana opens only web and file links from the terminal.')
  }
}

/**
 * Open a web link chosen in the right-click menu; an OSC 8 one asks first, like
 * a click on it does.
 *
 * @param link - The link the menu was opened on
 * @param where - A new browser tab, or the system's default browser
 */
export async function openWebLinkIn(link: HoveredWebLink, where: 'tab' | 'system'): Promise<void> {
  if (link.hyperlink && !(await hyperlinkAccepted(link.url))) return
  await openLinkIn(link.url, where, APP_DEPS)
}

const enterWebLink = (url: string, hyperlink: boolean): void => terminalHover.enter({ kind: 'web', url, hyperlink })
const leaveLink = (): void => terminalHover.leave()

function hoverHyperlink(url: string): void {
  const kind = hyperlinkKind(url)
  if (kind === 'web') enterWebLink(url, true)
  if (kind === 'file') hoverFileHyperlink(url)
}

/** The web-links addon's options: report the hovered link. */
export const terminalWebLinkHover = {
  hover: (_event: MouseEvent, url: string): void => enterWebLink(url, false),
  leave: leaveLink
}

/** The link options of a new terminal; a link hovered in the previous one is forgotten. */
export function newTerminalLinkOptions(): Pick<ITerminalOptions, 'linkHandler'> {
  terminalHover.leave()
  return {
    linkHandler: {
      // For `file://`; `hyperlinkKind` is the filter
      allowNonHttpProtocols: true,
      activate: createTerminalLinkHandler((url, event) => openTerminalHyperlink(url, event), warnTerminalLinkNotOpened),
      hover: (_event, url) => hoverHyperlink(url),
      leave: leaveLink
    }
  }
}

/**
 * Load what finds links in a new terminal's text. A click opens a browser tab,
 * Ctrl/Cmd-click the checked IPC path – never the web-links addon's own
 * `window.open` (025-FR-009).
 */
export function loadTerminalLinkAddons(terminal: Terminal): void {
  // First, so that it sees every provider registered after it
  terminal.loadAddon(new LinkProvidersAddon())
  terminal.loadAddon(new HyperlinkFilterAddon())
  terminal.loadAddon(
    new WebLinksAddon(createTerminalLinkHandler(openTerminalLink, warnTerminalLinkNotOpened), terminalWebLinkHover)
  )
}
