// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Zod schema for ~/.erfana/settings.json validation
 *
 * @see GlobalSettingsService.ts - uses this for validation
 * @see Issue #50 - global settings service
 */
import { z } from 'zod'
import { hasRefusedIdentityChar } from '../comments/identity'
import { TranscriptionSettingsSchema } from './transcription-schema'
import { FilesSettingsSchema } from './files-exclude-schema'
import type { IpcAck } from './schema'

/**
 * Logging level enum
 */
export const LoggingLevelSchema = z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
export type LoggingLevel = z.infer<typeof LoggingLevelSchema>

/**
 * Logging configuration
 */
export const LoggingSettingsSchema = z.object({
  level: LoggingLevelSchema.default('info')
})
export type LoggingSettings = z.infer<typeof LoggingSettingsSchema>

/**
 * Editor configuration
 */
export const EditorSettingsSchema = z.object({
  /** Preserve single line breaks in preview (converts to <br> tags) */
  preserveLineBreaks: z.boolean().default(false)
})
export type EditorSettings = z.infer<typeof EditorSettingsSchema>

/**
 * Git status configuration
 *
 * Controls the real-time git status polling fallback. (The prior `@see Issue
 * #74` reference was incorrect — #74 is the HTML preview feature — so it has
 * been removed rather than pointing at the wrong tracker item.)
 */
export const GitStatusSettingsSchema = z.object({
  /** Enable polling for git status updates */
  pollingEnabled: z.boolean().default(true),
  /** Polling interval in milliseconds (3000-10000ms, default 5000ms) */
  pollingInterval: z.number().min(3000).max(10000).default(5000)
})
export type GitStatusSettings = z.infer<typeof GitStatusSettingsSchema>

/**
 * HTML preview configuration (Issue #74).
 *
 * A single global toggle: when `enabled` flips false the preview service
 * destroys every live view (AC21 global-off). Per-project host approvals live
 * separately in `.erfana/settings.json` (see `preview-settings-schema.ts`).
 */
export const HtmlPreviewSettingsSchema = z.object({
  /** Master switch for the HTML preview feature. */
  enabled: z.boolean().default(true),
  /**
   * HTML Preview comments (docs/designs/comments/html-preview-comments.md §3 "Feature
   * flag", §18). Absent means on – read it through
   * {@link isHtmlPreviewCommentsEnabled}. Lenient, like `files`: a malformed
   * block resolves to on instead of tripping the corruption reset that would
   * replace every other setting.
   */
  comments: z
    .object({ enabled: z.boolean().catch(true) })
    .catch(() => ({ enabled: true }))
    .optional()
})
export type HtmlPreviewSettings = z.infer<typeof HtmlPreviewSettingsSchema>

/**
 * Whether HTML Preview comments are on (`htmlPreview.comments.enabled`,
 * default on). Off restores today's preview exactly: raw serving, no comment
 * UI and the frozen session policy (design §3, §18).
 */
export function isHtmlPreviewCommentsEnabled(settings: Pick<GlobalSettings, 'htmlPreview'>): boolean {
  return settings.htmlPreview.comments?.enabled !== false
}

/**
 * Markdown Preview configuration (spec 024). `fullWidth` – "Full
 * width Markdown preview" in Settings, default off: a preview starts filling its
 * pane instead of keeping its reading width (its toolbar button changes one tab); read it through {@link isMarkdownPreviewFullWidth}.
 * `markdownPreview.comments.enabled`, "Comments in Markdown preview" in
 * Settings, default on. Lenient, like `htmlPreview.comments`: a missing or
 * malformed block resolves to on instead of tripping the corruption reset that
 * would replace every other setting. Read it through
 * {@link isMarkdownPreviewCommentsEnabled}.
 */
export const MarkdownPreviewSettingsSchema = z
  .object({
    comments: z
      .object({ enabled: z.boolean().catch(true) })
      .catch(() => ({ enabled: true }))
      .optional(),
    fullWidth: z.boolean().optional().catch(undefined)
  })
  .catch(() => ({}))
export type MarkdownPreviewSettings = z.infer<typeof MarkdownPreviewSettingsSchema>

/** Whether Markdown Preview comments are on (`markdownPreview.comments.enabled`, default on). */
export function isMarkdownPreviewCommentsEnabled(settings: Pick<GlobalSettings, 'markdownPreview'>): boolean {
  return settings.markdownPreview?.comments?.enabled !== false
}

