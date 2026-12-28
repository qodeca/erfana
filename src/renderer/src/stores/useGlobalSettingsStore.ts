// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { create } from 'zustand'
import type {
  CommentIdentitySettings,
  GlobalSettings,
  LoggingLevel
} from '../../../shared/ipc/global-settings-schema'
import type { TranscriptionBackend, WhisperModel } from '../../../shared/ipc/transcription-schema'
import { globalSettingsGateway } from '../services/settingsGateway'

/**
 * Helper type for setting section keys
 * (Issue #74 review fix - reduces repetition in update methods)
 */
type SettingSection = keyof GlobalSettings

interface GlobalSettingsState {
  // State
  settings: GlobalSettings | null
  isLoading: boolean
  error: string | null
  isInitialized: boolean

  // Flag for corruption recovery notification
  wasCorruptionRecovered: boolean

  // Actions
  loadSettings: () => Promise<void>
  updateLoggingLevel: (level: LoggingLevel) => Promise<void>
  updatePreserveLineBreaks: (enabled: boolean) => Promise<void>
  updateGitStatusPollingEnabled: (enabled: boolean) => Promise<void>
  updateGitStatusPollingInterval: (interval: number) => Promise<void>
  updateTranscriptionBackend: (backend: TranscriptionBackend) => Promise<void>
  updateWhisperModel: (model: WhisperModel) => Promise<void>
  updateHtmlPreviewEnabled: (enabled: boolean) => Promise<void>
  /** Project tree follows the active tab on/off (`projectTree.followActiveTab`, #453). */
  updateProjectTreeFollowActiveTab: (enabled: boolean) => Promise<void>
  /** HTML Preview comments on/off (`htmlPreview.comments.enabled`). */
  updateHtmlPreviewCommentsEnabled: (enabled: boolean) => Promise<void>
  /** Markdown Preview comments on/off (`markdownPreview.comments.enabled`, spec 024). */
  updateMarkdownPreviewCommentsEnabled: (enabled: boolean) => Promise<void>
  /** Whether a Markdown preview starts at full width (`markdownPreview.fullWidth`). */
  updateMarkdownPreviewFullWidth: (fullWidth: boolean) => Promise<void>
  /** Text size of the terminal panel in px (`terminalPanel.fontSize`). */
  updateTerminalFontSize: (fontSize: number) => Promise<void>
  /**
   * The reviewer's identity for HTML Preview comments (app-level only).
   * Resolves `true` when it was stored, `false` when the write was refused
   * and rolled back.
   */
  updateCommentIdentity: (identity: CommentIdentitySettings) => Promise<boolean>
  resetSettings: () => Promise<void>
  clearCorruptionFlag: () => void

  // Internal - called by IPC listener
  _handleSettingsChanged: (settings: GlobalSettings) => void
  // Internal - generic update helper (Issue #74 review fix)
  _updateSection: <S extends SettingSection>(
    section: S,
    updater: (current: GlobalSettings[S]) => GlobalSettings[S]
  ) => Promise<void>
}

