// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { ContextMenu, ContextMenuItem } from './ContextMenu'
import { clipboardMenuItems } from './clipboardMenuItems'
import { useDialog } from '../Dialog'
import { executePromptTemplate, type PromptResult } from '../../utils/panelUtils'
import { dialogAnswerOf, outcomeOf, type DialogSendAnswer } from '../../services/prompts/guardedPromptSend'
import { fileLines, promptDialogWords, selectionName } from '../Dialog/dialogWords'
import type { PromptDialogConfig } from '../Dialog/types'
import { promptDraftKey } from '../../stores/usePromptDraftStore'
import { getFilePanelId } from '../../utils/openFileInPanel'
import { getBasename } from '../../utils/fileUtils'
import { ERROR_MESSAGES } from '../../../../shared/errors'
import { SEND_THREW_TEXT } from '../../services/prompts/sendWords'
import { PROMPT_REGISTRY, getPromptsForArea } from '../../prompts/registry'
import { formatLineRange } from '../../prompts/helpers'
import { validateVariables } from '../../prompts/validation'
import { menuIcon } from './menuIcons'
import { TEXT_INPUT_LIMITS } from '../../../../shared/constants'
import { TEST_IDS } from '../../constants/testids'
import type { PromptVariables, PromptConfig } from '../../prompts/types'
import type { PromptDialogResult } from '../Dialog/PromptDialog'
import { useTerminalPortalOptional } from '../../context/TerminalPortalContext'
import { scheduleScrollIfNeeded } from '../../utils/promptScrollScheduler.logic'
import { logger } from '../../utils/logger'

/**
 * Maps prompt IDs to their corresponding test IDs.
 * Used for automated UI testing to identify context menu items.
 */
const PROMPT_TEST_ID_MAP: Record<string, string> = {
  'editor-explain': TEST_IDS.CONTEXT_MENU_ITEM_EXPLAIN,
  'editor-modify': TEST_IDS.CONTEXT_MENU_ITEM_MODIFY,
  'editor-ask': TEST_IDS.CONTEXT_MENU_ITEM_ASK
}

/**
 * Props for the EditorContextMenu component.
 */
interface EditorContextMenuProps {
  /** X coordinate for menu positioning */
  x: number
  /** Y coordinate for menu positioning */
  y: number
  /** Currently selected text in the editor */
  selectedText: string
  /** Path to the file being edited */
  filePath: string
  /** Full content of the document */
  fullDocument: string
  /** Starting line number of selection (1-indexed) */
  startLine: number
  /** Ending line number of selection (1-indexed, inclusive) */
  endLine: number
  /** Callback invoked when menu should close */
  onClose: () => void
  /** Callback to copy selection (writes the live selection to the clipboard) */
  onCopy?: () => void
  /** Callback to cut selection (copies to clipboard and deletes from editor) */
  onCut?: () => void
  /** Callback to paste from clipboard (inserts at current cursor/selection) */
  onPaste?: () => void
  /** Callback to delete the selection (the Delete key's edit; clipboard untouched) */
  onDelete?: () => void
}

/**
 * Context menu for the Monaco code editor.
 *
 * Displays prompt actions from the registry filtered for 'code-editor' area
 * and a copy selection action. Supports prompts that require user input
 * via dialog and executes prompt templates to terminal.
 *
 * @param props - Component props
 * @returns Rendered context menu
 *
 * @example
 * ```tsx
 * <EditorContextMenu
 *   x={100}
 *   y={200}
 *   selectedText="const foo = 'bar'"
 *   filePath="/path/to/file.md"
 *   fullDocument="# Full document content..."
 *   startLine={5}
 *   endLine={10}
 *   onClose={() => setMenuVisible(false)}
 * />
 * ```
 */
