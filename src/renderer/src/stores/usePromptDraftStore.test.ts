// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Prompt drafts (#530 slice 6, F11): one per tab, target and action, forgotten with the tab. */
import { afterEach, describe, expect, it } from 'vitest'
import { promptDraftKey, usePromptDraftStore } from './usePromptDraftStore'

const store = usePromptDraftStore.getState

afterEach(() => usePromptDraftStore.setState({ drafts: new Map() }))

describe('promptDraftKey', () => {
  it('joins the tab, the target and the action', () => {
    expect(promptDraftKey('editor-a', '4-9', 'ask')).toBe('editor-a|4-9|ask')
  })
})

describe('usePromptDraftStore', () => {
  it('keeps a draft per key, answers "" for none, and an empty text removes it', () => {
    const key = promptDraftKey('editor-a', '4-9', 'ask')
    expect(store().get(key)).toBe('')
    store().set(key, 'why?')
    expect(store().get(key)).toBe('why?')
    expect(store().get(promptDraftKey('editor-a', '4-9', 'change'))).toBe('')
    store().set(key, '')
    expect(store().drafts.has(key)).toBe(false)
  })

  it('does not replace the state for a write that changes nothing', () => {
    const key = promptDraftKey('t', 'x', 'a')
    store().set(key, 'same')
    const before = store().drafts
    store().set(key, 'same')
    store().clear('missing')
    expect(store().drafts).toBe(before)
  })

  it('clear drops one draft after a send', () => {
    store().set('t|x|a', 'one')
    store().set('t|x|b', 'two')
    store().clear('t|x|a')
    expect([...store().drafts.keys()]).toEqual(['t|x|b'])
  })

  it('forgetTab drops every draft of that tab and no other – not a tab whose id it prefixes', () => {
    store().set('editor-a|1|ask', 'a1')
    store().set('editor-a|2|change', 'a2')
    store().set('editor-ab|1|ask', 'ab')
    store().forgetTab('editor-a')
    expect([...store().drafts.keys()]).toEqual(['editor-ab|1|ask'])
    const before = store().drafts
    store().forgetTab('editor-none')
    expect(store().drafts).toBe(before)
  })
})
