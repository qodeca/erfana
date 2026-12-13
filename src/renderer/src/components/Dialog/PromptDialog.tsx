// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { MessageSquare } from 'lucide-react'
import { BaseDialog } from './BaseDialog'
import { PromptDialogBody } from './PromptDialogBody'
import { TEST_IDS } from '../../constants/testids'
import type { PromptDialogConfig } from './types'

export type { PromptDialogResult } from './PromptDialogBody'

interface PromptDialogProps {
  config: PromptDialogConfig
  zIndex: number
  onSubmit: (value: string) => void
  onCancel: () => void
}

/**
 * PromptDialog - Input dialog with validation
 *
 * Features:
 * - MessageSquare icon for all text input prompts
 * - Text input with validation
 * - Character count
 * - Min/max length enforcement
 * - Custom validation function
 * - Selected text preview (for AI prompts)
 * - Keyboard shortcuts (Cmd/Ctrl+Enter to submit, Esc to cancel)
 * - Body shared with the browser's non-modal host: {@link PromptDialogBody}
 * - Auto-focus input
 * - Promise-based API via useDialog()
 *
 * @example
 * ```typescript
 * const { showPrompt } = useDialog()
 * const value = await showPrompt({
 *   title: 'Enter Name',
 *   message: 'Please enter your name',
 *   inputPlaceholder: 'John Doe',
 *   validation: (v) => v.length >= 3 || 'Minimum 3 characters'
 * })
 * if (value) console.log(value)
 * ```
 */
export function PromptDialog({ config, zIndex, onSubmit, onCancel }: PromptDialogProps) {
  const { id, title } = config

  // Generate unique IDs for ARIA attributes
  const titleId = `dialog-title-${id}`
  const messageId = `dialog-message-${id}`

  return (
    <BaseDialog
      isOpen={true}
      onClose={onCancel}
      zIndex={zIndex}
      closeOnBackdrop={false}
      closeOnEscape={true}
      className="dialog-prompt"
      ariaLabelledBy={titleId}
      ariaDescribedBy={messageId}
    >
      <div data-testid={TEST_IDS.DIALOG_PROMPT}>
        <div className="dialog-header-with-icon">
          <div className="dialog-icon">
            <MessageSquare size={20} strokeWidth={2} />
          </div>
          <h3 id={titleId} className="dialog-title" data-testid={TEST_IDS.DIALOG_TITLE}>{title}</h3>
        </div>

        <PromptDialogBody config={config} messageId={messageId} onSubmit={onSubmit} onCancel={onCancel} />
      </div>
    </BaseDialog>
  )
}
