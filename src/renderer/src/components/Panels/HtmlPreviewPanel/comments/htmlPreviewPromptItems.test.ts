// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The HTML Preview's prompt items and their variables (#509 S8c, D18, M35); the menu around them: `PreviewCommentsLayer.select.test.tsx`. */
import { describe, expect, it, vi } from 'vitest'
import { menuDraft } from './__test-helpers__/commentTestKit'
import { htmlPreviewDialogConfig, htmlPreviewPromptItems, htmlPreviewPromptVariables, PROMPTS_UNAVAILABLE_REASON } from './htmlPreviewPromptItems'
import { getPrompt } from '../../../../prompts/registry'

const FACTS = { domPath: 'html:nth-of-type(1) > body:nth-of-type(1)', outerHtml: '<body>x</body>', cut: true as const }

const ctx = (patch = {}) => ({
  menu: menuDraft({ promptFacts: FACTS }),
  announce: vi.fn(),
  onDone: vi.fn(),
  send: vi.fn(async () => true),
  ...patch
})

describe('htmlPreviewPromptVariables', () => {
  it('the file, its line and tag, the element, the DOM path and the excerpt; the instruction when there is one', () => {
    expect(htmlPreviewPromptVariables(menuDraft({ promptFacts: FACTS }), 'Why?')).toEqual({
      selectedText: '',
      fullDocument: '',
      filePath: '/project/index.html',
      domPath: FACTS.domPath,
      outerHtmlExcerpt: FACTS.outerHtml,
      startLine: 12,
      sourceTag: 'button',
      elementTag: 'body',
      userInput: 'Why?'
    })
  })

  it("D6 the page's name for the element, the script-built tag and the selected words", () => {
    const menu = menuDraft({
      promptFacts: FACTS,
      label: 'Button “Buy now”',
      selection: true,
      words: { text: 'Buy now', start: 0, end: 3, cut: false },
      target: { tag: 'div', classes: [], line: 4, excerpt: '<div id="app">', runtime: { tag: 'button' } }
    })
    expect(htmlPreviewPromptVariables(menu)).toMatchObject({
      startLine: 4,
      sourceTag: 'div',
      runtimeTag: 'button',
      elementName: 'Button “Buy now”',
      selectionText: 'Buy'
    })
  })

  it('no selected words without a selection, for an empty range, or without a target', () => {
    const words = { text: 'Buy now', start: 2, end: 2, cut: false }
    expect(htmlPreviewPromptVariables(menuDraft({ promptFacts: FACTS, words }))).not.toHaveProperty('selectionText')
    expect(htmlPreviewPromptVariables(menuDraft({ promptFacts: FACTS, selection: true, words }))).not.toHaveProperty('selectionText')
    const untargeted = htmlPreviewPromptVariables(menuDraft({ promptFacts: FACTS, target: undefined }))
    expect(untargeted).not.toHaveProperty('startLine')
    expect(untargeted).not.toHaveProperty('sourceTag')
  })

  it('no excerpt key for a page that gave none (the template says "not available"), and nothing at all without facts', () => {
    expect(htmlPreviewPromptVariables(menuDraft({ promptFacts: { ...FACTS, outerHtml: '' } }))).not.toHaveProperty('outerHtmlExcerpt')
    expect(htmlPreviewPromptVariables(menuDraft())).toBeNull()
  })
})

describe('htmlPreviewPromptItems', () => {
  it('four items in template order, each with its test id', () => {
    const items = htmlPreviewPromptItems(ctx({ showPrompt: vi.fn(async () => null) }))
    expect(items.map(item => item.label)).toEqual(['Explain', 'Ask', 'Change', 'Prompt'])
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

  it('Explain sends once, through the guarded send with the announcement and no "Send anyway?" question, then ends; a failed send still ends', async () => {
    const c = ctx()
    htmlPreviewPromptItems(c)[0].action()
    await vi.waitFor(() => expect(c.onDone).toHaveBeenCalledTimes(1))
    expect(c.send).toHaveBeenCalledWith(expect.objectContaining({ promptId: 'html-preview-explain', announce: c.announce }))
    expect(c.send.mock.calls[0]).not.toHaveProperty('0.confirm')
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

describe('htmlPreviewDialogConfig (#530 slice 6)', () => {
  const THUMB = 'data:image/png;base64,iVBORw0KGgo='
  const change = (): NonNullable<ReturnType<typeof getPrompt>> => {
    const prompt = getPrompt('html-preview-change')
    if (prompt === null) throw new Error('html-preview-change is not in the registry')
    return prompt
  }

  it('the action\'s words and icon, main\'s thumbnail as the picture, the element\'s label and line, and a draft per element', () => {
    const config = htmlPreviewDialogConfig(change(), ctx({ menu: menuDraft({ promptFacts: FACTS, thumbnail: THUMB }) }))
    expect(config).toMatchObject({
      title: 'Change',
      inputLabel: 'What should change',
      submitLabel: 'Send',
      minLength: 1,
      context: { picture: { kind: 'image', src: THUMB }, name: 'button#buy.cta.primary', place: 'index.html, line 12', sendsToTerminal: true },
      draftKey: `preview-index|${FACTS.domPath}|html-preview-change`
    })
  })

  it('#530 #dialog-change the context box names the element by its kind and name when the pick carried them', () => {
    const config = htmlPreviewDialogConfig(change(), ctx({ menu: menuDraft({ promptFacts: FACTS, label: 'Button “Dark mode”' }) }))
    expect(config.context).toMatchObject({ name: 'Button “Dark mode”', place: 'index.html, line 12' })
  })

  it('no thumbnail, no picture; no target, the file names it', () => {
    const config = htmlPreviewDialogConfig(change(), ctx({ menu: menuDraft({ promptFacts: FACTS, target: undefined }) }))
    expect(config.context).toMatchObject({ picture: null, name: 'index.html', place: 'index.html' })
  })

  it('its send goes through the dialog send with the instruction, and answers what that answered', async () => {
    const refusal = { error: 'Prompt not sent. No terminal is open. Open one, start your agent, then send again.' }
    const sendFromDialog = vi.fn(async () => ({ outcome: 'noTerminal' as const, answer: refusal }))
    const c = ctx({ sendFromDialog })
    const config = htmlPreviewDialogConfig(change(), c)
    await expect(config.send?.('Make it red')).resolves.toEqual(refusal)
    expect(sendFromDialog).toHaveBeenCalledWith({
      promptId: 'html-preview-change',
      variables: expect.objectContaining({ userInput: 'Make it red', domPath: FACTS.domPath }),
      announce: c.announce
    })
    // Without the page's facts nothing is sent and the dialog closes.
    const blind = htmlPreviewDialogConfig(change(), ctx({ menu: menuDraft(), sendFromDialog }))
    await expect(blind.send?.('x')).resolves.toBeNull()
    expect(sendFromDialog).toHaveBeenCalledTimes(1)
  })
})
