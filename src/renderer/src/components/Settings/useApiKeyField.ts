// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { useCallback, useEffect, useRef, useState } from 'react'
import { transcriptionGateway } from '../../services/transcriptionGateway'
import { logger } from '../../utils/logger'

/** Shorter text is no key: it is not saved. */
const MIN_KEY_LENGTH = 8

/** What {@link useApiKeyField} hands to the OpenAI API key row. */
export interface ApiKeyField {
  /** Whether a key is stored: the row then shows **Remove key** and no field. */
  readonly hasApiKey: boolean
  readonly error: string | null
  readonly removeButtonRef: React.RefObject<HTMLButtonElement>
  /** The field's `onKeyDown`. */
  readonly noteTab: (event: React.KeyboardEvent<HTMLInputElement>) => void
  /** The field's `onBlur`: leaving the field saves the key. */
  readonly save: (event: React.FocusEvent<HTMLInputElement>) => Promise<void>
  readonly clear: () => Promise<void>
}

/**
 * The OpenAI API key row of Settings: whether a key is stored, save and remove.
 *
 * **Remove key** takes the place of the field only after the save, so a Tab out
 * of the field has already gone past that place. The focus then comes back to
 * the button, unless the user moved on in the meantime.
 *
 * @param isOpen - Whether Settings is open; the stored key is looked up on open
 */
export function useApiKeyField(isOpen: boolean): ApiKeyField {
  const [hasApiKey, setHasApiKey] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const removeButtonRef = useRef<HTMLButtonElement>(null)
  const tabPressed = useRef(false)
  // Where a Tab out of the field landed, while its key is being saved
  const tabLanding = useRef<EventTarget | null>(null)

  useEffect(() => {
    if (!isOpen) return
    transcriptionGateway.hasApiKey()
      .then((result) => setHasApiKey(result))
      .catch(() => setHasApiKey(false))
  }, [isOpen])

  useEffect(() => {
    const landing = tabLanding.current
    tabLanding.current = null
    if (hasApiKey && landing !== null && document.activeElement === landing) removeButtonRef.current?.focus()
  }, [hasApiKey])

  const noteTab = useCallback((event: React.KeyboardEvent<HTMLInputElement>): void => {
    tabPressed.current = event.key === 'Tab' && !event.shiftKey
  }, [])

  const save = useCallback(async (event: React.FocusEvent<HTMLInputElement>): Promise<void> => {
    const field = event.target
    const landing = tabPressed.current ? event.relatedTarget : null
    tabPressed.current = false
    const value = field.value.trim()
    if (!value || value.length < MIN_KEY_LENGTH) return

    try {
      const result = await transcriptionGateway.setApiKey(value)
      if (result.success) {
        setError(null)
        tabLanding.current = landing
        setHasApiKey(true)
        // Clear the input after successful save
        field.value = ''
      } else {
        setError(result.error ?? 'The key could not be saved.')
        logger.warn('Failed to save API key', { error: result.error })
      }
    } catch (err) {
      logger.error('Failed to save API key', err instanceof Error ? err : undefined)
    }
  }, [])

  const clear = useCallback(async (): Promise<void> => {
    try {
      const result = await transcriptionGateway.clearApiKey()
      if (result.success) {
        setHasApiKey(false)
      } else {
        logger.warn('Failed to clear API key', { error: result.error })
      }
    } catch (err) {
      logger.error('Failed to clear API key', err instanceof Error ? err : undefined)
    }
  }, [])

  return { hasApiKey, error, removeButtonRef, noteTab, save, clear }
}
