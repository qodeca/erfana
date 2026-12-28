// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { useCallback, useEffect, useRef, useState } from 'react'
import { transcriptionGateway } from '../../services/transcriptionGateway'
import { logger } from '../../utils/logger'

/** Shorter text is no key: it is not saved. */
const MIN_KEY_LENGTH = 8

const TOO_SHORT = 'This is too short to be an API key, so it was not saved.'
const NOT_SAVED = 'The key could not be saved.'
const NOT_REMOVED = 'The key could not be removed.'

/** What {@link useApiKeyField} hands to the OpenAI API key row. */
export interface ApiKeyField {
  /** Whether a key is stored: the row then shows **Remove key** and no field. */
  readonly hasApiKey: boolean
  /** Why the last save or removal did not work; `null` once that no longer holds. */
  readonly error: string | null
  readonly removeButtonRef: React.RefObject<HTMLButtonElement>
  /** The field's `onKeyDown`: Enter saves the key, and a Tab is remembered for `save`. */
  readonly onFieldKey: (event: React.KeyboardEvent<HTMLInputElement>) => void
  /** **Remove key**'s `onKeyDown`: the Enter that saved the key, still held, does not remove it again. */
  readonly onRemoveKey: (event: React.KeyboardEvent<HTMLButtonElement>) => void
  /** The field's `onChange`: what was wrong with the old text says nothing about the new one. */
  readonly clearError: () => void
  /** The field's `onBlur`: leaving the field saves the key. */
  readonly save: (event: React.FocusEvent<HTMLInputElement>) => Promise<void>
  readonly clear: () => Promise<void>
}

/**
 * The OpenAI API key row of Settings: whether a key is stored, save and remove.
 *
 * **Remove key** takes the place of the field only after the save, so a Tab out
 * of the field has already gone past that place. The focus then comes back to
 * the button, unless the user moved on in the meantime. Enter saves from inside
 * the field, and the focus goes to the button in the same way.
 *
 * @param isShown - Whether the row is on screen; the stored key is looked up each time it appears
 */
export function useApiKeyField(isShown: boolean): ApiKeyField {
  const [hasApiKey, setHasApiKey] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const removeButtonRef = useRef<HTMLButtonElement>(null)
  const tabPressed = useRef(false)
  // Where the focus is while the key is being saved, if it is to go on to Remove key
  const landing = useRef<EventTarget | null>(null)
  const focusRemove = useRef(false)
  // The key being saved: Enter and then leaving the field is one save
  const saving = useRef<string | null>(null)

  useEffect(() => {
    if (!isShown) return
    transcriptionGateway.hasApiKey()
      .catch(() => false)
      .then((result) => {
        setHasApiKey(result)
        setError(null)
      })
  }, [isShown])

  useEffect(() => {
    if (hasApiKey && focusRemove.current) removeButtonRef.current?.focus()
    focusRemove.current = false
  }, [hasApiKey])

  const clearError = useCallback((): void => setError(null), [])

  const saveField = useCallback(async (field: HTMLInputElement, focusAt: EventTarget | null): Promise<void> => {
    landing.current = focusAt
    const value = field.value.trim()
    if (value.length < MIN_KEY_LENGTH) {
      setError(value === '' ? null : TOO_SHORT)
      return
    }
    if (value === saving.current) return

    saving.current = value
    try {
      const result = await transcriptionGateway.setApiKey(value)
      if (result.success) {
        setError(null)
        // Asked now: the field goes with the next render, and the focus in it too
        focusRemove.current = landing.current !== null && document.activeElement === landing.current
        setHasApiKey(true)
        // Clear the input after successful save
        field.value = ''
      } else {
        setError(result.error ?? NOT_SAVED)
        logger.warn('Failed to save API key', { error: result.error })
      }
    } catch (err) {
      setError(NOT_SAVED)
      logger.error('Failed to save API key', err instanceof Error ? err : undefined)
    } finally {
      if (saving.current === value) saving.current = null
    }
  }, [])

  const save = useCallback(
    (event: React.FocusEvent<HTMLInputElement>): Promise<void> => {
      const focusAt = tabPressed.current ? event.relatedTarget : null
      tabPressed.current = false
      return saveField(event.target, focusAt)
    },
    [saveField]
  )

  const onFieldKey = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>): void => {
      tabPressed.current = event.key === 'Tab' && !event.shiftKey
      if (event.key !== 'Enter' || event.repeat || event.nativeEvent.isComposing) return
      void saveField(event.currentTarget, event.currentTarget)
    },
    [saveField]
  )

  const onRemoveKey = useCallback((event: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault()
  }, [])

  const clear = useCallback(async (): Promise<void> => {
    try {
      const result = await transcriptionGateway.clearApiKey()
      if (result.success) {
        setError(null)
        setHasApiKey(false)
      } else {
        setError(result.error ?? NOT_REMOVED)
        logger.warn('Failed to clear API key', { error: result.error })
      }
    } catch (err) {
      setError(NOT_REMOVED)
      logger.error('Failed to clear API key', err instanceof Error ? err : undefined)
    }
  }, [])

  return { hasApiKey, error, removeButtonRef, onFieldKey, onRemoveKey, clearError, save, clear }
}