/** Whether a Markdown preview starts filling its pane (`markdownPreview.fullWidth`, default off). */
export function isMarkdownPreviewFullWidth(settings: Partial<Pick<GlobalSettings, 'markdownPreview'>> | null): boolean {
  return settings?.markdownPreview?.fullWidth === true
}

/** The terminal text sizes Settings offers, in px. */
export const TERMINAL_FONT_SIZES: readonly number[] = [10, 11, 12, 13, 14, 16, 18, 20, 24]
export const DEFAULT_TERMINAL_FONT_SIZE = 12

/**
 * Terminal panel configuration. `fontSize` – "Font size" in Settings > Terminal,
 * one of {@link TERMINAL_FONT_SIZES}. Lenient: a missing, malformed or unlisted
 * size resolves to the default instead of tripping the corruption reset. Not
 * named `terminal`: that key held a setting removed in #440 and is dropped from
 * old files. Read it through {@link terminalFontSize}.
 */
export const TerminalPanelSettingsSchema = z
  .object({
    fontSize: z
      .number()
      .refine((size) => TERMINAL_FONT_SIZES.includes(size))
      .optional()
      .catch(undefined)
  })
  .catch(() => ({}))

/** The terminal's text size in px (`terminalPanel.fontSize`, default 12). */
export function terminalFontSize(settings: Partial<Pick<GlobalSettings, 'terminalPanel'>> | null): number {
  return settings?.terminalPanel?.fontSize ?? DEFAULT_TERMINAL_FONT_SIZE
}

/**
 * Whether either preview's comments are on – what keeps the unsaved-files
 * report running (024-FR-026) and the identity fields usable (024-FR-022).
 * Reads a partial settings object (an older file, a test fixture) as on.
 */
export function isAnyPreviewCommentsEnabled(settings: Partial<Pick<GlobalSettings, 'htmlPreview' | 'markdownPreview'>>): boolean {
  return settings.htmlPreview?.comments?.enabled !== false || settings.markdownPreview?.comments?.enabled !== false
}

/**
 * Project tree configuration (#453). `followActiveTab` – "Follow the active
 * tab" in Settings, default on: when a file or preview tab becomes active, the
 * tree opens its folders, scrolls to it and underlines it. Global only, never
 * under `files`: a cloned project must not decide whether your tree moves.
 * Lenient, like `files`: a missing or malformed value resolves to on
 * instead of tripping the corruption reset that would replace every other
 * setting. Read it through {@link isFollowActiveTabEnabled}.
 */
export const ProjectTreeSettingsSchema = z
  .object({
    followActiveTab: z.boolean().catch(true)
  })
  .catch(() => ({ followActiveTab: true }))
export type ProjectTreeSettings = z.infer<typeof ProjectTreeSettingsSchema>

/**
 * Whether the project tree follows the active tab (`projectTree.followActiveTab`,
 * default on). Reads a settings object without the section (an older file, a
 * partial test fixture) as on.
 */
export function isFollowActiveTabEnabled(settings: Partial<Pick<GlobalSettings, 'projectTree'>>): boolean {
  return settings.projectTree?.followActiveTab !== false
}

/**
 * The reviewer's identity for HTML Preview comments (docs/designs/
 * html-preview-comments.md §7.9, decision 3): written into the HTML file next
 * to each comment. App-level only – never a project's `.erfana/`, so a cloned
 * repository cannot preset who you are (§9.1 S20). Main reads it at Save; the
 * renderer never sends an author (§7.5 step 2).
 *
 * Lenient like `files` when READ: a missing or malformed value resolves to
 * "not set" instead of tripping the corruption reset. A name or email over its
 * cap, one that is not a string, or one carrying a control or invisible
 * character (`REFUSED_IN_IDENTITY`, the writer's own rule) reads as unset.
 *
 * Strict when WRITTEN: a Settings write of `comments` must pass
 * {@link CommentIdentityWriteSchema} (`GLOBAL_SETTINGS_WRITE_SCHEMAS`), so a
 * refused value is an error the form can show, never a silent "unset".
 */
const AuthorNameSchema = z
  .string()
  .max(100, 'The name is longer than 100 characters.')
  .refine(name => !hasRefusedIdentityChar(name), 'The name contains a control or invisible character.')
const AuthorEmailSchema = z
  .string()
  .max(254, 'The email is longer than 254 characters.')
  .refine(email => !hasRefusedIdentityChar(email), 'The email contains a control or invisible character.')

