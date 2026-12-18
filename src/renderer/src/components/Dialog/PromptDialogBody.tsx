// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The body of the one prompt and comment dialog (#530 slice 6; § Dialogs) –
 * hosted by `PromptDialog` on `BaseDialog` (centred, modal) in every tab:
 *
 * - the context box under the title (`context`), anything above the field
 *   (`above` – the thread list, a page note), the optional dropdown and the
 *   selected-text preview of a generic prompt;
 * - the field (`DialogField`): label, error under it (Form controls card),
 *   helper line and counter in its foot;
 * - the footer: the hint and any `leadingActions` at its start, then Cancel,
 *   then the action's verb (Send, Comment, Reply).
 *
 * Errors: a blank submit shows `emptyError` under the field; a send the host
 * ran and that was refused shows `sendError` there too, as an alert, with the
 * words kept (#dialog-send-error). Typing clears the field's own error.
 *
 * Keys on the field: Cmd/Ctrl+Enter submits, Esc cancels, and neither acts
 * while an input method composes. Esc outside the field reaches the host
 * through the overlay stack. The body never adds a document listener.
 *
 * Controlled or not: with `value` the text lives outside (`onTextChange`), so
 * a draft survives the dialog closing.
 */
import { useState, useRef, useEffect, useCallback, useId, useMemo } from 'react'
import type { ReactNode } from 'react'
import { TextareaContextMenu } from '../ContextMenu/TextareaContextMenu'
import { isKeyboardMenuEcho, openMenuFromKey } from '../ContextMenu/contextMenuKey'
import { validateTextInput } from '../../utils/textInputValidation'
import { useTextareaClipboard } from '../../hooks/useTextareaClipboard'
import { TEXT_INPUT_LIMITS } from '../../../../shared/constants'
import { TEST_IDS } from '../../constants/testids'
import { DialogField } from './DialogField'
import { CLOSE_WHILE_SENDING_REASON, dialogHint } from './dialogWords'
import { tooltipProps } from '../Tooltip/tooltipProps'
import type { PromptDialogConfig } from './types'

/**
 * Composite result returned when dropdown is present
 * Allows PreviewContextMenu to extract both values
 */
export interface PromptDialogResult {
  /** User's text input (may be empty if textareaOptional) */
  text: string
  /** Selected dropdown value (only present when dropdown is configured) */
  dropdown?: string
}

/** What the body reads from a prompt config; the title, the icon and the send belong to the host. */
export type PromptDialogBodyConfig = Omit<PromptDialogConfig, 'title' | 'message' | 'onSubmit' | 'onCancel' | 'icon' | 'context' | 'draftKey' | 'send'> & {
  readonly message?: string
}

/** Props for {@link PromptDialogBody}. */
export interface PromptDialogBodyProps {
  readonly config: PromptDialogBodyConfig
  /** Id for the message element, so the host can point `aria-describedby` at it. */
  readonly messageId?: string
  /** Called with the trimmed text, or with a JSON {@link PromptDialogResult} when a dropdown is configured. */
  readonly onSubmit: (value: string) => void
  readonly onCancel: () => void
  /** Controlled text. With it the body keeps no text of its own: pass `onTextChange` too. */
  readonly value?: string
  readonly onTextChange?: (value: string) => void
  /** The context box, under the title. */
  readonly context?: ReactNode
  /** Content between the context box and the field (the thread's earlier comments, a page note). */
  readonly above?: ReactNode
  /** Buttons at the footer's start (Open in file, Resolve). */
  readonly leadingActions?: ReactNode
  /** A refused send's words: under the field, as an alert; the text stays. */
  readonly sendError?: string | null
  /**
   * A send is running: a further submit does nothing, the field is read-only,
   * and Cancel and Esc do nothing – Cancel is `aria-disabled`, its tooltip and
   * description say why (QG-8 #4).
   */
  readonly busy?: boolean
  /** The field's ref, for a host that names it as the dialog's initial focus (`BaseDialog.initialFocusRef`). */
  readonly fieldRef?: React.MutableRefObject<HTMLTextAreaElement | null>
}

/**
 * Max characters of selected text rendered in the preview. Longer selections are
 * truncated (still scrollable up to this limit) to avoid layout/perf issues.
 */
const SELECTED_TEXT_DISPLAY_MAX = 10000

/**
 * The shared prompt dialog body.
 *
 * @param props - {@link PromptDialogBodyProps}
 * @returns The body, header excluded
 */
export function PromptDialogBody({
  config,
  messageId,
  onSubmit,
  onCancel,
  value,
  onTextChange,
  context,
  above,
  leadingActions,
  sendError = null,
  busy = false,
  fieldRef
}: PromptDialogBodyProps): JSX.Element {
  const {
    id,
    message,
    selectedText,
    inputLabel = 'Your input:',
    inputPlaceholder = '',
    defaultValue = '',
    maxLength = TEXT_INPUT_LIMITS.MAX_LENGTH,
    minLength = TEXT_INPUT_LIMITS.MIN_LENGTH,
    validation,
    dropdownOptions,
    dropdownLabel,
    defaultDropdownValue,
    textareaOptional = false,
    submitLabel = 'Submit',
    hint = dialogHint('send'),
    emptyError,
    helper
  } = config

  const uid = useId().replace(/[^\w-]/g, '')
  const baseId = id ?? uid
  const fieldId = `dialog-input-${baseId}`

  // Determine initial dropdown value: use provided default, or first option if available
  const initialDropdownValue = defaultDropdownValue
    || (dropdownOptions && dropdownOptions.length > 0 ? dropdownOptions[0].value : '')

  const controlled = value !== undefined
  const [ownValue, setOwnValue] = useState(defaultValue)
  const inputValue = controlled ? value : ownValue
  const setInputValue = useCallback((next: string) => {
    if (!controlled) setOwnValue(next)
    onTextChange?.(next)
  }, [controlled, onTextChange])

  const [dropdownValue, setDropdownValue] = useState(initialDropdownValue)
  // Effective minimum length: 0 when textarea is optional, otherwise use configured minLength
  const effectiveMinLength = textareaOptional ? 0 : minLength
  const validate = useCallback(
    (text: string) =>
      validateTextInput(text, {
        minLength: effectiveMinLength,
        maxLength,
        warningThreshold: TEXT_INPUT_LIMITS.WARNING_THRESHOLD,
        customValidation: validation
      }),
    [effectiveMinLength, maxLength, validation]
  )
  // Seeded from the opening text in the initializer, not an effect:
  // DialogManager keys every dialog by its own id, so each open is a fresh
  // mount. After that the error is editable state (typing clears it).
  const [validationError, setValidationError] = useState<string | null>(() => {
    const initial = controlled ? value : defaultValue
    if (!initial || initial.trim().length === 0) return null
    const result = validate(initial)
    return result.canSubmit ? null : result.message
  })
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const [hasSelection, setHasSelection] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Whether this dialog has a dropdown configured
  const hasDropdown = dropdownOptions !== undefined && dropdownOptions.length > 0

  // Focus the field as the body opens, and hand it to a host that names it as the dialog's initial focus.
  useEffect(() => {
    if (fieldRef !== undefined) fieldRef.current = textareaRef.current
    textareaRef.current?.focus()
  }, [fieldRef])

  const validationResult = useMemo(() => validate(inputValue), [validate, inputValue])

  /** Whether `text` may be submitted; shows the field's error when not. */
  const validateInput = (text: string): boolean => {
    if (emptyError !== undefined && text.length === 0 && !textareaOptional) {
      setValidationError(emptyError)
      return false
    }
    const result = validate(text)
    setValidationError(result.canSubmit ? null : result.message)
    return result.canSubmit
  }

  const handleSubmit = (): void => {
    if (busy) return
    const trimmed = inputValue.trim()
    if (!validateInput(trimmed)) {
      textareaRef.current?.focus()
      return
    }
    // When dropdown is present, return JSON with both values
    // This allows PreviewContextMenu to extract dropdown and text separately
    if (hasDropdown) {
      const result: PromptDialogResult = { text: trimmed, dropdown: dropdownValue }
      onSubmit(JSON.stringify(result))
    } else {
      onSubmit(trimmed)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    // While an input method composes, Enter and Esc are the composition's.
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      // A held key's auto-repeat is not a second press.
      if (!e.repeat) handleSubmit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      // One Esc, one cancel: the overlay stack's listener does not see it again.
      e.stopPropagation()
      // While a send runs the dialog stays: the send cannot be taken back, only hidden.
      if (!busy) onCancel()
    }
  }

  const handleChange = (next: string): void => {
    setInputValue(next)
    if (validationError) setValidationError(null)
  }

  // Track selection changes for context menu state
  const handleSelect = useCallback(() => {
    if (textareaRef.current) {
      const { selectionStart, selectionEnd } = textareaRef.current
      setHasSelection(selectionStart !== selectionEnd)
    }
  }, [])

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    // The Windows Menu-key echo of a menu the keyboard already opened (#90).
    if (isKeyboardMenuEcho()) return
    setContextMenu({ x: e.clientX, y: e.clientY })
    handleSelect()
  }, [handleSelect])

  // Shift+F10 / the Menu key open the same menu under the field (#90).
  const handleMenuKey = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      openMenuFromKey(e, (anchor) => {
        setContextMenu(anchor)
        handleSelect()
      })
    },
    [handleSelect]
  )

  const handleCloseContextMenu = useCallback(() => {
    setContextMenu(null)
  }, [])

  // Clipboard operations via the central textClipboard service (issue #203).
  // maxLength reject stays a silent product rule (no toast); transport errors
  // are handled centrally by the service.
  const { handleCut, handleCopy, handlePaste, handleDelete } = useTextareaClipboard({
    textareaRef,
    value: inputValue,
    setValue: setInputValue,
    maxLength
  })

  // With an emptyError a blank field keeps the button pressable, so the
  // inline error is reachable by a click as well as by the keys.
  const blankWithError = emptyError !== undefined && inputValue.trim().length === 0
  const submitDisabled = !validationResult.canSubmit && !blankWithError
  const fieldError = validationError ?? sendError

  // Truncate very long selectedText to prevent performance issues.
  const displayText = selectedText && selectedText.length > SELECTED_TEXT_DISPLAY_MAX
    ? selectedText.substring(0, SELECTED_TEXT_DISPLAY_MAX) + '\n\n... (text truncated for performance)'
    : selectedText

  return (
    <>
      <div className="dialog-body">
        {context}

        {message && <p id={messageId} className="dialog-message" data-testid={TEST_IDS.DIALOG_PROMPT_MESSAGE}>{message}</p>}

        {above}

        {/* Selected text preview section */}
        {displayText && (
          <div
            className="dialog-selected-text"
            role="region"
            aria-label="Selected text preview"
          >
            <div className="dialog-selected-text-label" aria-hidden="true">
              Selected text:
            </div>
            {/* React automatically escapes displayText to prevent XSS */}
            <div className="dialog-selected-text-content">
              &quot;{displayText}&quot;
            </div>
          </div>
        )}

        {/* Dropdown section (when configured) */}
        {hasDropdown && (
          <div className="dialog-dropdown-section">
            <label
              htmlFor={`dialog-dropdown-${baseId}`}
              className="dialog-dropdown-label"
            >
              {dropdownLabel || 'Select an option:'}
            </label>
            <select
              id={`dialog-dropdown-${baseId}`}
              className="dialog-select"
              value={dropdownValue}
              onChange={(e) => setDropdownValue(e.target.value)}
              aria-label={dropdownLabel || 'Select an option'}
              data-testid={TEST_IDS.DIALOG_PROMPT_DROPDOWN}
            >
              {dropdownOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <DialogField
          id={fieldId}
          label={inputLabel}
          optional={textareaOptional}
          value={inputValue}
          onChange={handleChange}
          error={fieldError}
          // A field error is read as focus returns to the field; a send's answer is an alert.
          errorAlert={validationError === null && sendError !== null}
          helper={helper}
          maxLength={maxLength}
          placeholder={inputPlaceholder}
          readOnly={busy}
          textareaRef={textareaRef}
          onKeyDown={handleKeyDown}
          onKeyDownCapture={handleMenuKey}
          onContextMenu={handleContextMenu}
          onSelect={handleSelect}
          /* deviates: docs/design-system/system/components/menu/index.html — aria-haspopup
             only: ARIA does not allow aria-expanded on a textbox. See the
             card's Exceptions. */
          textareaAria={{ 'aria-haspopup': 'menu' }}
          testId={TEST_IDS.DIALOG_PROMPT_INPUT}
        />
      </div>

      <div className="dialog-actions">
        <div className="dialog-actions-left">
          {leadingActions}
          <span className="dialog-hint">{hint}</span>
        </div>
        <button
          type="button"
          className="dialog-btn dialog-btn-secondary"
          onClick={busy ? undefined : onCancel}
          // aria-disabled, not disabled: focus stays on it, and its tooltip says why.
          aria-disabled={busy ? true : undefined}
          {...(busy ? tooltipProps(CLOSE_WHILE_SENDING_REASON) : {})}
          data-testid={TEST_IDS.DIALOG_BTN_CANCEL}
        >
          Cancel
        </button>
        <button
          type="button"
          className="dialog-btn dialog-btn-primary"
          onClick={handleSubmit}
          disabled={submitDisabled}
          // aria-disabled, not disabled: a focused button that became
          // disabled would drop focus to <body> mid-send.
          aria-disabled={busy ? true : undefined}
          aria-busy={busy ? true : undefined}
          data-testid={TEST_IDS.DIALOG_BTN_CONFIRM}
        >
          {submitLabel}
        </button>
      </div>

      {/* Context menu for textarea clipboard operations */}
      {contextMenu && (
        <TextareaContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          hasSelection={hasSelection}
          onCut={handleCut}
          onCopy={handleCopy}
          onPaste={handlePaste}
          onDelete={handleDelete}
          onClose={handleCloseContextMenu}
        />
      )}
    </>
  )
}