export function EditorContextMenu({
  x,
  y,
  selectedText,
  filePath,
  fullDocument,
  startLine,
  endLine,
  onClose,
  onCopy,
  onCut,
  onPaste,
  onDelete
}: EditorContextMenuProps) {
  // Unified dialog system for prompts requiring user input
  const { showPrompt } = useDialog()

  // Terminal portal context for scroll scheduling (issue #52)
  const terminalPortal = useTerminalPortalOptional()

  /** The template's variables for one send. */
  const variablesFor = (userInput?: string, diagramType?: string): PromptVariables => ({
    selectedText,
    filePath,
    fullDocument,
    startLine,
    endLine,
    // e.g. "5-10" or "5"
    lineRange: formatLineRange(startLine, endLine) || undefined,
    // e.g. "@/path/to/file.md:5-10"
    fileRef: startLine === endLine ? `@${filePath}:${startLine}` : `@${filePath}:${startLine}-${endLine}`,
    userInput,
    diagramType
  })

  /** After a send that reached the terminal: scroll it to the bottom unless the user scrolled (issue #52). */
  const afterSend = (result: PromptResult): void => {
    if (result.success && result.completionTs && terminalPortal?.lastUserScrollTsRef) {
      scheduleScrollIfNeeded({
        completionTs: result.completionTs,
        terminalPortal: {
          terminalControls: terminalPortal.terminalControls,
          isTerminalReady: terminalPortal.isTerminalReady
        },
        lastUserScrollTsRef: terminalPortal.lastUserScrollTsRef,
        delayMs: 1000
      })
    }
  }

  /** The dialog's send (#530 slice 6): a refusal or a failure stays in the dialog, under the field. */
  const sendFromDialog = (config: PromptConfig) => async (value: string): Promise<DialogSendAnswer> => {
    let userInput: string | undefined = value
    let diagramType: string | undefined
    if (config.dropdownOptions && config.dropdownOptions.length > 0) {
      // The dialog answers JSON when a dropdown is present; fail fast on anything else.
      try {
        const parsed = JSON.parse(value) as PromptDialogResult
        userInput = parsed.text || undefined
        diagramType = parsed.dropdown
      } catch (error) {
        logger.error('Failed to parse dropdown result as JSON - aborting prompt execution', error instanceof Error ? error : undefined)
        return null
      }
    }
    const variables = variablesFor(userInput, diagramType)
    const validation = validateVariables(config.id, variables)
    if (!validation.valid) {
      logger.error(validation.errorMessage ?? 'Prompt validation failed')
      return { error: validation.errorMessage ?? 'This prompt cannot be sent.' }
    }
    try {
      const result = await executePromptTemplate(config.id, variables, { showToast: false })
      afterSend(result)
      return dialogAnswerOf(outcomeOf(result), result.error === undefined ? undefined : ERROR_MESSAGES[result.error.code])
    } catch (error) {
      logger.error('Failed to execute prompt:', error instanceof Error ? error : undefined)
      return { error: SEND_THREW_TEXT }
    }
  }

  /** The dialog of a prompt that needs words: the action's title and icon, the selection, the draft. */
  const dialogConfig = (config: PromptConfig): Omit<PromptDialogConfig, 'id'> => {
    const words = promptDialogWords(config)
    const optional = config.textareaOptional === true
    return {
      title: words.title,
      icon: words.icon,
      message: '',
      inputLabel: words.fieldLabel,
      inputPlaceholder: config.inputPlaceholder ?? '',
      minLength: 1,
      maxLength: TEXT_INPUT_LIMITS.MAX_LENGTH,
      submitLabel: words.submitLabel,
      hint: words.hint,
      ...(optional ? {} : { emptyError: words.emptyError }),
      dropdownOptions: config.dropdownOptions,
      dropdownLabel: config.dropdownLabel,
      defaultDropdownValue: config.defaultDropdownValue,
      textareaOptional: config.textareaOptional,
      // No picture in the editor: the selected words name it, the file and lines place it (#530 T17).
      context: {
        picture: null,
        name: selectionName(selectedText),
        place: fileLines(getBasename(filePath), startLine, endLine),
        sendsToTerminal: true
      },
      draftKey: promptDraftKey(getFilePanelId(filePath), `${startLine}-${endLine}`, config.id),
      send: sendFromDialog(config)
    }
  }

  /**
   * Handles action selection from the context menu: a prompt that needs words
   * opens the dialog, which sends itself; the others send at once.
   *
   * @param promptId - ID of the prompt to execute
   */
  const handleAction = async (promptId: string) => {
    const config = PROMPT_REGISTRY[promptId]
    if (!config) {
      logger.error(`Prompt not found: ${promptId}`)
      return
    }
    if (config.requiresInput) {
      // Close context menu first to prevent UI overlap
      onClose()
      await showPrompt(dialogConfig(config))
      return
    }
    const variables = variablesFor()
    const validation = validateVariables(config.id, variables)
    if (!validation.valid) {
      logger.error(validation.errorMessage ?? 'Prompt validation failed')
      onClose()
      return
    }
    afterSend(await executePromptTemplate(config.id, variables))
    onClose()
  }

  /*
   * Cut, Copy, Paste and Delete only trigger the action; the menu closes itself.
   * The real work – reading the LIVE selection, the write-guards-delete
   * invariant of cut, the read-only and empty guards – lives in the shared pure
   * commands of `monacoClipboardCommands.ts` (via `useEditorContextMenu`), so
   * the menu path and the keybinding path cannot diverge.
   */
  // Check if there's a meaningful selection (for disabling selection-dependent items)
  const hasSelection = selectedText.trim().length > 0

  // The editing actions first, then the `code-editor` prompts in the order every menu with prompt actions uses
  // (#530, design #menu-editor): Explain, Ask, Change, Prompt, Visualize, each with its template's icon.
  const items: ContextMenuItem[] = [
    ...clipboardMenuItems([
      // Cut, Copy and Delete need a selection; Paste is always enabled
      { action: 'cut', run: () => onCut?.(), disabled: !hasSelection, testId: TEST_IDS.CONTEXT_MENU_ITEM_CUT },
      { action: 'copy', run: () => onCopy?.(), disabled: !hasSelection, testId: TEST_IDS.CONTEXT_MENU_ITEM_COPY },
      { action: 'paste', run: () => onPaste?.(), testId: TEST_IDS.CONTEXT_MENU_ITEM_PASTE },
      { action: 'delete', run: () => onDelete?.(), disabled: !hasSelection }
    ]),
    { separator: true } as ContextMenuItem,
    ...getPromptsForArea('code-editor', 'context-menu').map((prompt) => ({
      label: prompt.label,
      icon: menuIcon(prompt.icon),
      action: () => handleAction(prompt.id),
      disabled: !hasSelection, // AI prompts require selection
      testId: PROMPT_TEST_ID_MAP[prompt.id]
    }))
  ]

  return (
    <ContextMenu
      x={x}
      y={y}
      items={items}
      onClose={onClose}
      containerTestId={TEST_IDS.CONTEXT_MENU_EDITOR}
    />
  )
}
