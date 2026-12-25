// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The items the terminal's right-click menu adds for the link it was opened on:
 * one builder per kind of link, so a new kind is a new entry in `BUILDERS`.
 *
 * @module components/ContextMenu/terminalLinkItems
 */
import type { HoveredFile, HoveredLink, HoveredWebLink } from '../../services/terminalHover'
import type { TerminalMenuActions } from '../Panels/TerminalPanel/terminalMenuActions'
import { CONTEXT_ACTION_LABELS } from '../Panels/BrowserPanel/browserMenus.logic'
import { isMacOS, isWindows } from '../../utils/platform'
import type { ContextMenuItem } from './contextMenuTypes'
import { menuIconFields } from './menuIcons'

interface LinkMenu<T extends HoveredLink> {
  /** What Copy takes when nothing is selected */
  copyText(link: T): string
  items(link: T, actions: TerminalMenuActions): ContextMenuItem[]
}

const webLinkMenu: LinkMenu<HoveredWebLink> = {
  copyText: (link) => link.url,
  items: (link, actions) => [
    { label: CONTEXT_ACTION_LABELS.openLinkInNewTab, ...menuIconFields('globe'), action: () => actions.openWebLink(link, 'tab') },
    {
      label: CONTEXT_ACTION_LABELS.openLinkInSystemBrowser,
      ...menuIconFields('external-link'),
      action: () => actions.openWebLink(link, 'system')
    },
    { label: CONTEXT_ACTION_LABELS.copyLinkAddress, ...menuIconFields('copy'), action: () => actions.copyText(link.url) }
  ]
}

/** The project tree's name for the file manager. */
function revealLabel(): string {
  if (isMacOS()) return 'Reveal in Finder'
  return isWindows() ? 'Reveal in Explorer' : 'Reveal in File Manager'
}

/** Why Reveal is grey: the Menu card asks a disabled item to say it. */
export const REVEAL_UNCLEAR_REASON = "Erfana doesn't know yet which file this is. Open it first."

const fileMenu: LinkMenu<HoveredFile> = {
  copyText: (link) => link.path ?? link.text,
  items: ({ path, open }, actions) => [
    { label: 'Open', ...menuIconFields('file-text'), action: open },
    {
      label: revealLabel(),
      ...menuIconFields('folder-open'),
      // Several files match the text, or it is searched for on the click: which one is not known yet
      disabled: path === null,
      reason: path === null ? REVEAL_UNCLEAR_REASON : undefined,
      action: () => {
        if (path !== null) actions.revealFile(path)
      }
    }
  ]
}

/** What Copy takes for this link when nothing is selected. */
export function linkCopyText(link: HoveredLink): string {
  return link.kind === 'web' ? webLinkMenu.copyText(link) : fileMenu.copyText(link)
}

/** The items for this link, below Copy and Paste. */
export function linkItems(link: HoveredLink, actions: TerminalMenuActions): ContextMenuItem[] {
  return link.kind === 'web' ? webLinkMenu.items(link, actions) : fileMenu.items(link, actions)
}