export const CommentIdentitySettingsSchema = z
  .object({
    authorName: AuthorNameSchema.optional().catch(undefined),
    authorEmail: AuthorEmailSchema.optional().catch(undefined),
    /** The one-time privacy notice was shown (§3 "Privacy notice", §10.7). */
    identityNoticeSeen: z.boolean().catch(false)
  })
  .catch(() => ({ identityNoticeSeen: false }))
export type CommentIdentitySettings = z.infer<typeof CommentIdentitySettingsSchema>

/** What a Settings write of `comments` must be: the read schema's rules, as errors. */
export const CommentIdentityWriteSchema = z.object({
  authorName: AuthorNameSchema.optional(),
  authorEmail: AuthorEmailSchema.optional(),
  identityNoticeSeen: z.boolean()
})

/**
 * Settings whose WRITE is checked strictly before the lenient read schema
 * applies: a value these refuse is a validation error, not silently dropped.
 */
export const GLOBAL_SETTINGS_WRITE_SCHEMAS: Readonly<Partial<Record<string, z.ZodType>>> = {
  comments: CommentIdentityWriteSchema
}

/**
 * Root schema for ~/.erfana/settings.json
 *
 * Unknown top-level keys are stripped, never rejected – keep it that way
 * (no `.strict()`): a file written by an older version still holds removed
 * settings, and a rejected file trips the corruption reset that replaces
 * every other setting. A stripped key is gone from disk at the next save.
 * Removed so far: `terminal` (`terminal.screenReaderMode`, removed in #440).
 */
export const GlobalSettingsSchema = z.object({
  /** JSON Schema reference (ignored, for IDE support) */
  $schema: z.string().optional(),
  /** Logging configuration */
  logging: LoggingSettingsSchema.default(() => ({ level: 'info' as const })),
  /** Editor configuration */
  editor: EditorSettingsSchema.default(() => ({ preserveLineBreaks: false })),
  /** Git status configuration */
  gitStatus: GitStatusSettingsSchema.default(() => ({ pollingEnabled: true, pollingInterval: 5000 })),
  /** Transcription configuration */
  transcription: TranscriptionSettingsSchema.default(() => ({
    backend: 'openai' as const,
    openaiApiKeyStored: false,
    whisperModel: 'base' as const
  })),
  /** HTML preview configuration (Issue #74) */
  htmlPreview: HtmlPreviewSettingsSchema.default(() => ({ enabled: true })),
  /** Markdown Preview configuration (spec 024; lenient, absent means every default) */
  markdownPreview: MarkdownPreviewSettingsSchema.optional(),
  /** Terminal panel configuration (lenient, absent means every default) */
  terminalPanel: TerminalPanelSettingsSchema.optional(),
  /**
   * `files.exclude` (Issue #211, design D7). Lenient: a missing or malformed
   * section resolves to `{ exclude: [] }`, so it never triggers the corruption
   * reset that would replace every other setting.
   */
  files: FilesSettingsSchema,
  /** Project tree configuration (#453; lenient, absent means on) */
  projectTree: ProjectTreeSettingsSchema,
  /** HTML Preview comments: the reviewer's identity (lenient, see the schema) */
  comments: CommentIdentitySettingsSchema
})
export type GlobalSettings = z.infer<typeof GlobalSettingsSchema>

/**
 * Get default global settings
 */
export function getDefaultGlobalSettings(): GlobalSettings {
  return GlobalSettingsSchema.parse({})
}

/**
 * Event payload for settings changes
 */
export interface GlobalSettingsChanged {
  settings: GlobalSettings
  changedKey: string
  previousValue?: unknown
}

/**
 * Shared contract for the preload `globalSettings` bridge.
 *
 * Implemented by `window.api.globalSettings` (preload, `settingsBridge.ts`)
 * and consumed by the renderer settings gateway.
 */
export interface GlobalSettingsBridge {
  /** All global settings from ~/.erfana/settings.json */
  get(): Promise<{ success: boolean; settings?: GlobalSettings; error?: string }>
  /** Set one setting; sent as `{ key, value }`. */
  set(key: string, value: unknown): Promise<IpcAck>
  /** Reset every global setting to its default. */
  reset(): Promise<IpcAck>
  /** Subscribe to setting changes; returns the unsubscribe function. */
  onSettingsChanged(callback: (data: GlobalSettingsChanged) => void): () => void
}
