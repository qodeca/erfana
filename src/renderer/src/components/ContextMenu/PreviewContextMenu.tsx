// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { ContextMenu, ContextMenuItem } from './ContextMenu'
import { joinSelectMenu, promptMenuItems } from '../Comments/overlay/selectMenuItems'
import { BlockPicture } from '../Comments/overlay/blockPicture'
import { useDialog } from '../Dialog'
import { fileLines, promptDialogWords, selectionName } from '../Dialog/dialogWords'
import type { PromptDialogConfig } from '../Dialog/types'
import { sendTextPromptFromDialog, sendTextPrompt, type DialogSendAnswer } from '../../services/prompts/guardedPromptSend'
import { promptDraftKey } from '../../stores/usePromptDraftStore'
import { getFilePanelId } from '../../utils/openFileInPanel'
import { getBasename } from '../../utils/fileUtils'
import type { SendPromptOutcome } from '../../../../shared/ipc/terminal-schema'
import { PROMPT_REGISTRY, getPromptsForArea } from '../../prompts/registry'
import { formatLineRange } from '../../prompts/helpers'
import { TEXT_INPUT_LIMITS } from '../../../../shared/constants'
import { TEST_IDS } from '../../constants/testids'
import type { PromptVariables, PromptConfig } from '../../prompts/types'
import type { PromptDialogResult } from '../Dialog/PromptDialog'
import { useTerminalPortalOptional } from '../../context/TerminalPortalContext'
import { scheduleScrollIfNeeded } from '../../utils/promptScrollScheduler.logic'
import { logger } from '../../utils/logger'
import { fileGateway } from '../../services/fileGateway'
import { headingTrailOf } from './previewHeadingTrail'

/**
 * Maps prompt IDs to their corresponding test IDs.
 * Used for automated UI testing to identify context menu items.
 */
const PROMPT_TEST_ID_MAP: Record<string, string> = {
  explain: TEST_IDS.CONTEXT_MENU_ITEM_EXPLAIN,
  modify: TEST_IDS.CONTEXT_MENU_ITEM_MODIFY,
  ask: TEST_IDS.CONTEXT_MENU_ITEM_ASK,
  visualize: TEST_IDS.CONTEXT_MENU_ITEM_VISUALIZE
}

interface PreviewContextMenuProps {
  x: number
  y: number
  selectedText: string
  filePath: string
  fullDocument: string
  startLine?: number
  endLine?: number
  onClose: () => void
  /** Items above the prompt items – Open thread and Add comment (`selectMenuItems.ts`). */
  leadingItems?: ContextMenuItem[]
  /** The menu's accessible name: what the menu is about (the kind noun, or "Selection"); there is no header (#530). */
  ariaLabel?: string
  /**
   * Says a sentence in the tab's polite region: after a send, "Sent {action}
   * to {terminal}" (plan D33). Nothing is said without it.
   */
  onAnnounce?: (text: string) => void
  /** The rendered block the menu is about: the prompt dialog's context box shows a clone of it (#530). */
  targetElement?: HTMLElement | null
  /** What the block is ("Paragraph", "Heading"): the context box's name. */
  targetName?: string
  /**
   * The words the user selected in the block, when they did – `selectedText`
   * falls back to the block's text. The prompts name them inside their
   * untrusted block (owner decision D6).
   */
  selection?: string
}

/** When a send finished, for the scroll-to-bottom wait (issue #52); kept out of the component body (react-hooks/purity). */
const sentAt = (): number => Date.now()

/** Without a polite region, a send's announcement goes nowhere. */
const SAY_NOTHING = (): void => {}


/**
 * Read specific lines from source markdown file
 * Returns the original markdown source (not rendered text from preview)
 * @param filePath - Path to the source file
 * @param startLine - Starting line number (1-indexed)
 * @param endLine - Ending line number (1-indexed, inclusive)
 * @returns Original source text or null if read fails
 */
async function readSourceLines(
  filePath: string,
  startLine: number,
  endLine: number
): Promise<string | null> {
  try {
    const content = await fileGateway.readFile({ filePath })
    const lines = content.split('\n')
    // Line numbers are 1-indexed in markdown AST, but arrays are 0-indexed
    const selectedLines = lines.slice(startLine - 1, endLine)
    return selectedLines.join('\n')
  } catch (error) {
    logger.error('Failed to read source lines from file:', error instanceof Error ? error : undefined)
    return null
  }
}

