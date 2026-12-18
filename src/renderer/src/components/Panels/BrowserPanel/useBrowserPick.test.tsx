// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { DockviewApi } from 'dockview'

const gateway = vi.hoisted(() => ({
  pickMode: vi.fn(),
  closePick: vi.fn(),
  pickSurface: vi.fn(),
  writeCapture: vi.fn(),
  discardCaptureFiles: vi.fn(),
  addComment: vi.fn()
}))
const still = vi.hoisted(() => ({ release: vi.fn() }))
const send = vi.hoisted(() => ({ sendCapture: vi.fn() }))
const toasts = vi.hoisted(() => ({ showErrorToast: vi.fn(), showInfoToast: vi.fn() }))
const files = vi.hoisted(() => ({ openFileInPanel: vi.fn() }))
const prompts = vi.hoisted(() => ({ executePromptTemplate: vi.fn() }))
const activity = vi.hoisted(() => ({ setActivePanel: vi.fn() }))
const sendToast = vi.hoisted(() => ({ showSendProblem: vi.fn() }))
vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../../services/browser/browserStill', () => ({ browserStill: still, PICK_STILL_HOLDER: 'pick' }))
vi.mock('./browserSend', async importOriginal => ({ ...(await importOriginal<typeof import('./browserSend')>()), sendCapture: send.sendCapture }))
vi.mock('../../../utils/toastHelpers', () => toasts)
vi.mock('../../../services/prompts/sendToast', () => sendToast)
vi.mock('../../../utils/openFileInPanel', () => files)
vi.mock('../../../utils/panelUtils', () => prompts)
vi.mock('../../../stores/useActivityBarStore', () => ({ useActivityBarStore: { getState: () => activity } }))
vi.mock('../../../utils/logger', () => ({ logger: { warn: vi.fn(), debug: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { IDLE_PICK, useBrowserPickStore, type PickSummary } from '../../../stores/useBrowserPickStore'
import type { PickEvent } from '../../../../../shared/ipc/browser-tab-schema'
import { targetView, type TargetStatus } from '../../../services/prompts/sendWords'
import { PROFILE_TOAST, browserDraftKey, useBrowserPick, type BrowserPick, type UseBrowserPickOptions } from './useBrowserPick'
import { usePromptDraftStore } from '../../../stores/usePromptDraftStore'
import { PickSurface } from './PickSurface'
import type { BrowserTarget } from './useBrowserTarget'

const TAB = 'browser-tab-1'
const CAPTURE = 'a'.repeat(32)
const SUMMARY: PickSummary = {
  name: 'button.cta',
  size: '176 × 32',
  ancestors: ['html', 'body', 'button.cta'],
  box: { x: 10, y: 20, width: 176, height: 32 },
  atTop: false,
  atStart: true,
  gone: false,
  changedAfterPick: false
}
const CAPTURED: PickEvent = { tabId: TAB, kind: 'captured', captureId: CAPTURE, still: new Uint8Array(4), stillWidth: 1, stillHeight: 1, summary: SUMMARY }

function makeTarget(status: TargetStatus = { kind: 'agent', process: 'claude' }, name: string | null = 'Terminal'): BrowserTarget {
  return { terminalId: name === null ? null : 'terminal-1', terminalName: name, status, view: targetView(name, status), refresh: vi.fn() }
}

let project = 0
function setup(overrides: Partial<UseBrowserPickOptions> = {}) {
  const focusPage = vi.fn()
  const options: UseBrowserPickOptions = {
    tabId: TAB,
    live: true,
    target: makeTarget(),
    containerApi: {} as DockviewApi,
    projectPath: `/projects/p${++project}`,
    focusPage,
    ...overrides
  }
  const view = renderHook((props: UseBrowserPickOptions) => useBrowserPick(props), { initialProps: options })
  return { ...view, options, focusPage }
}

const capture = (): void => act(() => useBrowserPickStore.getState().apply(CAPTURED))
const pageChanged = (navigation?: 'reload' | 'elsewhere'): void =>
  act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'ended', reason: 'pageChanged', ...(navigation === undefined ? {} : { navigation }) }))
const modeOn = (): void => act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: true }))
const pickTab = () => useBrowserPickStore.getState().byTab.get(TAB) ?? IDLE_PICK
const flush = async (): Promise<void> => {
  await act(async () => undefined)
}