export const useGlobalSettingsStore = create<GlobalSettingsState>((set, get) => ({
  settings: null,
  isLoading: false,
  error: null,
  isInitialized: false,
  wasCorruptionRecovered: false,

  loadSettings: async () => {
    if (get().isLoading) return

    set({ isLoading: true, error: null })
    try {
      const result = await globalSettingsGateway.get()
      if (result.success && result.settings) {
        set({ settings: result.settings, isInitialized: true })
      } else {
        set({ error: result.error || 'Failed to load settings' })
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Unknown error' })
    } finally {
      set({ isLoading: false })
    }
  },

  // Update methods refactored to use _updateSection helper (Issue #74 review fix)
  updateLoggingLevel: async (level: LoggingLevel) => {
    await get()._updateSection('logging', (current) => ({ ...current, level }))
  },

  updatePreserveLineBreaks: async (enabled: boolean) => {
    await get()._updateSection('editor', (current) => ({ ...current, preserveLineBreaks: enabled }))
  },

  updateGitStatusPollingEnabled: async (enabled: boolean) => {
    await get()._updateSection('gitStatus', (current) => ({ ...current, pollingEnabled: enabled }))
  },

  updateGitStatusPollingInterval: async (interval: number) => {
    await get()._updateSection('gitStatus', (current) => ({ ...current, pollingInterval: interval }))
  },

  updateTranscriptionBackend: async (backend: TranscriptionBackend) => {
    await get()._updateSection('transcription', (current) => ({ ...current, backend }))
  },

  updateWhisperModel: async (model: WhisperModel) => {
    await get()._updateSection('transcription', (current) => ({ ...current, whisperModel: model }))
  },

  // AC21 master switch: flipping this false makes the main process destroy every
  // live preview view via its `globalSettingsService.onSettingsChanged` subscription.
  updateHtmlPreviewEnabled: async (enabled: boolean) => {
    await get()._updateSection('htmlPreview', (current) => ({ ...current, enabled }))
  },

  // Read live by the project tree (useRevealActiveFile), no restart needed
  updateProjectTreeFollowActiveTab: async (enabled: boolean) => {
    await get()._updateSection('projectTree', (current) => ({ ...current, followActiveTab: enabled }))
  },

  updateHtmlPreviewCommentsEnabled: async (enabled: boolean) => {
    await get()._updateSection('htmlPreview', (current) => ({ ...current, comments: { enabled } }))
  },

  updateMarkdownPreviewCommentsEnabled: async (enabled: boolean) => {
    await get()._updateSection('markdownPreview', (current) => ({ ...current, comments: { enabled } }))
  },

  updateMarkdownPreviewFullWidth: async (fullWidth: boolean) => {
    await get()._updateSection('markdownPreview', (current) => ({ ...current, fullWidth }))
  },

  // Read live by the terminal panel, no restart needed
  updateTerminalFontSize: async (fontSize: number) => {
    await get()._updateSection('terminalPanel', (current) => ({ ...current, fontSize }))
  },

  updateCommentIdentity: async (identity: CommentIdentitySettings) => {
    await get()._updateSection('comments', () => identity)
    // `_updateSection` rolls back on a refused write. Compared by value: the
    // settings-changed echo may already have replaced the object.
    const stored = get().settings?.comments
    return (
      stored !== undefined &&
      stored.authorName === identity.authorName &&
      stored.authorEmail === identity.authorEmail &&
      stored.identityNoticeSeen === identity.identityNoticeSeen
    )
  },

  resetSettings: async () => {
    set({ isLoading: true })
    try {
      const result = await globalSettingsGateway.reset()
      if (!result.success) {
        set({ error: result.error })
      }
      // Settings will update via onSettingsChanged listener
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Unknown error' })
    } finally {
      set({ isLoading: false })
    }
  },

  clearCorruptionFlag: () => {
    set({ wasCorruptionRecovered: false })
  },

  _handleSettingsChanged: (settings: GlobalSettings) => {
    set({ settings, error: null })
  },

  /**
   * Generic helper for optimistic settings updates with rollback
   * (Issue #74 review fix - reduces code duplication in update methods)
   */
  _updateSection: async <S extends SettingSection>(
    section: S,
    updater: (current: GlobalSettings[S]) => GlobalSettings[S]
  ): Promise<void> => {
    const currentSettings = get().settings
    if (!currentSettings) return

    // Compute new section value
    const newSectionValue = updater(currentSettings[section])

    // Optimistic update
    const previousSettings = currentSettings
    set({
      settings: {
        ...currentSettings,
        [section]: newSectionValue
      }
    })

    try {
      const result = await globalSettingsGateway.set(section, newSectionValue)
      if (!result.success) {
        // Rollback on failure
        set({ settings: previousSettings, error: result.error })
      }
    } catch (error) {
      set({
        settings: previousSettings,
        error: error instanceof Error ? error.message : 'Unknown error'
      })
    }
  }
}))
