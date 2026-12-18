// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Toast placement WIRING (#530 plan slice 12 step 9; QG M2, M3): the stack is
 * never moved. It stays bottom left; where it crosses a live page it is drawn
 * in the toast layer when that is ready, and otherwise it occludes exactly its
 * own rect. The old move path – and its feedback-loop defect, a translate
 * measured back into the next placement – is gone with it.
 *
 * @see useToastLayer.ts - the wiring this exercises
 * @see toastPlacement.ts - the route decision it wraps
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import type { MenuLayerBridge, MenuLayerEvent, ToastsRequest } from '../../../../shared/ipc/menu-layer-schema'
import { ToastProvider, useToast, type Toast } from './ToastContext'
import { ToastNotification } from './ToastNotification'
import { usePreviewViewportStore } from '../../stores/usePreviewViewportStore'
import { useOverlayOccluderStore } from '../../stores/useOverlayOccluderStore'
import { resetMenuLayerStatusForTests, useMenuLayerStatus } from '../../services/menuLayer/menuLayerStatus'
import { TEST_IDS } from '../../constants/testids'

/** Where the toast stack sits: bottom-left. */
const STACK = { left: 16, top: 660, width: 300, height: 100 }

/** A preview covering the whole bottom-left quadrant. */
const COVERING_PREVIEW = { left: 0, top: 600, width: 520, height: 200 }

let restoreRect: (() => void) | null = null
let sent: ToastsRequest[] = []
let emit: (event: MenuLayerEvent) => void = () => undefined

function stubMeasuring(): void {
  const original = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = function measured(this: HTMLElement): DOMRect {
    if (!this.classList.contains('toast-container')) return original.call(this)
    const empty = this.childElementCount === 0
    const width = empty ? 0 : STACK.width
    const height = empty ? 0 : STACK.height
    return { ...STACK, width, height, right: STACK.left + width, bottom: STACK.top + height, x: STACK.left, y: STACK.top, toJSON: () => ({}) } as DOMRect
  }
  restoreRect = () => {
    HTMLElement.prototype.getBoundingClientRect = original
  }
}

function stubBridge(): void {
  const bridge: MenuLayerBridge = {
    open: vi.fn(),
    update: vi.fn(),
    close: vi.fn(),
    find: vi.fn(),
    toasts: (request) => {
      sent.push(request)
    },
    status: () => Promise.resolve({ menu: true, toast: true, label: false }),
    onEvent: (listener) => {
      emit = listener
      return () => undefined
    }
  }
  ;(window as unknown as { api: { menuLayer: MenuLayerBridge } }).api = { ...(window as unknown as { api: object }).api, menuLayer: bridge }
}

function Trigger({ toast }: { toast: Omit<Toast, 'id'> }): JSX.Element {
  const { showToast } = useToast()
  return (
    <button data-testid="trigger" onClick={() => showToast(toast)}>
      show
    </button>
  )
}

function OtherTrigger({ toast }: { toast: Omit<Toast, 'id'> }): JSX.Element {
  const { showToast } = useToast()
  return (
    <button data-testid="other-trigger" onClick={() => showToast(toast)}>
      show another
    </button>
  )
}

const onApprove = vi.fn()
const CONSENT: Omit<Toast, 'id'> = {
  type: 'warning',
  title: 'Approve a remote host?',
  message: 'The preview blocked cdn.example.com.',
  action: { label: 'Approve', onClick: onApprove }
}

function container(): HTMLElement {
  return screen.getByTestId(TEST_IDS.TOAST_CONTAINER)
}

beforeEach(() => {
  window.innerWidth = 1000
  window.innerHeight = 800
  sent = []
  onApprove.mockReset()
  resetMenuLayerStatusForTests()
  useOverlayOccluderStore.getState().reset()
  stubMeasuring()
  stubBridge()
  usePreviewViewportStore.setState({ rects: new Map([['panel-A', COVERING_PREVIEW]]) })
})

afterEach(() => {
  restoreRect?.()
  restoreRect = null
  usePreviewViewportStore.setState({ rects: new Map() })
  resetMenuLayerStatusForTests()
  vi.restoreAllMocks()
})

function mount(): void {
  render(
    <ToastProvider>
      <Trigger toast={CONSENT} />
      <ToastNotification />
    </ToastProvider>
  )
}

