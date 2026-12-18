// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { useRef, useState, type ReactNode } from 'react'
import { BaseDialog } from './BaseDialog'
import { PromptDialogBody } from './PromptDialogBody'
import { ContextBox } from './ContextBox'
import { CONTEXT_BOX_TEST_ID, PROMPT_CLOSE_TEST_ID } from './dialogTestIds'
import { CLOSE_LABEL, CLOSE_WHILE_SENDING_REASON, SENDING_LABEL } from './dialogWords'
import { tooltipProps } from '../Tooltip/tooltipProps'
import { renderIcon } from '../../utils/iconRegistry'
import { useSendTarget } from '../../hooks/useSendTarget'
import { SEND_THREW_TEXT } from '../../services/prompts/sendWords'
import { usePromptDraftStore } from '../../stores/usePromptDraftStore'
import { logger } from '../../utils/logger'
import { TEST_IDS } from '../../constants/testids'
import type { PromptDialogConfig } from './types'

export type { PromptDialogResult } from './PromptDialogBody'

/** The icon a dialog shows when its config names none. */
const DEFAULT_ICON = 'message-square'

interface PromptDialogProps {
  config: PromptDialogConfig
  zIndex: number
  onSubmit: (value: string) => void
  onCancel: () => void
  /** Content above the field that a direct host draws (the browser's page note). */
  above?: ReactNode
}

/**
 * PromptDialog – the one prompt dialog (#530 slice 6; § Dialogs): centred and
 * modal on `BaseDialog`, in every tab.
 *
 * - **Header** – the comment dialog's (`CommentWindowHead`): the action's menu
 *   icon (`config.icon`) in the Dialog card's grey, the title – the action only
 *   ("Ask", "Change") – and the close (X) button, named "Close", last in the
 *   header; the field still takes focus first.
 * - **Context box** (`config.context`) – the selection's picture, name and
 *   place and, for a prompt, where Send goes ({@link useSendTarget}).
 * - **Draft** (`config.draftKey`) – the dialog opens on the kept text and keeps
 *   every edit in `usePromptDraftStore`; Esc and Cancel keep it, a send that
 *   went clears it.
 * - **Send** (`config.send`) – run by the dialog: a refusal stays in the dialog,
 *   under the field, with the words kept (#dialog-send-error); `null` closes it.
 * - Cmd/Ctrl+Enter sends, Esc closes, Tab stays inside (BaseDialog's trap).
 * - **While a send runs** Esc, Cancel and Close do nothing (QG-8 #4, as the
 *   browser's Select mode does): the prompt may already be in the terminal, so
 *   closing could not stop the send, only hide its answer. Cancel and Close are
 *   `aria-disabled` with the reason as their tooltip.
 * - Promise-based through `useDialog().showPrompt`, or rendered directly by a
 *   host that owns its lifetime (the browser's Select mode).
 *
 * @example
 * ```typescript
 * const { showPrompt } = useDialog()
 * const value = await showPrompt({ title: 'Ask', icon: 'message-circle-question-mark', inputLabel: 'Your question' })
 * ```
 */
export function PromptDialog({ config, zIndex, onSubmit, onCancel, above }: PromptDialogProps) {
  const { id, title, icon = DEFAULT_ICON, context, draftKey, send } = config

  // Generate unique IDs for ARIA attributes
  const titleId = `dialog-title-${id}`
  const messageId = `dialog-message-${id}`

  const target = useSendTarget(context?.sendsToTerminal === true)
  const draft = usePromptDraftStore(s => (draftKey === undefined ? undefined : (s.drafts.get(draftKey) ?? config.defaultValue ?? '')))
  const [busy, setBusy] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  // One send at a time, also within one render (two key presses in a row).
  const sending = useRef(false)
  // The field takes focus first: the header's close button comes before it in DOM order.
  const fieldRef = useRef<HTMLTextAreaElement | null>(null)

  const onTextChange = (text: string): void => {
    if (draftKey !== undefined) usePromptDraftStore.getState().set(draftKey, text)
    setSendError(null)
  }

  // Esc, Cancel and Close: nothing while a send runs (the ref, so a press in the same render as the submit counts).
  const cancel = (): void => {
    if (sending.current) return
    onCancel()
  }

  const finish = (value: string): void => {
    if (draftKey !== undefined) usePromptDraftStore.getState().clear(draftKey)
    onSubmit(value)
  }

  const handleSubmit = (value: string): void => {
    if (send === undefined) {
      finish(value)
      return
    }
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setSendError(null)
    send(value)
      .catch((error: unknown) => {
        logger.error('Prompt dialog send failed', error instanceof Error ? error : undefined)
        return { error: SEND_THREW_TEXT }
      })
      .then(answer => {
        sending.current = false
        setBusy(false)
        if (answer === null) finish(value)
        else if ('error' in answer) setSendError(answer.error)
        // Nothing was sent and the host closed the dialog: the text stays a draft.
        else onSubmit(value)
      })
  }

  const contextBox =
    context === undefined ? undefined : (
      <ContextBox picture={context.picture} name={context.name} place={context.place} target={target} testId={CONTEXT_BOX_TEST_ID} />
    )

  return (
    <BaseDialog
      isOpen={true}
      onClose={cancel}
      initialFocusRef={fieldRef}
      zIndex={zIndex}
      closeOnBackdrop={false}
      closeOnEscape={true}
      className="dialog-prompt"
      ariaLabelledBy={titleId}
      ariaDescribedBy={config.message ? messageId : undefined}
    >
      <div data-testid={TEST_IDS.DIALOG_PROMPT}>
        <div className="dialog-header-with-icon dialog-header-with-close">
          <div className="dialog-icon">
            {renderIcon(icon, { size: 20, strokeWidth: 2, 'aria-hidden': true })}
          </div>
          <h3 id={titleId} className="dialog-title" data-testid={TEST_IDS.DIALOG_TITLE}>{title}</h3>
          <button
            type="button"
            className="dialog-close-btn"
            aria-label={CLOSE_LABEL}
            onClick={busy ? undefined : cancel}
            aria-disabled={busy ? true : undefined}
            {...(busy ? tooltipProps(CLOSE_WHILE_SENDING_REASON) : {})}
            data-testid={PROMPT_CLOSE_TEST_ID}
          >
            {renderIcon('x', { size: 16, 'aria-hidden': true })}
          </button>
        </div>

        <PromptDialogBody
          config={busy ? { ...config, submitLabel: SENDING_LABEL } : config}
          messageId={messageId}
          onSubmit={handleSubmit}
          onCancel={cancel}
          {...(draft === undefined ? {} : { value: draft, onTextChange })}
          {...(draftKey === undefined && send !== undefined ? { onTextChange: () => setSendError(null) } : {})}
          context={contextBox}
          above={above}
          sendError={sendError}
          busy={busy}
          fieldRef={fieldRef}
        />
      </div>
    </BaseDialog>
  )
}