export function PreviewContextMenu({
  x,
  y,
  selectedText,
  filePath,
  fullDocument,
  startLine,
  endLine,
  onClose,
  leadingItems = [],
  ariaLabel,
  onAnnounce = SAY_NOTHING,
  targetElement = null,
  targetName,
  selection
}: PreviewContextMenuProps) {
  const { showPrompt } = useDialog()

  // Terminal portal context for scroll scheduling (issue #52)
  const terminalPortal = useTerminalPortalOptional()

  /** The source lines when there is a range (not the rendered text), else the selected text. */
  const sourceText = async (): Promise<string> => {
    if (startLine === undefined || endLine === undefined) return selectedText
    return (await readSourceLines(filePath, startLine, endLine)) ?? selectedText
  }

  /** The template's variables for one send. */
  const variablesFor = async (userInput?: string, diagramType?: string): Promise<PromptVariables> => {
    const lineRange = formatLineRange(startLine, endLine) || undefined
    const fileRef =
      startLine !== undefined && endLine !== undefined
        ? startLine === endLine
          ? `@${filePath}:${startLine}`
          : `@${filePath}:${startLine}-${endLine}`
        : undefined
    // Where the block is and what it is, for the prompt's untrusted block (D6); read at send time.
    const trail = targetElement === null ? null : headingTrailOf(targetElement)
    return {
      selectedText: await sourceText(),
      filePath,
      fullDocument,
      startLine,
      endLine,
      lineRange,
      fileRef,
      userInput,
      diagramType,
      elementTag: targetElement?.tagName.toLowerCase(),
      elementName: targetName,
      selectionText: selection?.trim() ? selection : undefined,
      headingTrail: trail?.trail,
      headingAnchor: trail?.anchor
    }
  }

  /** After a send that reached the terminal: scroll it to the bottom unless the user scrolled (issue #52). */
  const afterSend = (outcome: SendPromptOutcome): void => {
    if ((outcome === 'sent' || outcome === 'pastedEnterFailed') && terminalPortal?.lastUserScrollTsRef) {
      scheduleScrollIfNeeded({
        completionTs: sentAt(),
        terminalPortal: {
          terminalControls: terminalPortal.terminalControls,
          isTerminalReady: terminalPortal.isTerminalReady
        },
        lastUserScrollTsRef: terminalPortal.lastUserScrollTsRef,
        delayMs: 1000
      })
    }
  }

  /** The dialog's send: the instruction (and the diagram type) to the terminal; a refusal stays in the dialog. */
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
    const { outcome, answer } = await sendTextPromptFromDialog({
      promptId: config.id,
      variables: await variablesFor(userInput, diagramType),
      announce: onAnnounce
    })
    afterSend(outcome)
    return answer
  }

  /** The dialog of a prompt that needs words: the action's title and icon, the block, the draft. */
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
      context: {
        picture: targetElement === null ? null : { kind: 'node', node: <BlockPicture source={targetElement} /> },
        name: targetName ?? selectionName(selectedText),
        place: fileLines(getBasename(filePath), startLine, endLine),
        sendsToTerminal: true
      },
      draftKey: promptDraftKey(getFilePanelId(filePath), `${startLine ?? ''}-${endLine ?? ''}`, config.id),
      send: sendFromDialog(config)
    }
  }

  const handleAction = async (promptId: string) => {
    const config = PROMPT_REGISTRY[promptId]
    if (!config) {
      logger.error(`Prompt not found: ${promptId}`)
      return
    }
    if (config.requiresInput) {
      // The menu closes first; the dialog sends itself, so its answer needs no handling here.
      onClose()
      await showPrompt(dialogConfig(config))
      return
    }
    // #530 slice 4: the most recently focused terminal; main guards, pastes and presses Enter, no panel
    // switch before it; a bare shell or no terminal is an error toast (T1, T2), and nothing is written.
    const { outcome } = await sendTextPrompt({ promptId: config.id, variables: await variablesFor(), announce: onAnnounce })
    afterSend(outcome)
    onClose()
  }

  // A right-click with nothing selected still opens the menu (#463): every
  // item shows, disabled, so the commands stay discoverable. A block with a
  // source line range – an image, a rule, a Mermaid diagram – sends its source
  // lines, so its prompts are enabled even with no text of its own (#509 D19).
  const hasText = selectedText.trim().length > 0
  const hasLines = startLine !== undefined && endLine !== undefined

  // The Select menu (#530 § The shared Select menu): the comment items, a separator, then the
  // markdown-preview prompts in template order – Explain, Ask, Change, Prompt, then Visualize. No Copy:
  // outside Select mode the preview's basic menu has it.
  const items: ContextMenuItem[] = joinSelectMenu(
    leadingItems,
    promptMenuItems(
      getPromptsForArea('markdown-preview', 'context-menu').map((prompt) => ({
        label: prompt.label,
        iconName: prompt.icon,
        action: () => handleAction(prompt.id),
        disabled: !hasText && !hasLines,
        testId: PROMPT_TEST_ID_MAP[prompt.id]
      }))
    )
  )

  return (
    <ContextMenu
      x={x}
      y={y}
      items={items}
      onClose={onClose}
      containerTestId={TEST_IDS.CONTEXT_MENU_PREVIEW}
      ariaLabel={ariaLabel}
    />
  )
}
