// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The icon names a menu-layer model may carry (#530 plan slice 12 step 6,
 * QG F13): exactly the names of the renderer's icon registry
 * (`src/renderer/src/utils/iconRegistry.tsx`).
 *
 * A model crosses a process boundary, so an icon travels as a registry name,
 * never as markup. The list lives here because the IPC schema in
 * `src/shared/ipc/` checks it and `src/shared/` may not import the renderer;
 * `iconRegistry.menuLayer.test.ts` keeps the two lists equal, so a registry
 * name added without this list (or the other way round) fails the unit run.
 */
export const MENU_ICON_NAMES = [
  'minimize2',
  'refresh',
  'copy',
  'help-circle',
  'message-circle',
  'file-text',
  'alert-circle',
  'alert-triangle',
  'check-circle',
  'arrow-right',
  'arrow-down',
  'arrow-up',
  'arrow-left',
  'mouse-pointer-click',
  'check',
  'chevron-down',
  'chevron-up',
  'circle-x',
  'ellipsis',
  'info',
  'message-square',
  'message-square-off',
  'message-square-plus',
  'messages-square',
  'square-mouse-pointer',
  'x',
  'lightbulb',
  'message-circle-question-mark',
  'pencil',
  'square-terminal',
  'message-square-text',
  'globe',
  'plus',
  'minus',
  'eraser',
  'trash-2',
  'history',
  'search',
  'code-xml',
  'external-link',
  'chart-network',
  'text-select',
  'monitor',
  'smartphone',
  'tablet',
  'scissors',
  'clipboard-paste',
  'trash',
  'file-code',
  'square-pen',
  'file-plus',
  'folder-plus',
  'file-input',
  'folder-open'
] as const

/** One icon name a menu-layer model may carry. */
export type MenuIconName = (typeof MENU_ICON_NAMES)[number]

const NAMES: ReadonlySet<string> = new Set(MENU_ICON_NAMES)

/** Whether `name` is an icon name a menu-layer model may carry. */
export function isMenuIconName(name: string): name is MenuIconName {
  return NAMES.has(name)
}
