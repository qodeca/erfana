// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The body of the prompt dialog – message, banner slot, field, inline error
 * and buttons – shared by its two hosts (plan #507 D9):
 *
 * - `PromptDialog` (modal, through `showPrompt`; the previews) wraps it in
 *   `BaseDialog` and keeps today's uncontrolled behaviour.
 * - The browser's in-panel, non-modal host renders it controlled (`value` /
 *   `onTextChange`, so the draft lives outside and survives a remount), with
 *   a `banner`, `busy`, `submitLabel`, `emptyError` and, for a guard after
 *   a no-input action, `fieldless`.
 *
 * Keys on the field: Cmd/Ctrl+Enter submits, Esc cancels, and neither acts
 * while an input method composes. Esc outside the field is the host's: the
 * modal host gets it from the overlay stack, a non-modal host from its own
 * `onKeyDown`. The body never adds a document listener.
 */
import { useState, useRef, useEffect, useCallback, useId, useMemo } from 'react'
import type { ReactNode } from 'react'
import { TextareaContextMenu } from '../ContextMenu/TextareaContextMenu'
import { isKeyboardMenuEcho, openMenuFromKey } from '../ContextMenu/contextMenuKey'
import { CharacterCount } from '../shared'
import { validateTextInput } from '../../utils/textInputValidation'
import { formatShortcut } from '../../utils/shortcutLabel'
import { renderIcon } from '../../utils/iconRegistry'
import { useTextareaClipboard } from '../../hooks/useTextareaClipboard'
import { TEXT_INPUT_LIMITS } from '../../../../shared/constants'
import { TEST_IDS } from '../../constants/testids'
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

/** What the body reads from a prompt config; the title belongs to the host. */
export type PromptDialogBodyConfig = Omit<PromptDialogConfig, 'title' | 'message' | 'onSubmit' | 'onCancel'> & {
  readonly message?: string
}

/** Props for {@link PromptDialogBody}. */
export interface PromptDialogBodyProps {
  readonly config: PromptDialogBodyConfig
  /** Id for the message element, so the host can point `aria-describedby` at it. */
  readonly messageId?: string
  /**
   * Called with the trimmed text, or with a JSON {@link PromptDialogResult}
   * when a dropdown is configured; with `''` in the `fieldless` form.
   */
  readonly onSubmit: (value: string) => void
  readonly onCancel: () => void
  /** Controlled text. With it the body keeps no text of its own: pass `onTextChange` too. */
  readonly value?: string
  readonly onTextChange?: (value: string) => void
  /** Rendered between the message and the field (a guard, a "page reloaded" note). */
  readonly banner?: ReactNode
  /**
   * A primitive that names the banner when it must take focus (a guard).
   * Whenever it changes to a non-empty value, focus moves to the first
   * focusable control in the banner slot. Compared with `Object.is`, so never
   * pass an object: a new value each render would steal focus each render.
   */
  readonly bannerFocusKey?: string | null
  /** A send is running: a further submit does nothing and the field is read-only. */
  readonly busy?: boolean
  /** The primary button's words. Default "Submit". */
  readonly submitLabel?: string
  /**
   * The inline error for a blank submit. When given, the submit button stays
   * pressable on a blank field and a blank submit shows this error, tied to
   * the field by `aria-describedby`, instead of disabling the button.
   */
  readonly emptyError?: string
  /** Only the message, the banner and the buttons: no field, no count. */
  readonly fieldless?: boolean
}

/**
 * Max characters of selected text rendered in the preview. Longer selections are
 * truncated (still scrollable up to this limit) to avoid layout/perf issues.
 */
const SELECTED_TEXT_DISPLAY_MAX = 10000

