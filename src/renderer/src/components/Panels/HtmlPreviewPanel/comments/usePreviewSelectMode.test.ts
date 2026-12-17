// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * When the HTML Preview's Select mode ends (#507 "When the mode ends", plan
 * D23; QG-9 F7): a reload the reader starts ends it, a live reload after a
 * save keeps it. And the one label (#530 QG F14, M7, N1): what the window
 * sends the page for a place only it knows, the menu's words over the still,
 * none for a dialog.
 */
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))
const gateways = vi.hoisted(() => ({
  selectMenu: vi.fn(async () => ({ ok: true })),
  setLabel: vi.fn(async (_panelId: string, _forms: readonly string[] | null) => ({ ok: true })),
  onForwardedShortcut: vi.fn(() => () => undefined)
}))
vi.mock('../../../../services/preview/commentGateway', () => ({ commentGateway: { selectMenu: gateways.selectMenu, setLabel: gateways.setLabel } }))
vi.mock('../../../../services/previewGateway', () => ({ previewGateway: { onForwardedShortcut: gateways.onForwardedShortcut } }))

import { useMenuLayerStatus } from '../../../../services/menuLayer/menuLayerStatus'
import { selectLabelShortenings } from '../../../../../../shared/selectMode/selectModeCopy'
import { LABEL_OFF_WAIT_MS, usePreviewSelectMode, type UsePreviewSelectModeOptions } from './usePreviewSelectMode'

function options(overrides: Partial<UsePreviewSelectModeOptions> = {}): UsePreviewSelectModeOptions {
  return {
    panelId: 'preview-1',
    live: true,
    mode: true,
    busy: false,
    menuOpen: false,
    visible: true,
    filePath: '/proj/page.html',
    failed: false,
    turnOn: vi.fn(),
    turnOff: vi.fn(),
    home: () => document.getElementById('panel-root'),
    ...overrides
  }
}

describe('usePreviewSelectMode – the mode\'s end (D23, QG-9 F7)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('endMode (the reader\'s Reload) turns the mode off, silently; with the mode off it does nothing', () => {
    const on = options()
    const { result, rerender } = renderHook((o: UsePreviewSelectModeOptions) => usePreviewSelectMode(o), { initialProps: on })
    result.current.endMode()
    expect(on.turnOff).toHaveBeenCalledTimes(1)
    const off = options({ mode: false })
    rerender(off)
    result.current.endMode()
    expect(off.turnOff).not.toHaveBeenCalled()
  })

  it('a live reload after a save keeps the mode: same page, still shown, no failure', () => {
    const first = options()
    const { rerender } = renderHook((o: UsePreviewSelectModeOptions) => usePreviewSelectMode(o), { initialProps: first })
    // The page reloads in place: the panel re-renders with the same facts.
    const again = options({ turnOff: first.turnOff })
    rerender(again)
    rerender({ ...again })
    expect(first.turnOff).not.toHaveBeenCalled()
  })

  it('another page, a hidden tab or a failed load ends it', () => {
    for (const change of [{ filePath: '/proj/other.html' }, { visible: false }, { failed: true }]) {
      const first = options()
      const { rerender } = renderHook((o: UsePreviewSelectModeOptions) => usePreviewSelectMode(o), { initialProps: first })
      rerender(options({ ...change, turnOff: first.turnOff }))
      expect(first.turnOff).toHaveBeenCalledTimes(1)
    }
  })
})

describe('usePreviewSelectMode – the one label (#530)', () => {
  const OUT = ['Select mode · click the preview to continue', 'Select · click the preview to continue']
  let root: HTMLElement
  let other: HTMLButtonElement
  const render = (o = options()) => renderHook((p: UsePreviewSelectModeOptions) => usePreviewSelectMode(p), { initialProps: o })
  const sent = (): Array<readonly string[] | null> => gateways.setLabel.mock.calls.map(call => call[1])

  beforeEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = '<div id="panel-root"><button id="toggle">Select mode</button></div><button id="terminal">Terminal</button>'
    root = document.getElementById('panel-root')!
    other = document.getElementById('terminal') as HTMLButtonElement
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  })

  it('QG F14 focus in another panel: the page is sent the preview’s “click to continue” forms; back in the panel, its own words', () => {
    render()
    // Main holds no words when the mode comes on: nothing to send for the page's own.
    expect(sent()).toEqual([])
    act(() => other.focus())
    expect(sent().at(-1)).toEqual(OUT)
    act(() => (root.querySelector('#toggle') as HTMLElement).focus())
    expect(sent().at(-1)).toBeNull()
  })

  it('sends nothing with the mode off, and one send per change of words', () => {
    const { rerender } = render(options({ mode: false }))
    act(() => other.focus())
    expect(sent()).toEqual([])
    rerender(options())
    rerender(options())
    expect(sent()).toEqual([OUT])
  })

  it('QG M7 a prompt’s dialog: an empty list (no label), and no label over the still; the menu: its words over the still', () => {
    const { result, rerender } = render(options({ menuOpen: true }))
    expect(result.current.stillLabel).toBe('Esc closes the menu')
    act(() => result.current.onPromptDialog(true))
    rerender(options())
    expect(result.current.stillLabel).toBeNull()
    expect(sent().at(-1)).toEqual([])
    act(() => result.current.onPromptDialog(false))
    expect(sent().at(-1)).toBeNull()
  })

  it('#530 F15 (N1 live half): with the menu layer ready, the page words the open menu and no label is drawn over a still', () => {
    useMenuLayerStatus.setState({ menu: true, toast: true, label: false })
    try {
      const { result } = render(options({ menuOpen: true }))
      expect(result.current.stillLabel).toBeNull()
      expect(sent().at(-1)).toEqual(selectLabelShortenings({ place: 'menu', surface: 'preview' }))
    } finally {
      useMenuLayerStatus.setState({ menu: false, toast: false, label: false })
    }
  })

  it('QG M7 an open comment window: an empty list; closed, the page’s own words again', () => {
    const { rerender } = render()
    rerender(options({ windowOpen: true }))
    expect(sent().at(-1)).toEqual([])
    rerender(options({ windowOpen: false }))
    expect(sent().at(-1)).toBeNull()
  })

  it('N1 labelOff waits for main’s still without the tab; at once with the mode off; at most LABEL_OFF_WAIT_MS', async () => {
    vi.useFakeTimers()
    try {
      let answer: () => void = () => undefined
      gateways.setLabel.mockImplementationOnce(() => new Promise(resolve => (answer = () => resolve({ ok: true }))))
      const { result } = render()
      gateways.setLabel.mockImplementationOnce(() => new Promise(resolve => (answer = () => resolve({ ok: true }))))
      let done = false
      void result.current.labelOff().then(() => (done = true))
      await act(async () => undefined)
      expect(gateways.setLabel).toHaveBeenLastCalledWith('preview-1', [])
      expect(done).toBe(false)
      answer()
      await act(async () => undefined)
      expect(done).toBe(true)

      gateways.setLabel.mockImplementationOnce(() => new Promise(() => undefined))
      let late = false
      void result.current.labelOff().then(() => (late = true))
      await act(async () => vi.advanceTimersByTime(LABEL_OFF_WAIT_MS))
      expect(late).toBe(true)

      const off = render(options({ mode: false }))
      const calls = gateways.setLabel.mock.calls.length
      await off.result.current.labelOff()
      expect(gateways.setLabel.mock.calls.length).toBe(calls)
    } finally {
      vi.useRealTimers()
    }
  })
})
