// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import { IDLE_PICK, type HeldCapture, type PickSummary } from '../../../stores/useBrowserPickStore'
import { drawnPageWidth, menuAnchor, PAGE_RELOADED_NOTE, pageNameOf, PickSurface } from './PickSurface'
import { browserDraftKey, type BrowserPick } from './useBrowserPick'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { CONTEXT_BOX_TEST_ID } from '../../Dialog/dialogTestIds'
import { usePromptDraftStore } from '../../../stores/usePromptDraftStore'
import { COMMENT_TEST_IDS } from '../../../constants/commentTestids'
import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'

const SUMMARY: PickSummary = {
  name: 'button.cta',
  size: '176 × 32',
  ancestors: ['html', 'button.cta'],
  box: { x: 10, y: 20, width: 176, height: 32 },
  atTop: false,
  atStart: true,
  gone: false,
  changedAfterPick: false
}
const CAPTURE: HeldCapture = {
  captureId: 'a'.repeat(32),
  summary: SUMMARY,
  changedAt: null,
  afterNavigation: null,
  pickPoint: null,
  still: { data: new Uint8Array(4), width: 1, height: 1 }
}
const TAB = 'browser-tab-1'

function pick(overrides: Partial<BrowserPick> = {}, capture: Partial<HeldCapture> = {}): BrowserPick {
  return {
    tabId: TAB,
    tab: { ...IDLE_PICK, on: true, capture: { ...CAPTURE, ...capture } },
    surface: 'menu',
    dialogAction: null,
    busy: null,
    lastCapture: null,
    sent: null,
    togglePick: vi.fn(),
    close: vi.fn(),
    choose: vi.fn(),
    sendFromDialog: vi.fn(async () => null),
    openCapture: vi.fn(),
    commentOpen: false,
    openComment: vi.fn(),
    saveComment: vi.fn(async () => ({ ok: true as const, threadKey: null })),
    commentSaved: vi.fn(),
    openCommentSource: vi.fn(),
    ...overrides
  }
}

const AREA = { left: 50, top: 100, width: 800, height: 600 } as DOMRect

function renderIn(value: BrowserPick, origin: { left: number; top: number } | null = null, visible = true) {
  return render(<PickSurface pick={value} image={null} zoomPercent={100} pageOrigin={() => origin} visible={visible} pageUrl="https://example.test/docs/pricing.html" />)
}

describe('pageNameOf (#530 slice 6, context box place)', () => {
  it('names the page by the last part of its path, else its host; nothing for no address or a bad one', () => {
    expect(pageNameOf('https://example.test/docs/pricing.html')).toBe('pricing.html')
    expect(pageNameOf('https://example.test/docs/')).toBe('docs')
    expect(pageNameOf('https://example.test/')).toBe('example.test')
    expect(pageNameOf('https://example.test/a%20b')).toBe('a b')
    expect(pageNameOf(null)).toBe('')
    expect(pageNameOf('')).toBe('')
    expect(pageNameOf('not a url')).toBe('')
  })
})

describe('menuAnchor (plan D12)', () => {
  it('a pointer confirm opens at the press point, from the page view origin', () => {
    expect(menuAnchor({ ...CAPTURE, pickPoint: { x: 30, y: 40 } }, AREA, 800, 100, { left: 60, top: 120 })).toEqual({ x: 90, y: 160 })
  })

  it('at a width preset narrower than the area, from the page view centred in it', () => {
    // A 400px page in the 800px area: the view starts 200px in.
    expect(menuAnchor({ ...CAPTURE, pickPoint: { x: 30, y: 40 } }, AREA, 400, 100, { left: 60, top: 120 })).toEqual({ x: 290, y: 160 })
  })

  it('without the view origin the page area stands in for it', () => {
    expect(menuAnchor({ ...CAPTURE, pickPoint: { x: 30, y: 40 } }, AREA, 800, 100, null)).toEqual({ x: 80, y: 140 })
  })

  it('a key confirm opens at the outline\'s lower-left corner on the still image', () => {
    // box 10,20 176×32 at 100 % on an 800px still filling the area: corner at (10, 52).
    expect(menuAnchor(CAPTURE, AREA, 800, 100, { left: 0, top: 0 })).toEqual({ x: 60, y: 152 })
  })

  it('scales the corner with the drawn zoom', () => {
    expect(menuAnchor(CAPTURE, AREA, 800, 50, null)).toEqual({ x: 55, y: 126 })
  })
})

describe('drawnPageWidth (plan D12, #530 D14)', () => {
  it('reads the still that is up, in CSS px', () => {
    expect(drawnPageWidth({ width: 800 }, { width: 400 }, 1000, 2)).toBe(400)
  })

  it('with no still up (the menu layer draws the menu over the live page), reads the capture\'s own still', () => {
    // A Phone view 390 CSS px wide in a 1000px area at DPR 2: not the whole area, or the menu lands 305px left.
    expect(drawnPageWidth(null, { width: 780 }, 1000, 2)).toBe(390)
  })

  it('falls back to the area when the capture has an empty still', () => {
    expect(drawnPageWidth(null, { width: 0 }, 1000, 1)).toBe(1000)
  })
})