/** What can take focus inside the banner slot. */
const BANNER_FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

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
  banner,
  bannerFocusKey,
  busy = false,
  submitLabel = 'Submit',
  emptyError,
  fieldless = false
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
    textareaOptional = false
  } = config

  const uid = useId().replace(/[^\w-]/g, '')
  const baseId = id ?? uid
  const fieldId = `dialog-input-${baseId}`
  const errorId = `dialog-error-${baseId}`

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
  // Seeded from the opening text in the initializer, not an effect:
  // DialogManager keys every dialog by its own id, so each open is a fresh
  // mount. After that the error is editable state (typing clears it).
  const [validationError, setValidationError] = useState<string | null>(() => {
    const initial = controlled ? value : defaultValue
    if (fieldless || !initial || initial.trim().length === 0) return null
    const result = validateTextInput(initial, {
      minLength: effectiveMinLength,
      maxLength,
      warningThreshold: TEXT_INPUT_LIMITS.WARNING_THRESHOLD,
      customValidation: validation
    })
    return result.canSubmit ? null : result.message
  })
  const [showTooltip, setShowTooltip] = useState(false)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const [hasSelection, setHasSelection] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const bannerRef = useRef<HTMLDivElement>(null)

  // Whether this dialog has a dropdown configured
  const hasDropdown = !fieldless && dropdownOptions !== undefined && dropdownOptions.length > 0

  // Focus the field as the body opens; the fieldless form starts on Cancel,
  // the choice that sends nothing.
  useEffect(() => {
    if (fieldless) cancelRef.current?.focus()
    else textareaRef.current?.focus()
  }, [fieldless])

  // A guard banner takes focus, so its action is one key away.
  useEffect(() => {
    if (!bannerFocusKey) return
    bannerRef.current?.querySelector<HTMLElement>(BANNER_FOCUSABLE)?.focus()
  }, [bannerFocusKey])

  // Memoized validation result using shared validation utility
  const validationResult = useMemo(() => {
    return validateTextInput(inputValue, {
      minLength: effectiveMinLength,
      maxLength,
      warningThreshold: TEXT_INPUT_LIMITS.WARNING_THRESHOLD,
      customValidation: validation
    })
  }, [inputValue, effectiveMinLength, maxLength, validation])

  // Validate input for submit - updates validation error state
  const validateInput = useCallback((text: string): boolean => {
    if (emptyError !== undefined && text.length === 0) {
      setValidationError(emptyError)
      return false
    }
    const result = validateTextInput(text, {
      minLength: effectiveMinLength,
      maxLength,
      warningThreshold: TEXT_INPUT_LIMITS.WARNING_THRESHOLD,
      customValidation: validation
    })

    if (!result.canSubmit) {
      setValidationError(result.message)
      return false
    }

    setValidationError(null)
    return true
  }, [emptyError, effectiveMinLength, maxLength, validation])

  const handleSubmit = () => {
    if (busy) return
    if (fieldless) {
      onSubmit('')
      return
    }
    const trimmed = inputValue.trim()
    if (!validateInput(trimmed)) {
      textareaRef.current?.focus()
      return
    }
    // When dropdown is present, return JSON with both values
    // This allows PreviewContextMenu to extract dropdown and text separately
    if (hasDropdown) {
      const result: PromptDialogResult = {
        text: trimmed,
        dropdown: dropdownValue
      }
      onSubmit(JSON.stringify(result))
    } else {
      // Backward compatibility: return plain text for non-dropdown prompts
      onSubmit(trimmed)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // While an input method composes, Enter and Esc are the composition's.
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      handleSubmit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      // A non-modal host also cancels on its own onKeyDown; one Esc, one cancel.
      e.stopPropagation()
      onCancel()
    }
  }

  // Validate on input change
  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputValue(e.target.value)

    // Clear validation error when user types
    if (validationError) {
      setValidationError(null)
    }
  }

  // Track selection changes for context menu state
  const handleSelect = useCallback(() => {
    if (textareaRef.current) {
      const { selectionStart, selectionEnd } = textareaRef.current
      setHasSelection(selectionStart !== selectionEnd)
    }
  }, [])

  // Context menu handlers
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

  // Use validation result for UI state
  const { charCount, canSubmit, state: validationState } = validationResult
  // With an emptyError a blank field keeps the button pressable, so the
  // inline error is reachable by a click as well as by the keys.
  const blankWithError = emptyError !== undefined && inputValue.trim().length === 0
  const submitDisabled = !fieldless && !canSubmit && !blankWithError

  // Truncate very long selectedText to prevent performance issues.
  const displayText = !fieldless && selectedText && selectedText.length > SELECTED_TEXT_DISPLAY_MAX
    ? selectedText.substring(0, SELECTED_TEXT_DISPLAY_MAX) + '\n\n... (text truncated for performance)'
    : fieldless ? undefined : selectedText

  return (
    <>
      <div className="dialog-body">
        {message && <p id={messageId} className="dialog-message" data-testid={TEST_IDS.DIALOG_PROMPT_MESSAGE}>{message}</p>}

        {banner !== undefined && banner !== null && (
          <div ref={bannerRef} className="dialog-banner-slot">
            {banner}
          </div>
        )}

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

        {!fieldless && (
          <div className="dialog-input-section">
            <label className="dialog-input-label" htmlFor={fieldId}>
              {inputLabel}
              {textareaOptional && (
                <span style={{ fontWeight: 'normal', color: 'var(--color-text-muted)' }}>
                  {' '}(optional)
                </span>
              )}
            </label>
            <textarea
              ref={textareaRef}
              id={fieldId}
              className="dialog-input"
              value={inputValue}
              readOnly={busy}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              onKeyDownCapture={handleMenuKey}
              onContextMenu={handleContextMenu}
              /* deviates: docs/design-system/system/components/menu/index.html — aria-haspopup
                 only: ARIA does not allow aria-expanded on a textbox. See the
                 card's Exceptions. */
              aria-haspopup="menu"
              aria-invalid={validationError ? true : undefined}
              aria-describedby={validationError ? errorId : undefined}
              onSelect={handleSelect}
              placeholder={inputPlaceholder}
              rows={6}
              maxLength={maxLength}
              data-testid={TEST_IDS.DIALOG_PROMPT_INPUT}
            />

            {/* Error message (blank, exceeds limit or custom validation) */}
            {validationError && (
              <div id={errorId} className="dialog-validation-error" role="alert">
                {validationError}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="dialog-actions">
        <div className="dialog-actions-left">
          {!fieldless && (
            <>
              {/* Info icon with tooltip - keyboard accessible */}
              <div className="dialog-info-wrapper">
                <button
                  type="button"
                  className="dialog-info-icon"
                  aria-label="View keyboard shortcuts"
                  onFocus={() => setShowTooltip(true)}
                  onBlur={() => setShowTooltip(false)}
                  onMouseEnter={() => setShowTooltip(true)}
                  onMouseLeave={() => setShowTooltip(false)}
                >
                  {renderIcon('info', { size: 16, strokeWidth: 2 })}
                </button>
                <div
                  className={`dialog-tooltip ${showTooltip ? 'visible' : ''}`}
                  role="tooltip"
                  aria-hidden={!showTooltip}
                >
                  <div className="dialog-tooltip-content">
                    <kbd>{formatShortcut('Enter', { mod: true })}</kbd> to submit
                    <br />
                    <kbd>Esc</kbd> to cancel
                  </div>
                </div>
              </div>
              <CharacterCount
                charCount={charCount}
                maxLength={maxLength}
                validationState={validationState}
              />
            </>
          )}
        </div>
        <button
          ref={cancelRef}
          type="button"
          className="dialog-btn dialog-btn-secondary"
          onClick={onCancel}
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
