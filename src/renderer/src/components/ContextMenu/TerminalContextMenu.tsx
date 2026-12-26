// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { CLIPBOARD_ICON_NAMES, clipboardIcon } from './clipboardMenuItems'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { formatShortcut } from '../../utils/shortcutLabel'
import { terminalCopyShortcut, terminalPasteShortcut, type TerminalCopySource } from '../../utils/terminalClipboard.logic'
import { terminalMenuActions, type TerminalMenuActions } from '../Panels/TerminalPanel/terminalMenuActions'
import type { TerminalMenuTarget } from '../Panels/TerminalPanel/terminalMenuTarget'
import { linkCopyText, linkItems, linkName } from './terminalLinkItems'
import { TEST_IDS } from '../../constants/testids'

/** The menu's accessible name when it is not for a link */
const MENU_NAME = 'Terminal actions'

interface TerminalContextMenuProps extends Partial<TerminalMenuTarget> {
  x: number
  y: number
  hasSelection: boolean
  /** What the added items do; the app's by default */
  actions?: TerminalMenuActions
  onCopy: () => void
  onPaste: () => void
  onClose: () => void
}

/**
 * Context menu for terminal panel with Copy and Paste operations.
 * Copy is disabled when there is nothing to copy: no text selected and no link
 * below the pointer. On a link the menu adds the link's own items.
 */
export function TerminalContextMenu({
  x,
  y,
  hasSelection,
  link,
  appSelection,
  actions = terminalMenuActions,
  onCopy,
  onPaste,
  onClose
}: TerminalContextMenuProps): JSX.Element {
  const copySource = ((): TerminalCopySource => {
    if (hasSelection) return 'terminal'
    if (appSelection) return 'program'
    return link ? 'link' : 'none'
  })()
  const copyKey = terminalCopyShortcut(copySource)
  // The paste key that really works here: Ctrl+Shift+V on Linux (#463)
  const paste = terminalPasteShortcut()
  const pasteShortcut = formatShortcut(paste.key, paste.modifiers)

  const items: ContextMenuItem[] = [
    {
      label: 'Copy',
      shortcut: copyKey ? formatShortcut(copyKey.key, copyKey.modifiers) : undefined,
      icon: clipboardIcon('copy'),
      iconName: CLIPBOARD_ICON_NAMES.copy,
      action: () => {
        // Nothing selected on a link: Copy takes the link itself
        if (hasSelection) onCopy()
        else if (appSelection) actions.copyAppSelection(appSelection)
        else if (link) actions.copyText(linkCopyText(link))
        onClose()
      },
      disabled: copySource === 'none',
      testId: TEST_IDS.CONTEXT_MENU_ITEM_COPY
    },
    {
      label: 'Paste',
      shortcut: pasteShortcut,
      icon: clipboardIcon('paste'),
      iconName: CLIPBOARD_ICON_NAMES.paste,
      action: () => {
        onPaste()
        onClose()
      },
      testId: TEST_IDS.CONTEXT_MENU_ITEM_PASTE
    }
  ]

  if (link) {
    items.push({ label: '', separator: true, action: () => undefined })
    for (const item of linkItems(link, actions)) {
      items.push({
        ...item,
        action: () => {
          item.action()
          onClose()
        }
      })
    }
  }

  return (
    <ContextMenu
      x={x}
      y={y}
      items={items}
      onClose={onClose}
      ariaLabel={link ? linkName(link) : MENU_NAME}
      containerTestId={TEST_IDS.CONTEXT_MENU_TERMINAL}
    />
  )
}