describe('useBrowserPick', () => {
  beforeEach(() => {
    for (const fn of Object.values(gateway)) fn.mockReset().mockResolvedValue(undefined)
    for (const fn of [still.release, send.sendCapture, toasts.showErrorToast, toasts.showInfoToast, files.openFileInPanel, activity.setActivePanel]) fn.mockReset()
  })
  afterEach(() => {
    useBrowserPickStore.getState().forget(TAB)
    usePromptDraftStore.getState().forgetTab(TAB)
  })

  it('does not re-render the panel for a hover or a key outline: neither is in what it subscribes to (performance review)', () => {
    let renders = 0
    const { result } = renderHook(() => {
      renders++
      return useBrowserPick({ tabId: TAB, live: true, target: makeTarget(), containerApi: {} as DockviewApi, projectPath: null, focusPage: vi.fn() })
    })
    modeOn()
    const before = renders
    const tab = result.current.tab
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'highlight', label: 'a.link · 40 × 12' }))
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'highlight', label: 'div.card · 320 × 200', byKey: true }))
    expect(renders).toBe(before)
    expect(result.current.tab).toBe(tab)
    expect(result.current.tab).not.toHaveProperty('label')
    expect(result.current.tab).not.toHaveProperty('keyLabel')
  })

  it('refuses the toggle without a live page with the load-a-page note', () => {
    const { result } = setup({ live: false })
    act(() => result.current.togglePick())
    expect(gateway.pickMode).not.toHaveBeenCalled()
    expect(pickTab().note).toBe('loadAPage')
  })

  it('toggles Select mode, opens the Select menu on a capture, and with a capture held closes it as the toolbar', () => {
    const { result } = setup()
    act(() => result.current.togglePick())
    expect(gateway.pickMode).toHaveBeenCalledWith(TAB, true)
    capture()
    expect(result.current.surface).toBe('menu')
    act(() => result.current.togglePick())
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'toolbar' })
    expect(result.current.surface).toBe('none')
    expect(still.release).toHaveBeenCalledWith(TAB, 'pick')
  })

  it('refreshes the target as the capture arrives – the dialog\'s context box reads it (#530 slice 6)', () => {
    const target = makeTarget({ kind: 'shell', process: 'zsh' })
    const { result } = setup({ target })
    capture()
    expect(target.refresh).toHaveBeenCalled()
    expect(result.current).not.toHaveProperty('banner')
  })

  it('closes on Esc, tells main and returns focus to the page', () => {
    const { result, focusPage } = setup()
    capture()
    act(() => result.current.close('esc'))
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'esc' })
    expect(focusPage).toHaveBeenCalledOnce()
    expect(pickTab().capture).toBeNull()
  })

  describe('a click outside the DOM Select menu (closes as Esc, in the press\'s capture phase)', () => {
    /** Press on `target` while a document capture listener closes the menu, as the DOM menu does. */
    function pressClosing(target: Element, close: () => void, detail = 1): void {
      const onPress = (): void => close()
      document.addEventListener('mousedown', onPress, { capture: true })
      try {
        act(() => {
          target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, detail }))
        })
      } finally {
        document.removeEventListener('mousedown', onPress, { capture: true })
      }
    }

    afterEach(() => {
      document.body.replaceChildren()
    })

    /**
     * The browser panel as dockview draws it: a `tabindex="-1"` wrapper around the panel, holding the address bar
     * and the page area with its still picture.
     */
    function dockedPanel(): { pageArea: HTMLElement; still: HTMLElement; addressBar: HTMLInputElement } {
      const wrapper = document.body.appendChild(document.createElement('div'))
      wrapper.tabIndex = -1
      const addressBar = wrapper.appendChild(document.createElement('input'))
      addressBar.tabIndex = -1
      const pageArea = wrapper.appendChild(document.createElement('div'))
      const still = pageArea.appendChild(document.createElement('div'))
      return { pageArea, still, addressBar }
    }

    it('onto one of Erfana\'s controls (the address bar, tabindex -1, in the panel\'s wrapper): it keeps focus, the page is not asked', async () => {
      const panel = dockedPanel()
      const { result, focusPage } = setup({ pageArea: { current: panel.pageArea } })
      capture()
      await flush()
      pressClosing(panel.addressBar, () => result.current.close('esc'))
      await flush()
      expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'esc' })
      expect(focusPage).not.toHaveBeenCalled()
    })

    it('onto the page\'s still picture, inside the panel\'s focusable wrapper: the page gets the keyboard back', async () => {
      const panel = dockedPanel()
      const { result, focusPage } = setup({ pageArea: { current: panel.pageArea } })
      capture()
      await flush()
      pressClosing(panel.still, () => result.current.close('esc'))
      await flush()
      expect(focusPage).toHaveBeenCalledOnce()
    })

    it('025-FR-049: the second press of a double-click on the still picture closes nothing; a single press after it closes', async () => {
      const panel = dockedPanel()
      const { result, focusPage } = setup({ pageArea: { current: panel.pageArea } })
      capture()
      await flush()
      pressClosing(panel.still, () => result.current.close('esc'), 2)
      await flush()
      expect(gateway.closePick).not.toHaveBeenCalled()
      expect(result.current.surface).toBe('menu')
      expect(focusPage).not.toHaveBeenCalled()
      // The menu layer's name for the same press.
      pressClosing(panel.still, () => result.current.close('clickOutside'), 2)
      await flush()
      expect(gateway.closePick).not.toHaveBeenCalled()
      // A double-click elsewhere in Erfana still closes, and so does a single press on the picture.
      pressClosing(panel.still, () => result.current.close('esc'))
      await flush()
      expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'esc' })
    })

    it('a double-click\'s second press on one of Erfana\'s controls still closes the menu', async () => {
      const panel = dockedPanel()
      const { result } = setup({ pageArea: { current: panel.pageArea } })
      capture()
      await flush()
      pressClosing(panel.addressBar, () => result.current.close('esc'), 2)
      await flush()
      expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'esc' })
    })

    it('onto another panel\'s focusable area: focus goes there, the page is not asked', async () => {
      const panel = dockedPanel()
      const other = document.body.appendChild(document.createElement('div'))
      other.tabIndex = -1
      const blank = other.appendChild(document.createElement('div'))
      const { result, focusPage } = setup({ pageArea: { current: panel.pageArea } })
      capture()
      await flush()
      pressClosing(blank, () => result.current.close('esc'))
      await flush()
      expect(focusPage).not.toHaveBeenCalled()
    })

    it('the menu layer\'s close after a click on the address bar (focus already there): the page is not asked', async () => {
      const panel = dockedPanel()
      const { result, focusPage } = setup({ pageArea: { current: panel.pageArea } })
      capture()
      await flush()
      // The layer's dismissal arrives over IPC after the press, its recorded target long gone.
      panel.addressBar.focus()
      const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
      onTestFinished(() => hasFocus.mockRestore())
      act(() => result.current.close('clickOutside'))
      await flush()
      expect(focusPage).not.toHaveBeenCalled()
    })

    it('the menu layer\'s close for a press on the live page (Erfana\'s document unfocused): the page gets the keyboard', async () => {
      const panel = dockedPanel()
      const { result, focusPage } = setup({ pageArea: { current: panel.pageArea } })
      capture()
      await flush()
      panel.addressBar.focus()
      const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
      onTestFinished(() => hasFocus.mockRestore())
      act(() => result.current.close('clickOutside'))
      await flush()
      expect(focusPage).toHaveBeenCalledOnce()
    })

    it('the menu layer\'s close landing right after a press on the address bar, before focus moved: the press decides, the page is not asked', async () => {
      const panel = dockedPanel()
      const { result, focusPage } = setup({ pageArea: { current: panel.pageArea } })
      capture()
      await flush()
      const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
      onTestFinished(() => hasFocus.mockRestore())
      // The press is recorded; its focus change and the layer's IPC both still to come.
      act(() => {
        panel.addressBar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
        result.current.close('clickOutside')
      })
      await flush()
      expect(focusPage).not.toHaveBeenCalled()
    })

    it('the menu layer\'s close right after a press on the still picture, an earlier control still focused: the page gets the keyboard', async () => {
      const panel = dockedPanel()
      const { result, focusPage } = setup({ pageArea: { current: panel.pageArea } })
      capture()
      await flush()
      panel.addressBar.focus()
      const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
      onTestFinished(() => hasFocus.mockRestore())
      act(() => {
        panel.still.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
        result.current.close('clickOutside')
      })
      await flush()
      expect(focusPage).toHaveBeenCalledOnce()
    })

    it('an Esc after an earlier press on a control still hands focus to the page: the press is forgotten a task later', async () => {
      const { result, focusPage } = setup()
      capture()
      await flush()
      const button = document.body.appendChild(document.createElement('button'))
      act(() => {
        button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      })
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
      act(() => result.current.close('esc'))
      await flush()
      expect(focusPage).toHaveBeenCalledOnce()
    })

    it('Cancel pressed in its own dialog still hands focus to the page', async () => {
      const { result, focusPage } = setup()
      capture()
      await flush()
      const cancel = document.body.appendChild(document.createElement('button'))
      pressClosing(cancel, () => result.current.close('cancel'))
      await flush()
      expect(focusPage).toHaveBeenCalledOnce()
    })
  })

  it('plan D8, #530 QG A9: choosing Ask… tells main pickSurface at once and opens the dialog after its reply – the menu\'s close path never runs (#498)', async () => {
    let reply: () => void = () => undefined
    gateway.pickSurface.mockReturnValueOnce(new Promise<void>(resolve => (reply = resolve)))
    const { result, focusPage } = setup()
    capture()
    act(() => result.current.choose('ask'))
    expect(gateway.pickSurface).toHaveBeenCalledWith(TAB, CAPTURE, 'dialog')
    // Main hands the window the keyboard first; the modal dialog opens after.
    expect(result.current.surface).toBe('menu')
    // A second choice before the reply asks nothing more.
    act(() => result.current.choose('change'))
    expect(gateway.pickSurface).toHaveBeenCalledOnce()
    reply()
    await flush()
    expect(gateway.closePick).not.toHaveBeenCalled()
    expect(focusPage).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ surface: 'dialog', dialogAction: 'ask' })
    expect(pickTab().capture?.captureId).toBe(CAPTURE)
    expect(send.sendCapture).not.toHaveBeenCalled()
  })

  it('opens the dialog even when pickSurface fails – the dialog is the user\'s, main only follows', async () => {
    gateway.pickSurface.mockRejectedValueOnce(new Error('gone'))
    const { result } = setup()
    capture()
    act(() => result.current.choose('change'))
    await flush()
    expect(result.current).toMatchObject({ surface: 'dialog', dialogAction: 'change' })
  })

  it('#530 F11: keys a prompt draft per tab, element and action, and leaves drafts alone on every close (Esc and Cancel keep them)', async () => {
    expect(browserDraftKey(TAB, SUMMARY, 'ask')).toBe(`${TAB}|html > body > button.cta|browser-ask`)
    expect(browserDraftKey(TAB, SUMMARY, 'change')).not.toBe(browserDraftKey(TAB, SUMMARY, 'ask'))
    // The chain ends at the element itself, so another element is another key; no chain, its name.
    expect(browserDraftKey(TAB, { ...SUMMARY, ancestors: ['html', 'body', 'a.link'] }, 'ask')).toBe(`${TAB}|html > body > a.link|browser-ask`)
    expect(browserDraftKey(TAB, { ...SUMMARY, ancestors: [] }, 'ask')).toBe(`${TAB}|button.cta|browser-ask`)
    const key = browserDraftKey(TAB, SUMMARY, 'change')
    usePromptDraftStore.getState().set(key, 'label cut off')
    const { result } = setup()
    capture()
    act(() => result.current.choose('change'))
    await flush()
    act(() => result.current.close('tabHidden'))
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'tabHidden' })
    expect(result.current.surface).toBe('none')
    capture()
    act(() => result.current.choose('change'))
    await flush()
    act(() => result.current.close('cancel'))
    expect(usePromptDraftStore.getState().get(key)).toBe('label cut off')
  })

  it('closes the Select menu on a page change with the select-again note, but keeps the dialog (025-FR-053)', async () => {
    const { result } = setup()
    capture()
    pageChanged('reload')
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'cancel' })
    expect(pickTab()).toMatchObject({ capture: null, note: 'pageChanged' })
    expect(result.current.surface).toBe('none')

    capture()
    act(() => result.current.choose('change'))
    await flush()
    gateway.closePick.mockClear()
    pageChanged('elsewhere')
    expect(result.current.surface).toBe('dialog')
    expect(pickTab().capture?.afterNavigation).toBe('elsewhere')
    expect(gateway.closePick).not.toHaveBeenCalled()
  })

  it('plan D32: after a reload the dialog still sends the held capture', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'sent', contextPath: 'c.md' })
    const { result } = setup()
    capture()
    act(() => result.current.choose('ask'))
    await flush()
    pageChanged('reload')
    let answer: unknown
    await act(async () => {
      answer = await result.current.sendFromDialog('ask', 'why?')
    })
    expect(answer).toBeNull()
    expect(send.sendCapture.mock.calls[0][1]).toMatchObject({ captureId: CAPTURE, action: 'ask', instruction: 'why?' })
    expect(result.current.surface).toBe('none')
    expect(toasts.showErrorToast).not.toHaveBeenCalled()
  })

  it('plan D32: after another address Send answers "select again", closes the dialog, releases the capture and keeps the text as a draft', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'failed', reason: 'The page changed – select the element again' })
    const { result, focusPage } = setup()
    capture()
    act(() => result.current.choose('change'))
    await flush()
    pageChanged('elsewhere')
    let answer: unknown
    await act(async () => {
      answer = await result.current.sendFromDialog('change', 'Make it blue')
    })
    // The dialog keeps the draft: nothing was sent.
    expect(answer).toEqual({ keepDraft: true })
    expect(toasts.showErrorToast).toHaveBeenCalledWith(
      "Couldn't send to your agent",
      'The page changed – select the element again. Nothing was sent, and your text is kept for the next dialog.'
    )
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'cancel' })
    expect(result.current.surface).toBe('none')
    expect(pickTab().capture).toBeNull()
    expect(focusPage).toHaveBeenCalled()
  })

  describe('focus when a page change closes the menu (WCAG 2.4.3)', () => {
    /** A stand-in for the menu's DOM: a focusable item inside an `.erf-brw-select-surface` root. */
    function mountMenuDom(): { root: HTMLDivElement; item: HTMLButtonElement } {
      const root = document.createElement('div')
      root.className = 'context-menu erf-brw-select-surface'
      const item = document.createElement('button')
      root.append(item)
      document.body.append(root)
      return { root, item }
    }

    it('moves focus to the page area when focus was inside the menu', () => {
      const { root, item } = mountMenuDom()
      const { focusPage } = setup()
      capture()
      act(() => item.focus())
      // React removes the menu with its focused item in the same commit; focus falls to the body.
      root.remove()
      pageChanged('elsewhere')
      expect(focusPage).toHaveBeenCalledTimes(1)
    })

    it('also when the menu took focus as it opened, before the hook listened', () => {
      const { root, item } = mountMenuDom()
      item.focus()
      const { focusPage } = setup()
      capture()
      root.remove()
      pageChanged('reload')
      expect(focusPage).toHaveBeenCalledTimes(1)
    })

    it('leaves focus alone when it had moved out of the menu', () => {
      const { root, item } = mountMenuDom()
      const elsewhere = document.createElement('input')
      document.body.append(elsewhere)
      const { focusPage } = setup()
      capture()
      act(() => item.focus())
      act(() => elsewhere.focus())
      root.remove()
      pageChanged('reload')
      expect(focusPage).not.toHaveBeenCalled()
      elsewhere.remove()
    })
  })

  it('plan D24: after a send nothing visible appears – no toast, no notice – the polite region gets the sentence, and focus goes to the page', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'sent', contextPath: '.erfana/browser/captures/c.md' })
    const { result, focusPage } = setup()
    capture()
    act(() => result.current.choose('explain'))
    expect(result.current.busy).toBe('explain')
    expect(result.current.surface).toBe('menu')
    await flush()
    expect(send.sendCapture.mock.calls[0][1]).toMatchObject({ tabId: TAB, captureId: CAPTURE, terminalId: 'terminal-1', action: 'explain', instruction: '' })
    expect(send.sendCapture.mock.calls[0][1]).not.toHaveProperty('sendAnyway')
    expect(result.current).toMatchObject({ busy: null, surface: 'none', lastCapture: '.erfana/browser/captures/c.md' })
    expect(result.current.sent).toEqual({ text: 'Sent Explain to Terminal', seq: 1 })
    expect(result.current).not.toHaveProperty('notice')
    expect(toasts.showInfoToast).not.toHaveBeenCalled()
    expect(toasts.showErrorToast).not.toHaveBeenCalled()
    expect(focusPage).toHaveBeenCalled()

    // The same sentence again is a new announcement.
    capture()
    act(() => result.current.choose('explain'))
    await flush()
    expect(result.current.sent).toEqual({ text: 'Sent Explain to Terminal', seq: 2 })
  })

  it('M28: the profile toast shows once, on the first Select-mode turn-on in a project – never after a send', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'sent', contextPath: 'c.md' })
    const { result } = setup()
    expect(toasts.showInfoToast).not.toHaveBeenCalled()
    modeOn()
    expect(toasts.showInfoToast).toHaveBeenCalledExactlyOnceWith(PROFILE_TOAST.title, PROFILE_TOAST.body)
    capture()
    act(() => result.current.choose('explain'))
    await flush()
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: false }))
    modeOn()
    expect(toasts.showInfoToast).toHaveBeenCalledOnce()
  })

  it('M28: another project gets its own one-time toast; no project, none', () => {
    const first = setup({ projectPath: '/projects/once-a' })
    modeOn()
    first.unmount()
    useBrowserPickStore.getState().forget(TAB)
    setup({ projectPath: '/projects/once-b' })
    modeOn()
    expect(toasts.showInfoToast).toHaveBeenCalledTimes(2)
    useBrowserPickStore.getState().forget(TAB)
    setup({ projectPath: null })
    modeOn()
    expect(toasts.showInfoToast).toHaveBeenCalledTimes(2)
  })

  it('passes the deps through to main and the prompt template', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'failed', reason: 'x' })
    const { result } = setup()
    capture()
    act(() => result.current.choose('explain'))
    await flush()
    const deps = send.sendCapture.mock.calls[0][0]
    await deps.writeCapture({ captureId: CAPTURE, terminalId: 'terminal-1' })
    expect(gateway.writeCapture).toHaveBeenCalledWith({ captureId: CAPTURE, terminalId: 'terminal-1', tabId: TAB })
    await deps.discardCaptureFiles(TAB, CAPTURE)
    expect(gateway.discardCaptureFiles).toHaveBeenCalledWith(TAB, CAPTURE)
    await deps.closeSent(TAB, CAPTURE)
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'sent' })
    deps.executePrompt('browser-explain', { contextRef: 'c' }, 'terminal-1')
    expect(prompts.executePromptTemplate).toHaveBeenCalledWith('browser-explain', { contextRef: 'c' }, {
      terminalId: 'terminal-1',
      openPanel: false,
      reveal: 'withoutFocus',
      showToast: false
    })
  })

  it('plan D31: a failed Explain is a toast with the retry words; the menu and the capture stay', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'failed', reason: 'The terminal closed' })
    const { result } = setup()
    capture()
    act(() => result.current.choose('explain'))
    await flush()
    expect(toasts.showErrorToast).toHaveBeenCalledWith("Couldn't send to your agent", 'The terminal closed. Nothing was sent – choose Explain to try again.')
    expect(result.current).toMatchObject({ surface: 'menu', busy: null })
    expect(pickTab().capture?.captureId).toBe(CAPTURE)
    expect(gateway.closePick).not.toHaveBeenCalled()
  })

  it('QG-8 #1: the busy menu is drawn before the send starts, so a refusal that answers at once still changes the items', async () => {
    let busyAtSend: string | null = 'not called'
    send.sendCapture.mockImplementationOnce(() => {
      busyAtSend = result.current.busy
      return Promise.resolve({ kind: 'guard', guard: { kind: 'shell', process: 'zsh' } })
    })
    const { result } = setup()
    capture()
    act(() => result.current.choose('explain'))
    expect(busyAtSend).toBe('explain')
    await flush()
    expect(result.current).toMatchObject({ surface: 'menu', busy: null })
  })

  it('#530 T1: a guard after Explain is the send-problem toast from the menu – no dialog opens, nothing is asked', async () => {
    send.sendCapture.mockResolvedValueOnce({ kind: 'guard', guard: { kind: 'shell', process: 'zsh' } })
    const { result } = setup()
    capture()
    act(() => result.current.choose('explain'))
    await flush()
    expect(gateway.pickSurface).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ surface: 'menu', busy: null })
    expect(sendToast.showSendProblem).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'error', title: 'Prompt not sent' }))
    expect(send.sendCapture.mock.calls[0][1]).not.toHaveProperty('sendAnyway')
  })

  it('#530 slice 6: the browser dialog is the shared modal prompt dialog, and a guard there stays in it under the field – no Send anyway', async () => {
    const real = await vi.importActual<typeof import('./browserSend')>('./browserSend')
    send.sendCapture.mockImplementation(real.sendCapture)
    gateway.writeCapture.mockResolvedValueOnce({ guard: { kind: 'shell', process: 'zsh' } })
    let pick: BrowserPick | null = null
    function Harness(props: UseBrowserPickOptions): JSX.Element {
      const value = useBrowserPick(props)
      pick = value
      return <PickSurface pick={value} image={null} zoomPercent={100} pageOrigin={() => null} visible pageUrl="https://example.test/pricing" />
    }
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.append(portalRoot)
    onTestFinished(() => portalRoot.remove())
    render(<Harness tabId={TAB} live target={makeTarget()} containerApi={{} as DockviewApi} projectPath={null} focusPage={vi.fn()} />)
    capture()
    act(() => pick!.choose('ask'))
    await flush()
    const dialog = screen.getByRole('dialog', { name: 'Ask' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: 'why is it cut off?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await flush()
    expect(gateway.writeCapture).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, terminalId: 'terminal-1' })
    expect(screen.getByRole('alert')).toHaveTextContent('Prompt not sent. Terminal shows a shell with nothing running. Start your agent there, then send again.')
    expect(screen.queryByRole('button', { name: 'Send anyway' })).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('why is it cut off?')
    expect(sendToast.showSendProblem).not.toHaveBeenCalled()
  })

  it('#530: Cancel in the dialog asks for the page only after the dialog gave focus back to its opener – a request made before read that move as the user\'s and was dropped', async () => {
    let pick: BrowserPick | null = null
    function Harness(props: UseBrowserPickOptions): JSX.Element {
      const value = useBrowserPick(props)
      pick = value
      return <PickSurface pick={value} image={null} zoomPercent={100} pageOrigin={() => null} visible pageUrl="https://example.test/pricing" />
    }
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.append(portalRoot)
    onTestFinished(() => portalRoot.remove())
    // Over the menu layer the window's focus is on the tab's Select button when the dialog opens.
    const opener = document.createElement('button')
    opener.textContent = 'Select'
    document.body.append(opener)
    onTestFinished(() => opener.remove())
    const focusedAtRequest: Array<Element | null> = []
    const focusPage = vi.fn(() => {
      focusedAtRequest.push(document.activeElement)
    })
    let reply: () => void = () => undefined
    gateway.pickSurface.mockReturnValueOnce(new Promise<void>(resolve => (reply = resolve)))
    render(<Harness tabId={TAB} live target={makeTarget()} containerApi={{} as DockviewApi} projectPath={null} focusPage={focusPage} />)
    capture()
    act(() => pick!.choose('ask'))
    // The layer's menu is not in this document: main hands the window the keys, and its focus is the Select button.
    opener.focus()
    reply()
    await flush()
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    cancel.focus()
    fireEvent.click(cancel)
    await flush()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'cancel' })
    expect(focusPage).toHaveBeenCalledOnce()
    expect(focusedAtRequest).toEqual([opener])
  })

  it('#530: a close\'s request for the page belongs to its capture – a new capture arriving with it forgets the request', () => {
    const { result, focusPage } = setup()
    capture()
    const next = 'b'.repeat(32)
    act(() => {
      result.current.close('esc')
      useBrowserPickStore.getState().apply({ ...CAPTURED, captureId: next } as PickEvent)
    })
    expect(focusPage).not.toHaveBeenCalled()
    // The new capture closes from the toolbar, which keeps focus there: the old request must not fire now.
    act(() => result.current.close('toolbar'))
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('QG L3: a prompt pasted with its Enter held back closes like a send – the dialog goes, focus to the page – then warns "Prompt pasted, not sent"', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'pasted', contextPath: '.erfana/browser/captures/c.md' })
    const { result, focusPage } = setup()
    capture()
    act(() => result.current.choose('change'))
    await flush()
    let answer: unknown
    await act(async () => {
      answer = await result.current.sendFromDialog('change', 'make it blue')
    })
    expect(answer).toBeNull()
    expect(result.current).toMatchObject({ surface: 'none', busy: null, lastCapture: '.erfana/browser/captures/c.md' })
    expect(result.current.sent).toBeNull()
    expect(focusPage).toHaveBeenCalled()
    expect(sendToast.showSendProblem).toHaveBeenCalledExactlyOnceWith({
      type: 'warning',
      title: 'Prompt pasted, not sent',
      message: 'Terminal has the prompt, but Enter did not reach it. Press Enter in the terminal to send it.'
    })
    expect(focusPage.mock.invocationCallOrder[0]).toBeLessThan(sendToast.showSendProblem.mock.invocationCallOrder[0])
    expect(toasts.showErrorToast).not.toHaveBeenCalled()
  })

  it('#dialog-send-error: a guard in the dialog is its inline error – no toast, no second pickSurface', async () => {
    send.sendCapture.mockResolvedValueOnce({ kind: 'guard', guard: { kind: 'noTerminal' } })
    const { result } = setup()
    capture()
    act(() => result.current.choose('ask'))
    await flush()
    let answer: unknown
    await act(async () => {
      answer = await result.current.sendFromDialog('ask', 'why?')
    })
    expect(answer).toEqual({ error: 'Prompt not sent. No terminal is open. Open one, start your agent, then send again.' })
    expect(gateway.pickSurface).toHaveBeenCalledTimes(1)
    expect(sendToast.showSendProblem).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ surface: 'dialog', dialogAction: 'ask' })
  })

  it('ignores the user\'s closes while a send waits for Enter, but a hidden tab still closes (round-3 UX review)', async () => {
    let finish: (value: { kind: 'failed'; reason: string }) => void = () => undefined
    send.sendCapture.mockReturnValue(new Promise(resolve => (finish = resolve)))
    const { result } = setup()
    capture()
    act(() => result.current.choose('explain'))
    expect(result.current.busy).toBe('explain')
    // A second choice while busy sends nothing more.
    act(() => result.current.choose('explain'))
    expect(send.sendCapture).toHaveBeenCalledOnce()
    for (const reason of ['esc', 'cancel', 'clickOutside', 'toolbar'] as const) act(() => result.current.close(reason))
    expect(gateway.closePick).not.toHaveBeenCalled()
    expect(pickTab().capture).not.toBeNull()
    act(() => result.current.close('tabHidden'))
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'tabHidden' })
    finish({ kind: 'failed', reason: 'Disk full' })
    await flush()
  })

  it('sends a dialog action with its text; a failure is the dialog\'s inline error with the retry words', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'failed', reason: 'Disk full' })
    const { result } = setup()
    capture()
    act(() => result.current.choose('change'))
    await flush()
    let answer: unknown
    await act(async () => {
      answer = await result.current.sendFromDialog('change', 'Make it blue')
    })
    expect(send.sendCapture.mock.calls[0][1]).toMatchObject({ action: 'change', instruction: 'Make it blue' })
    expect(answer).toEqual({ error: 'Prompt not sent. Disk full. Press Send to try again.' })
    expect(toasts.showErrorToast).not.toHaveBeenCalled()
    expect(result.current.surface).toBe('dialog')
  })

  it('opens a capture under the project root, and says so when the editor is not ready', () => {
    files.openFileInPanel.mockReturnValueOnce({}).mockReturnValueOnce(undefined)
    const { result } = setup({ projectPath: '/projects/site/' })
    act(() => result.current.openCapture('.erfana/browser/captures/c.md'))
    expect(files.openFileInPanel).toHaveBeenCalledWith({}, '/projects/site/.erfana/browser/captures/c.md')
    act(() => result.current.openCapture('.erfana/browser/captures/c.md'))
    expect(toasts.showErrorToast).toHaveBeenCalledWith("Couldn't open the capture", 'The editor is not ready.')
  })

  it('joins a Windows project root with \\ through joinPath – a UNC root too – and does nothing without a project', () => {
    files.openFileInPanel.mockReturnValue({})
    // The separator is the platform's, never guessed from the root (code review, spec 025).
    const host = window as unknown as { api?: unknown }
    const saved = host.api
    host.api = { utils: { getPlatform: () => 'win32' } }
    try {
      const { result, rerender, options } = setup({ projectPath: 'C:\\work\\site' })
      act(() => result.current.openCapture('.erfana/browser/captures/c.md'))
      expect(files.openFileInPanel).toHaveBeenCalledWith({}, 'C:\\work\\site\\.erfana\\browser\\captures\\c.md')
      rerender({ ...options, projectPath: '\\\\srv\\share/site' })
      act(() => result.current.openCapture('.erfana/browser/captures/c.md'))
      expect(files.openFileInPanel).toHaveBeenLastCalledWith({}, '\\\\srv\\share/site\\.erfana\\browser\\captures\\c.md')
      rerender({ ...options, projectPath: null })
      act(() => result.current.openCapture('x.md'))
      expect(files.openFileInPanel).toHaveBeenCalledTimes(2)
    } finally {
      host.api = saved
    }
  })

  it('offers no refine, back, notice or target chooser any more (#509, plan D34)', () => {
    const { result } = setup({ tabId: null })
    for (const gone of ['refine', 'back', 'notice', 'dismissNotice', 'targetChosenAgain', 'showTerminal', 'returnAction', 'banner', 'bannerAction', 'draft', 'setDraft']) {
      expect(result.current, gone).not.toHaveProperty(gone)
    }
    act(() => result.current.togglePick())
    act(() => result.current.close('esc'))
    act(() => result.current.choose('ask'))
    expect(gateway.pickMode).not.toHaveBeenCalled()
    expect(gateway.closePick).not.toHaveBeenCalled()
    expect(gateway.pickSurface).not.toHaveBeenCalled()
  })

  it('#530 slice 13: Add comment opens the comment dialog after pickSurface, saves with the tab and the capture only, and a saved comment releases the capture like a send', async () => {
    const { result, focusPage } = setup()
    capture()
    act(() => result.current.openComment())
    expect(gateway.pickSurface).toHaveBeenCalledWith(TAB, CAPTURE, 'dialog')
    await flush()
    expect(result.current.surface).toBe('dialog')
    expect(result.current.commentOpen).toBe(true)
    expect(result.current.dialogAction).toBeNull()

    gateway.addComment.mockResolvedValueOnce({ ok: true, threadKey: null })
    const sel = { exact: 'Buy', prefix: '', suffix: '' }
    expect(await result.current.saveComment('Make it bold', sel)).toEqual({ ok: true, threadKey: null })
    expect(gateway.addComment).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, text: 'Make it bold', sel })

    act(() => result.current.commentSaved('site/page.html'))
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'sent' })
    expect(result.current.sent?.text).toBe('Comment saved to site/page.html.')
    expect(result.current.surface).toBe('none')
    expect(focusPage).toHaveBeenCalled()
  })

  it('#530 slice 13: the comment dialog stays through a page change – main refuses its save – and "Open in file" closes it and opens the file at the line', async () => {
    const { result } = setup()
    capture()
    act(() => result.current.openComment())
    await flush()
    pageChanged('elsewhere')
    expect(result.current.commentOpen).toBe(true)
    act(() => result.current.openCommentSource('/p/site/page.html', 12))
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'cancel' })
    expect(files.openFileInPanel).toHaveBeenCalledWith(expect.anything(), '/p/site/page.html', { kind: 'editor', params: { initialLine: 12 } })
  })
})
