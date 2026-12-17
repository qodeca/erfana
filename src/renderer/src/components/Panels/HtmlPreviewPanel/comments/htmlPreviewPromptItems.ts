// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML Preview's prompt items in the Select menu (#509; plan S8c, D18,
 * D25, D33): Explain, Ask…, Change… and Prompt…, from the `html-preview`
 * prompt area in template order.
 *
 * - **Explain** sends at once; the others ask for the instruction first in the
 *   shared, modal prompt dialog (`showPrompt`), as the Markdown Preview's do:
 *   the action's title and icon, a context box with main's thumbnail of the
 *   element (QG SEC-12), its kind and name as the page words it (#530) and line, the terminal Send goes to, and a
 *   draft per element (#530 slice 6). The dialog sends itself, so a refusal
 *   stays in it, under the field (#dialog-send-error).
 * - The variables are the page's file (main's project path), the element's
 *   line in it, its tag and name, the selected words, and the pick's prompt
 *   facts – its DOM path and an outer-HTML excerpt – which
 *   `executePromptTemplate` fences as untrusted page text before rendering.
 *   The facts are never shown in the menu or said in an announcement (M4).
 * - Every send goes through `sendTextPrompt` (`services/prompts/
 *   guardedPromptSend.ts`): main's guard, one bracketed paste to the most
 *   recently focused terminal, then Enter (#530 UAT 9, D33 retired); success
 *   says "Sent {action} to {terminal}" in the tab's polite region, a problem
 *   is a toast.
 * - A pick with no prompt facts (a frame the page could not describe) keeps
 *   the items, disabled, with their reason – the Menu card's described item.
 *
 * Whatever the end – sent, cancelled, refused, failed – `onDone` runs once,
 * so the layer can hand native focus back to the page (F9).
 *
 * @module HtmlPreviewPanel/comments/htmlPreviewPromptItems
 */
import { getPromptsForArea } from '../../../../prompts/registry'
import { tagOfDomPath } from '../../../../prompts/htmlPreviewCapture'
import type { PromptConfig, PromptVariables } from '../../../../prompts/types'
import { logger } from '../../../../utils/logger'
import { TEXT_INPUT_LIMITS } from '../../../../../../shared/constants'
import { TEST_IDS } from '../../../../constants/testids'
import type { PromptMenuEntry } from '../../../Comments/overlay/selectMenuItems'
import { sendTextPrompt, sendTextPromptFromDialog, type TextPromptRequest } from '../../../../services/prompts/guardedPromptSend'
import type { PromptDialogConfig } from '../../../Dialog/types'
import { fileLine, promptDialogWords } from '../../../Dialog/dialogWords'
import { promptDraftKey } from '../../../../stores/usePromptDraftStore'
import { getBasename } from '../../../../utils/fileUtils'
import { elementLabel } from '../../../Comments/commentFormat'
import type { ElementDraft } from '../../../Comments/commentWindowTypes'

/** The prompt area whose items the HTML Preview's Select menu shows. */
export const HTML_PREVIEW_PROMPT_AREA = 'html-preview'

/** Why the prompt items are disabled for a pick the page could not describe. */
export const PROMPTS_UNAVAILABLE_REASON = "Erfana can't describe this element to an agent."

/** What the prompt items need from the tab. */
export interface HtmlPreviewPromptContext {
  /** The Select menu's pick: its file and prompt facts. */
  readonly menu: ElementDraft
  /** The shared prompt dialog (`useDialog().showPrompt`); absent, the items that need input are disabled. */
  readonly showPrompt?: (config: Omit<PromptDialogConfig, 'id'>) => Promise<string | null>
  /** Says a sentence in the tab's polite region. */
  readonly announce: (text: string) => void
  /** The prompt dialog opened (`true`) or closed (`false`): the label over the still follows it. */
  readonly onDialog?: (open: boolean) => void
  /** The flow ended, however: focus goes back to the page. */
  readonly onDone: () => void
  /** The send; the real one by default (tests inject). */
  readonly send?: (request: TextPromptRequest) => Promise<unknown>
  /** The dialog's send, whose refusal stays in the dialog; the real one by default (tests inject). */
  readonly sendFromDialog?: typeof sendTextPromptFromDialog
}

/** The words a selection pick chose, as main found them in the file; `undefined` without a selection or words. */
function selectedWords(menu: ElementDraft): string | undefined {
  if (menu.selection !== true || menu.words === undefined) return undefined
  const words = menu.words.text.slice(menu.words.start, menu.words.end)
  return words.trim() === '' ? undefined : words
}

/** The variables of one pick, or `null` when the page gave no DOM path. */
export function htmlPreviewPromptVariables(menu: ElementDraft, userInput?: string): PromptVariables | null {
  const facts = menu.promptFacts
  if (facts === undefined) return null
  const target = menu.target
  const elementTag = tagOfDomPath(facts.domPath)
  const selectionText = selectedWords(menu)
  // The page is described by its facts, its file line and the selected words; `executePromptTemplate`
  // fences all of it as untrusted text (D6). `selectedText` and `fullDocument` stay empty.
  return {
    selectedText: '',
    fullDocument: '',
    filePath: menu.filePath,
    domPath: facts.domPath,
    ...(facts.outerHtml === '' ? {} : { outerHtmlExcerpt: facts.outerHtml }),
    ...(target === undefined ? {} : { startLine: target.line, sourceTag: target.tag }),
    ...(target?.runtime === undefined ? {} : { runtimeTag: target.runtime.tag }),
    ...(elementTag === undefined ? {} : { elementTag }),
    ...(menu.label === undefined ? {} : { elementName: menu.label }),
    ...(selectionText === undefined ? {} : { selectionText }),
    ...(userInput === undefined ? {} : { userInput })
  }
}

/** The dialog of a prompt that needs words, sending itself to the terminal. */
export function htmlPreviewDialogConfig(prompt: PromptConfig, ctx: HtmlPreviewPromptContext): Omit<PromptDialogConfig, 'id'> {
  const { menu } = ctx
  const words = promptDialogWords(prompt)
  // The page's kind and name, `Button “Dark mode”` (#530 #dialog-change); without it, the code or the file.
  const name = menu.label ?? (menu.target === undefined ? menu.displayPath : elementLabel(menu.target))
  return {
    title: words.title,
    icon: words.icon,
    message: '',
    inputLabel: words.fieldLabel,
    inputPlaceholder: '',
    minLength: 1,
    maxLength: TEXT_INPUT_LIMITS.MAX_LENGTH,
    submitLabel: words.submitLabel,
    hint: words.hint,
    emptyError: words.emptyError,
    context: {
      // Main's thumbnail already shows the outline: the preload paints it before the pick is sent.
      picture: menu.thumbnail === undefined ? null : { kind: 'image', src: menu.thumbnail },
      name,
      place: fileLine(getBasename(menu.displayPath), menu.target?.line),
      sendsToTerminal: true
    },
    draftKey: promptDraftKey(menu.panelId, menu.promptFacts?.domPath ?? '', prompt.id),
    send: async value => {
      const variables = htmlPreviewPromptVariables(menu, value)
      if (variables === null) return null
      const { answer } = await (ctx.sendFromDialog ?? sendTextPromptFromDialog)({ promptId: prompt.id, variables, announce: ctx.announce })
      return answer
    }
  }
}

/** The dialog of a prompt that needs words; it sends itself, so nothing is left to do after it closes. */
async function runDialog(prompt: PromptConfig, ctx: HtmlPreviewPromptContext): Promise<void> {
  if (ctx.showPrompt === undefined) return
  ctx.onDialog?.(true)
  try {
    await ctx.showPrompt(htmlPreviewDialogConfig(prompt, ctx))
  } finally {
    ctx.onDialog?.(false)
  }
}

/** One prompt, from its item to its end. */
async function runPrompt(prompt: PromptConfig, ctx: HtmlPreviewPromptContext): Promise<void> {
  try {
    if (prompt.requiresInput === true) {
      await runDialog(prompt, ctx)
      return
    }
    const variables = htmlPreviewPromptVariables(ctx.menu)
    if (variables === null) return
    await (ctx.send ?? sendTextPrompt)({ promptId: prompt.id, variables, announce: ctx.announce })
  } finally {
    ctx.onDone()
  }
}

/**
 * The Select menu's prompt items for one pick.
 *
 * @param ctx - {@link HtmlPreviewPromptContext}
 * @returns Explain, Ask…, Change…, Prompt…, in template order.
 */
export function htmlPreviewPromptItems(ctx: HtmlPreviewPromptContext): PromptMenuEntry[] {
  const described = ctx.menu.promptFacts !== undefined
  return getPromptsForArea(HTML_PREVIEW_PROMPT_AREA).map(prompt => {
    const needsDialog = prompt.requiresInput === true && ctx.showPrompt === undefined
    const disabled = !described || needsDialog
    return {
      label: prompt.label,
      // The icon's registry name; the layer draws it (one renderer of registry icons per menu).
      iconName: prompt.icon,
      testId: `${TEST_IDS.COMMENT_MENU_PROMPT}-${prompt.id}`,
      disabled,
      ...(described ? {} : { reason: PROMPTS_UNAVAILABLE_REASON }),
      // The send reports its own failures (a toast); anything that still escapes is logged, never the page's facts.
      action: () =>
        void runPrompt(prompt, ctx).catch((error: unknown) => {
          logger.error('HTML preview prompt failed', error instanceof Error ? error : new Error(String(error)), { promptId: prompt.id })
        })
    }
  })
}

