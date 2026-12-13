// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DockviewApi } from 'dockview'

const gateway = vi.hoisted(() => ({
  pickMode: vi.fn(),
  closePick: vi.fn(),
  pickSurface: vi.fn(),
  writeCapture: vi.fn(),
  discardCaptureFiles: vi.fn()
}))
const still = vi.hoisted(() => ({ release: vi.fn() }))
const send = vi.hoisted(() => ({ sendCapture: vi.fn() }))
const toasts = vi.hoisted(() => ({ showErrorToast: vi.fn(), showInfoToast: vi.fn() }))
const files = vi.hoisted(() => ({ openFileInPanel: vi.fn() }))
const prompts = vi.hoisted(() => ({ executePromptTemplate: vi.fn() }))
const activity = vi.hoisted(() => ({ setActivePanel: vi.fn() }))
vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../../services/browser/browserStill', () => ({ browserStill: still, PICK_STILL_HOLDER: 'pick' }))
vi.mock('./browserSend', async importOriginal => ({ ...(await importOriginal<typeof import('./browserSend')>()), sendCapture: send.sendCapture }))
vi.mock('../../../utils/toastHelpers', () => toasts)
vi.mock('../../../utils/openFileInPanel', () => files)
vi.mock('../../../utils/panelUtils', () => prompts)
vi.mock('../../../stores/useActivityBarStore', () => ({ useActivityBarStore: { getState: () => activity } }))
vi.mock('../../../utils/logger', () => ({ logger: { warn: vi.fn(), debug: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { IDLE_PICK, useBrowserPickStore, type PickSummary } from '../../../stores/useBrowserPickStore'
import type { PickEvent } from '../../../../../shared/ipc/browser-tab-schema'
import { targetView, type TargetStatus } from '../../terminalTarget/targetWords'
import { PROFILE_TOAST, useBrowserPick, type BrowserPick, type UseBrowserPickOptions } from './useBrowserPick'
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
    startTerminal: vi.fn(),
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
  })

  it('does not re-render the panel for a hover or a key outline: neither is in what it subscribes to (performance review)', () => {
    let renders = 0
    const { result } = renderHook(() => {
      renders++
      return useBrowserPick({ tabId: TAB, live: true, target: makeTarget(), containerApi: {} as DockviewApi, projectPath: null, focusPage: vi.fn(), startTerminal: vi.fn() })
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

  it('computes the pre-warning for a shell for the dialog, and refreshes the target as the capture arrives', () => {
    const target = makeTarget({ kind: 'shell', process: 'zsh' })
    const { result } = setup({ target })
    capture()
    expect(result.current.banner).toMatchObject({ kind: 'preWarnShell', action: 'showTerminal' })
    expect(target.refresh).toHaveBeenCalled()
  })

  it('closes on Esc, tells main and returns focus to the page', () => {
    const { result, focusPage } = setup()
    capture()
    act(() => result.current.close('esc'))
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'esc' })
    expect(focusPage).toHaveBeenCalledOnce()
    expect(pickTab().capture).toBeNull()
  })

  it('plan D8: choosing Ask… tells main pickSurface at once and opens the dialog – the menu\'s close path never runs (#498)', () => {
    const { result, focusPage } = setup()
    capture()
    act(() => result.current.choose('ask'))
    expect(gateway.pickSurface).toHaveBeenCalledWith(TAB, CAPTURE, 'dialog')
    expect(gateway.closePick).not.toHaveBeenCalled()
    expect(focusPage).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ surface: 'dialog', dialogAction: 'ask' })
    expect(pickTab().capture?.captureId).toBe(CAPTURE)
    expect(send.sendCapture).not.toHaveBeenCalled()
  })

  it('keeps one typed instruction per tab in the pick store, followed from one dialog action to the next (M-25, plan D9)', () => {
    const { result } = setup()
    capture()
    act(() => result.current.choose('ask'))
    act(() => result.current.setDraft('why?'))
    expect(result.current.draft).toBe('why?')
    expect(pickTab().draft).toBe('why?')
    act(() => result.current.close('tabHidden'))
    capture()
    act(() => result.current.choose('change'))
    expect(result.current).toMatchObject({ dialogAction: 'change', draft: 'why?' })
  })

  it('keeps the typed text when a hidden tab closes the dialog, and drops it on Cancel (025-FR-052)', () => {
    const { result } = setup()
    capture()
    act(() => result.current.choose('change'))
    act(() => result.current.setDraft('label cut off'))
    act(() => result.current.close('tabHidden'))
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'tabHidden' })
    expect(result.current.surface).toBe('none')
    capture()
    act(() => result.current.choose('ask'))
    expect(result.current.draft).toBe('label cut off')
    act(() => result.current.close('cancel'))
    expect(pickTab().draft).toBe('')
    capture()
    act(() => result.current.choose('ask'))
    expect(result.current.draft).toBe('')
  })

  it('closes the Select menu on a page change with the select-again note, but keeps the dialog (025-FR-053)', () => {
    const { result } = setup()
    capture()
    pageChanged('reload')
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'cancel' })
    expect(pickTab()).toMatchObject({ capture: null, note: 'pageChanged' })
    expect(result.current.surface).toBe('none')

    capture()
    act(() => result.current.choose('change'))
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
    act(() => result.current.setDraft('why?'))
    pageChanged('reload')
    act(() => result.current.send('ask'))
    await flush()
    expect(send.sendCapture.mock.calls[0][1]).toMatchObject({ captureId: CAPTURE, action: 'ask', instruction: 'why?' })
    expect(result.current.surface).toBe('none')
    expect(toasts.showErrorToast).not.toHaveBeenCalled()
  })

  it('plan D32: after another address Send answers "select again", closes the dialog, releases the capture and keeps the text', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'failed', reason: 'The page changed – select the element again' })
    const { result, focusPage } = setup()
    capture()
    act(() => result.current.choose('change'))
    act(() => result.current.setDraft('Make it blue'))
    pageChanged('elsewhere')
    act(() => result.current.send('change'))
    await flush()
    expect(toasts.showErrorToast).toHaveBeenCalledWith(
      "Couldn't send to your agent",
      'The page changed – select the element again. Nothing was sent, and your text is kept for the next dialog.'
    )
    expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: CAPTURE, reason: 'cancel' })
    expect(result.current.surface).toBe('none')
    expect(pickTab().capture).toBeNull()
    expect(pickTab().draft).toBe('Make it blue')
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
    expect(send.sendCapture.mock.calls[0][1]).toMatchObject({ tabId: TAB, captureId: CAPTURE, terminalId: 'terminal-1', action: 'explain', instruction: '', sendAnyway: false })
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
    act(() => result.current.send('explain'))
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

  it('plan D31: a guard after Explain opens the field-less dialog with the guard; Send anyway answers it', async () => {
    send.sendCapture.mockResolvedValueOnce({ kind: 'guard', guard: { kind: 'wrapper', process: 'npx' } })
    const { result } = setup()
    capture()
    act(() => result.current.choose('explain'))
    await flush()
    expect(gateway.pickSurface).toHaveBeenCalledWith(TAB, CAPTURE, 'dialog')
    expect(result.current).toMatchObject({ surface: 'dialog', dialogAction: 'explain' })
    expect(result.current.banner).toMatchObject({ kind: 'sendAnyway', text: 'Terminal is running npx – it may not be your agent. Send anyway?' })
    send.sendCapture.mockResolvedValueOnce({ kind: 'failed', reason: 'The terminal closed' })
    act(() => result.current.bannerAction('sendAnyway'))
    await flush()
    expect(send.sendCapture.mock.calls[1][1]).toMatchObject({ sendAnyway: true, action: 'explain' })
    expect(toasts.showErrorToast).toHaveBeenCalledWith("Couldn't send to your agent", 'The terminal closed. Nothing was sent – press Send to try again.')
    expect(result.current.surface).toBe('dialog')
  })

  it('QG-8 F1: the field-less dialog\'s Send anyway button reaches main with sendAnyway – no loop on the same guard', async () => {
    const real = await vi.importActual<typeof import('./browserSend')>('./browserSend')
    send.sendCapture.mockImplementation(real.sendCapture)
    gateway.writeCapture
      .mockResolvedValueOnce({ guard: { kind: 'wrapper', process: 'npx' } })
      .mockResolvedValueOnce({ error: 'The terminal closed' })
    let pick: BrowserPick | null = null
    function Harness(props: UseBrowserPickOptions): JSX.Element {
      const value = useBrowserPick(props)
      pick = value
      return <PickSurface pick={value} image={null} zoomPercent={100} pageOrigin={() => null} visible />
    }
    render(
      <Harness tabId={TAB} live target={makeTarget()} containerApi={{} as DockviewApi} projectPath={null} focusPage={vi.fn()} startTerminal={vi.fn()} />
    )
    capture()
    act(() => pick!.choose('explain'))
    await flush()
    expect(gateway.writeCapture).toHaveBeenNthCalledWith(1, { tabId: TAB, captureId: CAPTURE, terminalId: 'terminal-1' })
    fireEvent.click(screen.getByRole('button', { name: 'Send anyway' }))
    await flush()
    expect(gateway.writeCapture).toHaveBeenCalledTimes(2)
    expect(gateway.writeCapture).toHaveBeenNthCalledWith(2, { tabId: TAB, captureId: CAPTURE, terminalId: 'terminal-1', sendAnyway: true })
  })

  it('a guard in the dialog stays in the dialog: no second pickSurface', async () => {
    send.sendCapture.mockResolvedValueOnce({ kind: 'guard', guard: { kind: 'shell', process: 'zsh' } })
    const { result } = setup()
    capture()
    act(() => result.current.choose('ask'))
    act(() => result.current.setDraft('why?'))
    act(() => result.current.send('ask'))
    await flush()
    expect(gateway.pickSurface).toHaveBeenCalledTimes(1)
    expect(result.current).toMatchObject({ surface: 'dialog', dialogAction: 'ask', draft: 'why?' })
    expect(result.current.banner).toMatchObject({ kind: 'guardShell', action: 'showTerminal' })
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

  it('sends a dialog action with its text, and keeps it after a failure', async () => {
    send.sendCapture.mockResolvedValue({ kind: 'failed', reason: 'Disk full' })
    const { result } = setup()
    capture()
    act(() => result.current.choose('change'))
    act(() => result.current.setDraft('Make it blue'))
    act(() => result.current.send('change'))
    await flush()
    expect(send.sendCapture.mock.calls[0][1]).toMatchObject({ action: 'change', instruction: 'Make it blue' })
    expect(toasts.showErrorToast.mock.calls[0][1]).toBe('Disk full. Nothing was sent, and your text is still in the dialog – press Send to try again.')
    expect(result.current).toMatchObject({ surface: 'dialog', draft: 'Make it blue' })
  })

  it('answers the banner buttons: Open terminal shows the panel and starts one, Show terminal only shows it; the dialog stays', () => {
    const target = makeTarget({ kind: 'shell', process: 'zsh' })
    const { result, options } = setup({ target })
    capture()
    act(() => result.current.choose('ask'))
    act(() => result.current.bannerAction('openTerminal'))
    expect(activity.setActivePanel).toHaveBeenCalledWith('terminal', 'right')
    expect(options.startTerminal).toHaveBeenCalledOnce()
    act(() => result.current.bannerAction('showTerminal'))
    expect(activity.setActivePanel).toHaveBeenCalledTimes(2)
    expect(options.startTerminal).toHaveBeenCalledOnce()
    expect(result.current.surface).toBe('dialog')
    expect(send.sendCapture).not.toHaveBeenCalled()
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
    for (const gone of ['refine', 'back', 'notice', 'dismissNotice', 'targetChosenAgain', 'showTerminal', 'returnAction']) {
      expect(result.current, gone).not.toHaveProperty(gone)
    }
    act(() => result.current.togglePick())
    act(() => result.current.close('esc'))
    act(() => result.current.choose('ask'))
    expect(gateway.pickMode).not.toHaveBeenCalled()
    expect(gateway.closePick).not.toHaveBeenCalled()
    expect(gateway.pickSurface).not.toHaveBeenCalled()
  })
})