describe('PickSurface', () => {
  beforeEach(() => {
    const root = document.createElement('div')
    root.id = 'portal-root'
    document.body.appendChild(root)
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders nothing without a capture or a surface', () => {
    const { container } = renderIn(pick({ surface: 'none' }))
    expect(container).toBeEmptyDOMElement()
    renderIn(pick({ tab: { ...IDLE_PICK, on: true } }))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens the Select menu for the held capture, routes a choice and closes on Esc', () => {
    const value = pick()
    renderIn(value, null)
    const menu = screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)
    expect(menu).toHaveAccessibleName('button.cta, 176 by 32')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ask' }))
    expect(value.choose).toHaveBeenCalledWith('ask')
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Explain' }), { key: 'Escape' })
    expect(value.close).toHaveBeenCalledWith('esc')
  })

  it('#530 slice 6: shows the shared modal prompt dialog for a dialog action – the action\'s words, the context box, the draft, send and cancel', async () => {
    const key = browserDraftKey(TAB, SUMMARY, 'change')
    usePromptDraftStore.getState().set(key, 'Blue')
    onTestFinished(() => usePromptDraftStore.getState().forgetTab(TAB))
    const value = pick({ surface: 'dialog', dialogAction: 'change' })
    renderIn(value)
    const dialog = screen.getByRole('dialog', { name: 'Change' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.queryByRole('menu')).toBeNull()
    const box = screen.getByTestId(CONTEXT_BOX_TEST_ID)
    expect(box).toHaveTextContent('button.cta')
    expect(box).toHaveTextContent('176 × 32 · pricing.html')
    const field = screen.getByRole('textbox', { name: 'What should change' })
    expect(field).toHaveValue('Blue')
    fireEvent.change(field, { target: { value: 'Bluer' } })
    expect(usePromptDraftStore.getState().get(key)).toBe('Bluer')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    })
    expect(value.sendFromDialog).toHaveBeenCalledWith('change', 'Bluer')
    // The send went: the draft is cleared.
    expect(usePromptDraftStore.getState().drafts.has(key)).toBe(false)
  })

  it('#530 a pick for a selection: the menu and the dialog\'s context box name the selected text', () => {
    const selected = { ...SUMMARY, selection: 'Dark mode' }
    const { unmount } = renderIn(pick({}, { summary: selected }), null)
    expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toHaveAccessibleName('Selected text “Dark mode”')
    unmount()
    renderIn(pick({ surface: 'dialog', dialogAction: 'ask' }, { summary: selected }))
    expect(screen.getByTestId(CONTEXT_BOX_TEST_ID)).toHaveTextContent('Selected text “Dark mode”')
  })

  it('Cancel closes the pick with cancel and keeps the draft', () => {
    const key = browserDraftKey(TAB, SUMMARY, 'ask')
    onTestFinished(() => usePromptDraftStore.getState().forgetTab(TAB))
    const value = pick({ surface: 'dialog', dialogAction: 'ask' })
    renderIn(value)
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: 'why?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(value.close).toHaveBeenCalledWith('cancel')
    expect(usePromptDraftStore.getState().get(key)).toBe('why?')
  })

  it('passes the navigation since the pick to the dialog, and hides it with its tab', () => {
    const value = pick({ surface: 'dialog', dialogAction: 'ask' }, { afterNavigation: 'reload' })
    const { rerender } = renderIn(value)
    expect(screen.getByRole('status')).toHaveTextContent(PAGE_RELOADED_NOTE)
    rerender(<PickSurface pick={value} image={null} zoomPercent={100} pageOrigin={() => null} visible={false} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('PickSurface – Add comment (#530 slice 13)', () => {
  const ENABLED = {
    state: 'enabled' as const,
    draftKey: 'c'.repeat(32),
    displayPath: 'site/page.html',
    filePath: '/project/site/page.html',
    target: { tag: 'button', classes: ['cta'], line: 12, excerpt: '<button class="cta">' }
  }
  const addItem = () => screen.queryByTestId(COMMENT_TEST_IDS.COMMENT_MENU_ADD)
  beforeEach(() => {
    const root = document.createElement('div')
    root.id = 'portal-root'
    document.body.appendChild(root)
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('shows no Add comment on a page that is no project file: the menu starts with Explain', () => {
    renderIn(pick())
    expect(addItem()).toBeNull()
    expect(screen.getAllByRole('menuitem')[0]).toHaveAccessibleName('Explain')
  })

  it('greys Add comment out with no reason line for an element not in the file', () => {
    renderIn(pick({}, { summary: { ...SUMMARY, comment: { state: 'unavailable' } } }))
    const item = addItem()
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).not.toHaveAttribute('aria-describedby')
    expect(item?.textContent).toBe('Add comment')
  })

  it('opens the comment window from an enabled Add comment', () => {
    const value = pick({}, { summary: { ...SUMMARY, comment: ENABLED } })
    renderIn(value)
    fireEvent.click(addItem()!)
    expect(value.openComment).toHaveBeenCalledTimes(1)
  })

  it('shows the comment window for the open comment dialog, named and placed as main read the file', () => {
    useGlobalSettingsStore.setState({ settings: { comments: { authorName: 'Ada', identityNoticeSeen: true } } as never })
    onTestFinished(() => useGlobalSettingsStore.setState({ settings: null }))
    renderIn(pick({ surface: 'dialog', commentOpen: true }, { summary: { ...SUMMARY, comment: ENABLED } }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('site/page.html, line 12')
  })

  it('shows nothing for the comment dialog while the tab is hidden', () => {
    renderIn(pick({ surface: 'dialog', commentOpen: true }, { summary: { ...SUMMARY, comment: ENABLED } }), null, false)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
