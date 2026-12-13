// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The HTML Preview's prompt items and their variables (#509 S8c, D18, M35); the menu around them: `PreviewCommentsLayer.select.test.tsx`. */
import { describe, expect, it, vi } from 'vitest'
import { menuDraft } from './__test-helpers__/commentTestKit'
import { htmlPreviewPromptItems, htmlPreviewPromptVariables, PROMPTS_UNAVAILABLE_REASON } from './htmlPreviewPromptItems'

const FACTS = { domPath: 'html:nth-of-type(1) > body:nth-of-type(1)', outerHtml: '<body>x</body>', cut: true as const }

const ctx = (patch = {}) => ({
  menu: menuDraft({ promptFacts: FACTS }),
  confirm: vi.fn(async () => true),
  announce: vi.fn(),
  onDone: vi.fn(),
  send: vi.fn(async () => true),
  ...patch
})

describe('htmlPreviewPromptVariables', () => {
  it('the file, the DOM path and the excerpt; the instruction when there is one', () => {
    expect(htmlPreviewPromptVariables(menuDraft({ promptFacts: FACTS }), 'Why?')).toEqual({
      selectedText: '',
      fullDocument: '',
      filePath: '/project/index.html',
      domPath: FACTS.domPath,
      outerHtmlExcerpt: FACTS.outerHtml,
      userInput: 'Why?'
    })
  })

  it('no excerpt key for a page that gave none (the template says "not available"), and nothing at all without facts', () => {
    expect(htmlPreviewPromptVariables(menuDraft({ promptFacts: { ...FACTS, outerHtml: '' } }))).not.toHaveProperty('outerHtmlExcerpt')
    expect(htmlPreviewPromptVariables(menuDraft())).toBeNull()
  })
})

describe('htmlPreviewPromptItems', () => {
  it('four items in template order, each with its test id', () => {
    const items = htmlPreviewPromptItems(ctx({ showPrompt: vi.fn(async () => null) }))
    expect(items.map(item => item.label)).toEqual(['Explain', 'Ask…', 'Change…', 'Prompt…'])
    expect(items.map(item => item.testId)).toEqual([
      'comment-menu-prompt-html-preview-explain',
      'comment-menu-prompt-html-preview-ask',
      'comment-menu-prompt-html-preview-change',
      'comment-menu-prompt-html-preview-prompt'
    ])
    expect(items.every(item => item.disabled === false && item.reason === undefined)).toBe(true)
  })

  it('without the dialog only Explain can be used; without facts none, each with the reason', () => {
    expect(htmlPreviewPromptItems(ctx()).map(item => item.disabled)).toEqual([false, true, true, true])
    const blind = htmlPreviewPromptItems(ctx({ menu: menuDraft() }))
    expect(blind.every(item => item.disabled === true && item.reason === PROMPTS_UNAVAILABLE_REASON)).toBe(true)
  })

  it('Explain sends once, with the shell guard and the announcement, then ends; a failed send still ends', async () => {
    const c = ctx()
    htmlPreviewPromptItems(c)[0].action()
    await vi.waitFor(() => expect(c.onDone).toHaveBeenCalledTimes(1))
    expect(c.send).toHaveBeenCalledWith(expect.objectContaining({ promptId: 'html-preview-explain', confirm: c.confirm, announce: c.announce }))
    const failing = ctx({ send: vi.fn(async () => Promise.reject(new Error('no terminal'))) })
    htmlPreviewPromptItems(failing)[0].action()
    await vi.waitFor(() => expect(failing.onDone).toHaveBeenCalledTimes(1))
  })

  it('a blank instruction is a cancel: nothing is sent', async () => {
    const onDialog = vi.fn()
    const c = ctx({ showPrompt: vi.fn(async () => '   '), onDialog })
    htmlPreviewPromptItems(c)[1].action()
    await vi.waitFor(() => expect(c.onDone).toHaveBeenCalledTimes(1))
    expect(c.send).not.toHaveBeenCalled()
    expect(onDialog.mock.calls).toEqual([[true], [false]])
  })
})
