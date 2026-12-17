// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Centralized Icon Registry
 *
 * Maps icon identifier strings to Lucide React components.
 * Provides type-safe icon resolution with fallback handling.
 *
 * Benefits:
 * - Single source of truth for icon mappings
 * - Type-safe icon names
 * - Consistent icon sizing across the app
 * - Easy to add new icons
 * - Testable
 */

import { ReactNode, ComponentType } from 'react'
import {
  Minimize2,
  RefreshCw,
  Sparkles,
  Copy,
  HelpCircle,
  MessageCircle,
  FileText,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  ArrowRight,
  ArrowDown,
  ArrowUp,
  ArrowLeft,
  MousePointerClick,
  Check,
  ChevronDown,
  ChevronUp,
  CircleX,
  Ellipsis,
  Info,
  MessageSquare,
  MessageSquareOff,
  MessageSquarePlus,
  MessagesSquare,
  SquareMousePointer,
  X,
  Lightbulb,
  MessageCircleQuestionMark,
  Pencil,
  SquareTerminal,
  MessageSquareText,
  Globe,
  Plus,
  Minus,
  Eraser,
  Trash2,
  History,
  Search,
  CodeXml,
  ExternalLink,
  ChartNetwork,
  TextSelect,
  Monitor,
  Smartphone,
  Tablet,
  Scissors,
  ClipboardPaste,
  Trash,
  FileCode,
  SquarePen,
  FilePlus,
  FolderPlus,
  FileInput,
  FolderOpen,
  LucideProps
} from 'lucide-react'

/**
 * Default icon props for consistent sizing
 */
export const DEFAULT_ICON_PROPS = {
  size: 14,
  strokeWidth: 2
} as const

/**
 * Large icon props for buttons and headers
 */
export const LARGE_ICON_PROPS = {
  size: 18,
  strokeWidth: 2
} as const

/**
 * Supported icon names
 */
export type IconName =
  | 'minimize2'
  | 'refresh'
  | 'copy'
  | 'help-circle'
  | 'message-circle'
  | 'file-text'
  | 'alert-circle'
  | 'alert-triangle'
  | 'check-circle'
  | 'arrow-right'
  | 'arrow-down'
  | 'arrow-up'
  | 'arrow-left'
  | 'mouse-pointer-click'
  // HTML Preview comments (docs/design-system/system/components/icon/index.html,
  // "Proposed for HTML preview comments"): the toolbar tools and the comment
  // window's chrome.
  | 'check'
  | 'chevron-down'
  | 'chevron-up'
  | 'circle-x'
  | 'ellipsis'
  | 'info'
  | 'message-square'
  | 'message-square-off'
  | 'message-square-plus'
  | 'messages-square'
  // Select mode's toggle in all three tabs (#507, plan D22).
  | 'square-mouse-pointer'
  | 'x'
  // Select mode UAT (#530, owner-approved icon set): the shared Select menu
  // (Explain, Ask, Change, Prompt, Add comment, thread), the new-tab button and
  // the browser's second toolbar row.
  | 'lightbulb'
  | 'message-circle-question-mark'
  | 'pencil'
  | 'square-terminal'
  | 'message-square-text'
  | 'globe'
  | 'plus'
  | 'minus'
  | 'eraser'
  | 'trash-2'
  | 'history'
  | 'search'
  | 'code-xml'
  | 'external-link'
  // The Markdown preview's and the editor's own Visualize item, and the basic
  // preview menu's Select all, as the #530 design draws them (#menu-md, #md-outside).
  | 'chart-network'
  | 'text-select'
  // Menus drawn over a live page in the menu layer (#530 slice 12, D14) carry
  // icon names, never markup: the browser's Page width presets and the project
  // tree's menu, which can open over a browser tab.
  | 'monitor'
  | 'smartphone'
  | 'tablet'
  | 'scissors'
  | 'clipboard-paste'
  | 'trash'
  | 'file-code'
  | 'square-pen'
  | 'file-plus'
  | 'folder-plus'
  | 'file-input'
  | 'folder-open'

/**
 * Icon registry mapping names to Lucide components
 */
const ICON_REGISTRY: Record<IconName, ComponentType<LucideProps>> = {
  'minimize2': Minimize2,
  'refresh': RefreshCw,
  'copy': Copy,
  'help-circle': HelpCircle,
  'message-circle': MessageCircle,
  'file-text': FileText,
  'alert-circle': AlertCircle,
  'alert-triangle': AlertTriangle,
  'check-circle': CheckCircle,
  'arrow-right': ArrowRight,
  'arrow-down': ArrowDown,
  'arrow-up': ArrowUp,
  'arrow-left': ArrowLeft,
  'mouse-pointer-click': MousePointerClick,
  'check': Check,
  'chevron-down': ChevronDown,
  'chevron-up': ChevronUp,
  'circle-x': CircleX,
  'ellipsis': Ellipsis,
  'info': Info,
  'message-square': MessageSquare,
  'message-square-off': MessageSquareOff,
  'message-square-plus': MessageSquarePlus,
  'messages-square': MessagesSquare,
  'square-mouse-pointer': SquareMousePointer,
  'x': X,
  'lightbulb': Lightbulb,
  'message-circle-question-mark': MessageCircleQuestionMark,
  'pencil': Pencil,
  'square-terminal': SquareTerminal,
  'message-square-text': MessageSquareText,
  'globe': Globe,
  'plus': Plus,
  'minus': Minus,
  'eraser': Eraser,
  'trash-2': Trash2,
  'history': History,
  'search': Search,
  'code-xml': CodeXml,
  'external-link': ExternalLink,
  'chart-network': ChartNetwork,
  'text-select': TextSelect,
  'monitor': Monitor,
  'smartphone': Smartphone,
  'tablet': Tablet,
  'scissors': Scissors,
  'clipboard-paste': ClipboardPaste,
  'trash': Trash,
  'file-code': FileCode,
  'square-pen': SquarePen,
  'file-plus': FilePlus,
  'folder-plus': FolderPlus,
  'file-input': FileInput,
  'folder-open': FolderOpen
}

/**
 * Default fallback icon when unknown name is provided
 */
const FALLBACK_ICON = Sparkles

/**
 * Get a Lucide icon component by name
 *
 * @param name - Icon identifier string
 * @returns Lucide icon component (or fallback if not found)
 *
 * @example
 * const Icon = getIcon('lightbulb')
 * <Icon size={14} />
 */
export function getIcon(name: string): ComponentType<LucideProps> {
  return ICON_REGISTRY[name as IconName] ?? FALLBACK_ICON
}

/**
 * Check if an icon name is valid (exists in registry)
 *
 * @param name - Icon identifier to check
 * @returns true if icon exists in registry
 */
export function isValidIcon(name: string): name is IconName {
  return name in ICON_REGISTRY
}

/**
 * Get a rendered icon element with default props
 *
 * @param name - Icon identifier string
 * @param props - Optional additional props to merge
 * @returns Rendered icon ReactNode
 *
 * @example
 * // In JSX
 * {renderIcon('pencil')}
 *
 * // With custom props
 * {renderIcon('help-circle', { size: 18 })}
 */
export function renderIcon(
  name: string,
  props: Partial<LucideProps> = {}
): ReactNode {
  const Icon = getIcon(name)
  const mergedProps = { ...DEFAULT_ICON_PROPS, ...props }
  return <Icon {...mergedProps} />
}

/**
 * Get all registered icon names
 *
 * @returns Array of all supported icon names
 */
export function getAllIconNames(): IconName[] {
  return Object.keys(ICON_REGISTRY) as IconName[]
}
