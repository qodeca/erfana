// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * `markdownPreview.fullWidth` and `terminalPanel.fontSize`: both lenient – a
 * bad value reads as the default and never resets the rest of the file.
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TERMINAL_FONT_SIZE,
  GlobalSettingsSchema,
  isMarkdownPreviewCommentsEnabled,
  isMarkdownPreviewFullWidth,
  terminalFontSize
} from './global-settings-schema'

describe('markdownPreview.fullWidth', () => {
  it('is off when absent, and before settings load', () => {
    expect(isMarkdownPreviewFullWidth(GlobalSettingsSchema.parse({}))).toBe(false)
    expect(isMarkdownPreviewFullWidth(null)).toBe(false)
  })

  it('keeps an explicit on, beside the comments switch', () => {
    const settings = GlobalSettingsSchema.parse({ markdownPreview: { fullWidth: true, comments: { enabled: false } } })
    expect(isMarkdownPreviewFullWidth(settings)).toBe(true)
    expect(isMarkdownPreviewCommentsEnabled(settings)).toBe(false)
  })

  it('reads a bad value as off, and keeps the rest of the file', () => {
    const settings = GlobalSettingsSchema.parse({ markdownPreview: { fullWidth: 'yes' }, logging: { level: 'warn' } })
    expect(isMarkdownPreviewFullWidth(settings)).toBe(false)
    expect(settings.logging.level).toBe('warn')
  })
})

describe('terminalPanel.fontSize', () => {
  it('is 12 px when absent, and before settings load', () => {
    expect(DEFAULT_TERMINAL_FONT_SIZE).toBe(12)
    expect(terminalFontSize(GlobalSettingsSchema.parse({}))).toBe(12)
    expect(terminalFontSize(null)).toBe(12)
  })

  it.each([10, 24])('keeps a size from the list (%i)', (fontSize) => {
    expect(terminalFontSize(GlobalSettingsSchema.parse({ terminalPanel: { fontSize } }))).toBe(fontSize)
  })

  it.each([['not in the list', { fontSize: 500 }], ['a string', { fontSize: '18' }], ['a bad block', 7]])(
    'reads %s as 12 px, and keeps the rest of the file',
    (_name, terminalPanel) => {
      const settings = GlobalSettingsSchema.parse({ terminalPanel, logging: { level: 'warn' } })
      expect(terminalFontSize(settings)).toBe(12)
      expect(settings.logging.level).toBe('warn')
    }
  )
})