describe('ToastNotification placement (#530 slice 12)', () => {
  it('never moves the stack: no transform, whatever it crosses', () => {
    mount()
    fireEvent.click(screen.getByTestId('trigger'))
    expect(container().style.transform).toBe('')
  })

  it('occludes exactly its own rect when it crosses a page and there is no layer', () => {
    mount()
    act(() => useMenuLayerStatus.setState({ menu: false, toast: false, label: false }))
    fireEvent.click(screen.getByTestId('trigger'))
    expect(container().dataset.route).toBe('occluded')
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
    expect(sent).toEqual([])
  })

  it('draws in the layer when it crosses a page and the layer is ready, with no occluder', async () => {
    mount()
    await act(async () => undefined)
    act(() => useMenuLayerStatus.setState({ menu: true, toast: true, label: false }))
    fireEvent.click(screen.getByTestId('trigger'))
    expect(container().dataset.route).toBe('layer')
    expect(container()).toHaveClass('toast-container--layered')
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    const last = sent[sent.length - 1]
    expect(last).toMatchObject({ placement: { left: STACK.left, bottom: STACK.top + STACK.height }, viewport: { width: 1000, height: 800 } })
    expect(last.model?.toasts[0]).toMatchObject({ kind: 'warning', title: CONSENT.title, actionLabel: 'Approve' })
  })

  it('runs the action the layer reports, then dismisses and hides the layer copy', async () => {
    mount()
    await act(async () => undefined)
    act(() => useMenuLayerStatus.setState({ menu: true, toast: true, label: false }))
    fireEvent.click(screen.getByTestId('trigger'))
    const id = sent[sent.length - 1].model?.toasts[0].id ?? ''
    act(() => emit({ kind: 'toastAction', id }))
    expect(onApprove).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(CONSENT.title)).not.toBeInTheDocument()
    expect(sent[sent.length - 1]).toEqual({ model: null })
  })

  it('takes the stack back out of the layer while keyboard focus is inside it', async () => {
    mount()
    await act(async () => undefined)
    act(() => useMenuLayerStatus.setState({ menu: true, toast: true, label: false }))
    fireEvent.click(screen.getByTestId('trigger'))
    act(() => screen.getByTestId(TEST_IDS.TOAST_BTN_ACTION).focus())
    expect(container().dataset.route).toBe('occluded')
    expect(sent[sent.length - 1]).toEqual({ model: null })
  })

  it('goes back to the layer when the focused toast is dismissed and another stays (no blur for a removed element)', async () => {
    const NOTICE: Omit<Toast, 'id'> = { type: 'success', title: 'Project Opened', message: '/work/p', duration: 0 }
    render(
      <ToastProvider>
        <Trigger toast={NOTICE} />
        <ToastNotification />
        <OtherTrigger toast={CONSENT} />
      </ToastProvider>
    )
    await act(async () => undefined)
    act(() => useMenuLayerStatus.setState({ menu: true, toast: true, label: false }))
    fireEvent.click(screen.getByTestId('trigger'))
    fireEvent.click(screen.getByTestId('other-trigger'))
    const consent = screen.getByRole('group', { name: CONSENT.title })
    const close = within(consent).getByTestId(TEST_IDS.TOAST_BTN_DISMISS)
    act(() => close.focus())
    expect(container().dataset.route).toBe('occluded')
    fireEvent.click(close)
    expect(screen.queryByText(CONSENT.title)).not.toBeInTheDocument()
    expect(screen.getByText('Project Opened')).toBeInTheDocument()
    // Focus left with the toast: the page under the stack must not stay swapped for its still picture.
    expect(container().contains(document.activeElement)).toBe(false)
    expect(container().dataset.route).toBe('layer')
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
  })

  it('draws in the DOM once the page goes away', async () => {
    mount()
    await act(async () => undefined)
    act(() => useMenuLayerStatus.setState({ menu: true, toast: true, label: false }))
    fireEvent.click(screen.getByTestId('trigger'))
    act(() => usePreviewViewportStore.setState({ rects: new Map() }))
    expect(container().dataset.route).toBe('dom')
    expect(sent[sent.length - 1]).toEqual({ model: null })
  })
})
