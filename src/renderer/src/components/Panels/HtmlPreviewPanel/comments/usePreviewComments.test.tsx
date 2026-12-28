// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The panel's comment wiring (docs/designs/comments/html-preview-comments.md §4.2,
 * §7.3–§7.7, §10.1; R-010, R-013, R-018, R-023).
 */
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCode } from '../../../../../../shared/errors'
import type { GlobalSettings } from '../../../../../../shared/ipc/global-settings-schema'
import { useGlobalSettingsStore } from '../../../../stores/useGlobalSettingsStore'
import { useOverlayOccluderStore } from '../../../../stores/useOverlayOccluderStore'
import { usePreviewCommentStore } from '../../../../stores/usePreviewCommentStore'
import { usePreviewCoveredStore } from '../../../../stores/usePreviewCoveredStore'

const mocks = vi.hoisted(() => ({
  writeText: vi.fn(async () => true),
  openAsSource: vi.fn(),
  mac: false
}))
vi.mock('../../../../services/textClipboard', () => ({
  textClipboard: { writeText: mocks.writeText }
}))
vi.mock('../../../../utils/openFileInPanel', () => ({ openAsSource: mocks.openAsSource }))
vi.mock('../../../../utils/platform', () => ({ isMacOS: () => mocks.mac, isWindows: () => !mocks.mac }))

import {
  damaged,
  fileView,
  installCommentsBridge,
  menuDraft,
  thread,
  type FakeCommentsBridge
} from './__test-helpers__/commentTestKit'
import { carriedDrafts } from '../../../Comments/commentCarriedDrafts'
import { DRAWER_COPY } from '../../../Comments/commentCopy'
import { selectModeLabel } from '../../../../../../shared/selectMode/selectModeCopy'
import { REVEAL_SETTLE_MS } from './useRevealNote'
import { drawerRows } from '../../../Comments/commentRows'
import { usePreviewComments, type PreviewComments } from './usePreviewComments'
import { resetCommentPendingWrites } from '../../../Comments/commentPendingWrites'

const PANEL = 'preview-index'

/** A pin click: main's `icon` draft for thread t1. */
const pinDraft = () => ({
  panelId: PANEL,
  kind: 'icon' as const,
  point: { x: 1, y: 2 },
  displayPath: 'index.html',
  filePath: '/project/index.html',
  frame: false,
  fileKey: 'f1',
  threadKeys: ['t1'],
  blockKeys: []
})

/** Deliver one resize to every live `MockResizeObserver` (the test setup's). */
function resizeAll(): void {
  const { instances } = globalThis.ResizeObserver as unknown as {
    instances: Array<{ trigger: () => void }>
  }
  for (const observer of [...instances]) observer.trigger()
}

/** This tab's page is gated behind its full-width drawer. */
const isCovered = (): boolean => usePreviewCoveredStore.getState().isCovered(PANEL)

function settingsWith(patch: Partial<GlobalSettings> = {}): GlobalSettings {
  return {
    comments: { authorName: 'Ada', identityNoticeSeen: true },
    htmlPreview: { comments: { enabled: true } },
    ...patch
  } as unknown as GlobalSettings
}

interface HarnessProps {
  readonly filePath?: string
  readonly ready?: boolean
  readonly width?: number
  /** 0 with `width` 0: the tab dockview hid (`display: none`). */
  readonly height?: number
  /** dockview shows this tab (`DOCKVIEW_PANEL_VISIBLE`). */
  readonly visible?: boolean
  /** The page failed to load (`loadState === 'failed'`). */
  readonly failed?: boolean
  readonly onValue: (value: PreviewComments) => void
}

function Harness({
  filePath = '/project/index.html',
  ready = true,
  width = 1000,
  height = 600,
  visible = true,
  failed = false,
  onValue
}: HarnessProps) {
  const panelRootRef = useRef<HTMLDivElement | null>(null)
  const value = usePreviewComments({
    panelId: PANEL,
    filePath,
    ready,
    panelRootRef,
    containerApi: undefined,
    visible,
    failed
  })
  onValue(value)
  return (
    <div
      ref={node => {
        panelRootRef.current = node
        if (node)
          node.getBoundingClientRect = () => ({ width, height, left: 0, top: 0 }) as DOMRect
      }}
      onKeyDown={value.onRootKeyDown}
      data-testid="root"
    >
      <div />
    </div>
  )
}

describe('usePreviewComments', () => {
  let fake: FakeCommentsBridge
  let latest: PreviewComments
  const focusPage = vi.fn(async () => ({ ok: true }))
  // Main's forwarded keys for this window (C-13: the page's Alt+F9 / Alt+Shift+F9; #507: Cmd/Ctrl+E), to every
  // listener, as the bridge does; `null` with none.
  type Forwarded = (payload: { panelId: string; key: string; accel: boolean }) => void
  const forwarded = new Set<Forwarded>()
  let forwardedKey: Forwarded | null = null
  const syncForwarded = (): void => {
    forwardedKey = forwarded.size === 0 ? null : payload => [...forwarded].forEach(cb => cb(payload))
  }
  const onForwardedShortcut = vi.fn((cb: Forwarded) => {
    forwarded.add(cb)
    syncForwarded()
    return () => {
      forwarded.delete(cb)
      syncForwarded()
    }
  })
  const onValue = (value: PreviewComments) => {
    latest = value
  }

  beforeEach(() => {
    fake = installCommentsBridge()
    ;(window as unknown as { api: Record<string, unknown> }).api.preview = { focusPage, onForwardedShortcut }
    useGlobalSettingsStore.setState({ settings: settingsWith() })
    useOverlayOccluderStore.getState().reset()
    usePreviewCoveredStore.setState({ covered: new Set() })
  })
  afterEach(async () => {
    // Unmount before resetting the stores, so the reset is not a state update
    // on a mounted harness; then let any queued announcement frame run out.
    cleanup()
    await new Promise(resolve => requestAnimationFrame(resolve))
    fake.uninstall()
    usePreviewCommentStore.getState().reset()
    resetCommentPendingWrites()
    useGlobalSettingsStore.setState({ settings: null })
    vi.clearAllMocks()
  })

  it('is off without settings, with the flag off, or without a bridge', () => {
    useGlobalSettingsStore.setState({ settings: null })
    const { rerender } = render(<Harness onValue={onValue} />)
    expect(latest.enabled).toBe(false)
    act(() =>
      useGlobalSettingsStore.setState({
        settings: settingsWith({ htmlPreview: { comments: { enabled: false } } } as never)
      })
    )
    rerender(<Harness onValue={onValue} />)
    expect(latest.enabled).toBe(false)
    act(() => useGlobalSettingsStore.setState({ settings: settingsWith() }))
    rerender(<Harness onValue={onValue} />)
    expect(latest.enabled).toBe(true)
  })

  it('M-09 with "Comments in HTML preview" off Erfana opens no menu and no window: the page owns its right-click', () => {
    useGlobalSettingsStore.setState({ settings: settingsWith({ htmlPreview: { comments: { enabled: false } } } as never) })
    render(<Harness onValue={onValue} />)
    expect(latest.enabled).toBe(false)
    act(() => fake.emitDraft(menuDraft()))
    act(() => fake.emitDraft(menuDraft({ kind: 'open' })))
    expect(latest.layer.menu).toBeNull()
    expect(latest.layer.request).toBeNull()
  })

  it('a menu draft opens the menu; Add comment turns it into a new-comment window', () => {
    render(<Harness onValue={onValue} />)
    const draft = menuDraft()
    act(() => fake.emitDraft(draft))
    expect(latest.layer.menu).toEqual(draft)
    act(() => latest.layer.onAddComment(draft))
    expect(latest.layer.request).toMatchObject({
      kind: 'new',
      draftToken: draft.draftToken,
      opener: 'page'
    })
  })

  it("#463 the menu's Copy selection asks main to copy in this tab's page, by panel id only", async () => {
    const copySelection = vi.fn(async () => ({ ok: true }))
    ;(window as unknown as { api: { preview: Record<string, unknown> } }).api.preview.copySelection = copySelection
    render(<Harness onValue={onValue} />)
    act(() => fake.emitDraft(menuDraft({ selection: true })))
    expect(latest.layer.onCopySelection).toBeTypeOf('function')
    act(() => latest.layer.onCopySelection?.())
    await waitFor(() => expect(copySelection).toHaveBeenCalledWith(PANEL))
    // Nothing else opened: no comment window.
    expect(latest.layer.request).toBeNull()
  })

  it("the menu's Select all asks main to select in this tab's page, and copies nothing", async () => {
    const copySelection = vi.fn(async () => ({ ok: true }))
    const selectAll = vi.fn(async () => ({ ok: true }))
    Object.assign((window as unknown as { api: { preview: Record<string, unknown> } }).api.preview, { copySelection, selectAll })
    render(<Harness onValue={onValue} />)
    act(() => fake.emitDraft(menuDraft()))
    act(() => latest.layer.onSelectAll?.())
    await waitFor(() => expect(selectAll).toHaveBeenCalledExactlyOnceWith(PANEL))
    expect(copySelection).not.toHaveBeenCalled()
  })

  describe('S-03 a window opened from the page: which route it came by', () => {
    const iconDraft = { panelId: PANEL, kind: 'icon', point: { x: 1, y: 2 }, displayPath: 'index.html', filePath: 'index.html', frame: false, fileKey: 'f1', threadKeys: ['t1'], blockKeys: [] }

    it('outside comment mode: the window is marked, so no write button takes first focus', () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(iconDraft as never))
      expect(latest.layer.request).toMatchObject({ kind: 'threads', outsideMode: true })
    })

    it('in comment mode: the ordinary first-focus rule holds', () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleMode(true))
      act(() => fake.emitDraft(iconDraft as never))
      expect(latest.layer.request).toMatchObject({ kind: 'threads' })
      expect(latest.layer.request).not.toHaveProperty('outsideMode')
    })
  })

  it('ignores another panel’s events', () => {
    render(<Harness onValue={onValue} />)
    act(() => fake.emitDraft(menuDraft({ panelId: 'preview-other' })))
    act(() => fake.emitMode({ panelId: 'preview-other', on: true, reason: 'shortcut' }))
    act(() =>
      fake.emitChanged({ panelId: 'preview-other', counts: { open: 1, resolved: 0, attention: 0 } })
    )
    act(() => fake.emitAnchors({ panelId: 'preview-other', notVisible: ['t1'] }))
    expect(latest.layer.menu).toBeNull()
    expect(latest.toolbar.mode).toBe(false)
    expect(latest.toolbar.counts).toBeNull()
  })

  it('R-018 an open draft opens the window directly, with no menu', () => {
    render(<Harness onValue={onValue} />)
    act(() => fake.emitDraft(menuDraft({ kind: 'open' })))
    expect(latest.layer.menu).toBeNull()
    expect(latest.layer.request).toMatchObject({ kind: 'new', panelId: PANEL })
  })

  it('an open draft without a token falls back to the menu ("Can\'t comment here")', () => {
    render(<Harness onValue={onValue} />)
    act(() => fake.emitDraft(menuDraft({ kind: 'open', draftToken: undefined, target: undefined })))
    expect(latest.layer.request).toBeNull()
    expect(latest.layer.menu).not.toBeNull()
  })

  it.each([
    ['carries a valid pin draft token and its element key into the threads request', 'c'.repeat(32), 'd'.repeat(32), true],
    ['drops a malformed token', 'not-a-token', 'd'.repeat(32), false],
    ['M1 drops a draft whose element key is malformed', 'c'.repeat(32), '/project/index.html|3|p', false]
  ])('%s, and New comment switches to the new view', (_label, sent, sentKey, kept) => {
    render(<Harness onValue={onValue} />)
    act(() =>
      fake.emitDraft({
        panelId: PANEL,
        kind: 'icon',
        point: { x: 1, y: 2 },
        displayPath: 'index.html',
        filePath: '/project/index.html',
        frame: false,
        fileKey: 'f1',
        threadKeys: ['t1'],
        blockKeys: [],
        draftToken: sent,
        draftKey: sentKey,
        target: { tag: 'p', classes: [], line: 3, excerpt: '<p id="x">' }
      } as never)
    )
    const opened = latest.layer.request as { draftToken?: string; draftKey?: string }
    expect(opened.draftToken).toBe(kept ? sent : undefined)
    expect(opened.draftKey).toBe(kept ? sentKey : undefined)
    expect(latest.layer.request).toMatchObject({
      kind: 'threads',
      file: { fileKey: 'f1' },
      // A: main's own description of the element rides along (the pin's draft, I-23).
      target: { tag: 'p', line: 3 }
    })
  })

  it('a pin opens the threads window and reads the list', async () => {
    render(<Harness onValue={onValue} />)
    act(() =>
      fake.emitDraft({
        panelId: PANEL,
        kind: 'icon',
        point: { x: 1, y: 2 },
        displayPath: 'index.html',
        filePath: '/project/index.html',
        frame: false,
        fileKey: 'f1',
        threadKeys: ['t1'],
        blockKeys: []
      })
    )
    expect(latest.layer.request).toMatchObject({ kind: 'threads', threadKeys: ['t1'] })
    await waitFor(() => expect(fake.bridge.list).toHaveBeenCalledWith(PANEL))
  })

  it('applies counts, anchors and main’s mode changes', async () => {
    // Not ready yet: the list is read once the page has loaded (M-07), so it is still unread here.
    render(<Harness onValue={onValue} ready={false} />)
    act(() => fake.emitChanged({ panelId: PANEL, counts: { open: 2, resolved: 0, attention: 1 } }))
    act(() => fake.emitAnchors({ panelId: PANEL, notVisible: ['t2'] }))
    act(() => fake.emitMode({ panelId: PANEL, on: true, reason: 'escape' }))
    expect(latest.toolbar.counts).toEqual({ open: 2, resolved: 0, attention: 1 })
    expect(latest.layer.notVisible).toEqual(['t2'])
    expect(latest.toolbar.mode).toBe(true)
    // A list that was never read is not re-read on a change event.
    expect(fake.bridge.list).not.toHaveBeenCalled()
  })

  it('024-AC-004 C-16 (HTML) an open draft on words opens the window on them; a whole-element choice from the menu, on none', () => {
    const words = { text: 'We ship the beta to ten customers', start: 20, end: 33, cut: false }
    render(<Harness onValue={onValue} />)
    act(() => fake.emitDraft(menuDraft({ kind: 'open', selection: true, words })))
    expect(latest.layer.request).toMatchObject({ kind: 'new', words })
    act(() => latest.layer.onCloseWindow())
    const menu = menuDraft({ selection: true, words })
    act(() => fake.emitDraft(menu))
    act(() => latest.layer.onAddComment(menu))
    expect(latest.layer.request).toMatchObject({ kind: 'new', words: { ...words, start: 0, end: 0 } })
  })

  it('024-AC-004 (g) words main could not find in the file: the window opens on the whole section and says so', async () => {
    render(<Harness onValue={onValue} />)
    act(() => fake.emitDraft(menuDraft({ kind: 'open', selection: true, wordsMissing: true })))
    // The window says so itself (owner rule, 024-FR-004): the request carries it, the panel announces nothing.
    expect(latest.layer.request).toMatchObject({ kind: 'new', wordsMissing: true })
    expect(latest.layer.request).not.toHaveProperty('words')
    // "Comment on the whole section" from a menu on such words asks for no notice.
    const menu = menuDraft({ selection: true, wordsMissing: true })
    act(() => latest.layer.onCloseWindow())
    act(() => fake.emitDraft(menu))
    act(() => latest.layer.onAddComment(menu))
    expect(latest.layer.request).not.toHaveProperty('wordsMissing')
  })

  it('024-AC-004 a save sends the words the window chose as sel', async () => {
    render(<Harness onValue={onValue} />)
    const add = { panelId: PANEL, op: 'add' as const, draftToken: 'a'.repeat(32), text: 'Hi' }
    const sel = { exact: 'ten customers', prefix: 'to ', suffix: '' }
    await act(async () => {
      await latest.layer.onSave(add, sel)
    })
    expect(fake.bridge.save).toHaveBeenLastCalledWith({ ...add, sel })
  })

  describe('R-010 / R-023 mode', () => {
    it('toggles through main; a keyboard toggle hands focus to the page', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleMode(true))
      expect(latest.toolbar.mode).toBe(true)
      await waitFor(() =>
        expect(fake.bridge.setMode).toHaveBeenCalledWith({
          panelId: PANEL,
          on: true,
          showIcons: true
        })
      )
      await waitFor(() => expect(focusPage).toHaveBeenCalledWith(PANEL))
    })

    it('rolls back when main refuses', async () => {
      fake.bridge.setMode.mockResolvedValueOnce({
        ok: false,
        code: ErrorCode.UNKNOWN_ERROR
      } as never)
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleMode(false))
      await waitFor(() => expect(fake.bridge.setMode).toHaveBeenCalled())
      expect(latest.toolbar.mode).toBe(false)
    })

    it('#507 D23 the save reload keeps Select mode; a same-tab move to another page ends it, keeping the icons toggle (R-023)', async () => {
      const { rerender } = render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleMode(false))
      await waitFor(() => expect(latest.toolbar.mode).toBe(true))
      // Save reload: the page leaves 'ready' for a moment.
      rerender(<Harness onValue={onValue} ready={false} />)
      rerender(<Harness onValue={onValue} ready />)
      expect(latest.toolbar.mode).toBe(true)
      fake.bridge.setMode.mockClear()
      // Same-tab move to another page of the project.
      rerender(<Harness onValue={onValue} filePath="/project/about.html" />)
      await waitFor(() => expect(latest.toolbar.mode).toBe(false))
      expect(fake.bridge.setMode).toHaveBeenCalledTimes(1)
      expect(fake.bridge.setMode).toHaveBeenCalledWith({ panelId: PANEL, on: false, showIcons: true })
    })

    it('#507 D23 the tab going hidden, or the page failing to load, ends Select mode; with the mode off nothing is sent', async () => {
      const { rerender } = render(<Harness onValue={onValue} />)
      rerender(<Harness onValue={onValue} visible={false} />)
      rerender(<Harness onValue={onValue} />)
      expect(fake.bridge.setMode).not.toHaveBeenCalled()
      act(() => latest.toolbar.onToggleMode(false))
      await waitFor(() => expect(latest.toolbar.mode).toBe(true))
      rerender(<Harness onValue={onValue} visible={false} />)
      await waitFor(() => expect(latest.toolbar.mode).toBe(false))
      rerender(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleMode(false))
      await waitFor(() => expect(latest.toolbar.mode).toBe(true))
      rerender(<Harness onValue={onValue} failed />)
      await waitFor(() => expect(latest.toolbar.mode).toBe(false))
      expect(fake.bridge.setMode).toHaveBeenLastCalledWith({ panelId: PANEL, on: false, showIcons: true })
    })

    it('a page change closes an open menu and window', () => {
      const { rerender } = render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(menuDraft()))
      rerender(<Harness onValue={onValue} filePath="/project/about.html" />)
      expect(latest.layer.menu).toBeNull()
      expect(latest.layer.request).toBeNull()
    })

    it('C-20 (HTML) the icons switch in the drawer toggles icons with the mode kept', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      act(() => latest.drawer?.onShowIconsChange(false))
      await waitFor(() =>
        expect(fake.bridge.setMode).toHaveBeenCalledWith({
          panelId: PANEL,
          on: false,
          showIcons: false
        })
      )
      await waitFor(() => expect(latest.drawer?.showIcons).toBe(false))
      expect(latest.toolbar).not.toHaveProperty('onToggleIcons')
    })

    it('Ctrl+Alt+M on the panel toggles the mode', async () => {
      const { getByTestId } = render(<Harness onValue={onValue} />)
      fireEvent.keyDown(getByTestId('root'), { key: 'm', ctrlKey: true, altKey: true })
      await waitFor(() => expect(latest.toolbar.mode).toBe(true))
      // Not with Shift, not without Alt, and not before the page is ready.
      fireEvent.keyDown(getByTestId('root'), {
        key: 'm',
        ctrlKey: true,
        altKey: true,
        shiftKey: true
      })
      fireEvent.keyDown(getByTestId('root'), { key: 'm', ctrlKey: true })
      expect(fake.bridge.setMode).toHaveBeenCalledTimes(1)
    })

    it('M3 Windows: AltGr+M keeps typing µ, AZERTY "," is not M, and only Ctrl+Alt exactly toggles', () => {
      const { getByTestId } = render(<Harness onValue={onValue} />)
      // AltGr is Ctrl+Alt on Windows: the physical M typing µ (German layout) is the page's, not the shortcut.
      fireEvent.keyDown(getByTestId('root'), { key: 'µ', code: 'KeyM', ctrlKey: true, altKey: true })
      // AZERTY: the KeyM position types ",", which is not the M shortcut.
      fireEvent.keyDown(getByTestId('root'), { key: ',', code: 'KeyM', ctrlKey: true, altKey: true })
      // Cmd+Option is the macOS chord; an extra modifier is another chord.
      fireEvent.keyDown(getByTestId('root'), { key: 'm', code: 'KeyM', metaKey: true, altKey: true })
      fireEvent.keyDown(getByTestId('root'), { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true, metaKey: true })
      expect(fake.bridge.setMode).not.toHaveBeenCalled()
    })

    it('M3 macOS: Cmd+Option on the M key toggles whatever non-ASCII character it types, never AZERTY ","', async () => {
      mocks.mac = true
      try {
        const { getByTestId } = render(<Harness onValue={onValue} />)
        fireEvent.keyDown(getByTestId('root'), { key: ',', code: 'KeyM', metaKey: true, altKey: true })
        fireEvent.keyDown(getByTestId('root'), { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true })
        expect(fake.bridge.setMode).not.toHaveBeenCalled()
        // Option turns M into µ (ABC) or Ķ (Polish): the physical key decides.
        fireEvent.keyDown(getByTestId('root'), { key: 'µ', code: 'KeyM', metaKey: true, altKey: true })
        await waitFor(() => expect(fake.bridge.setMode).toHaveBeenCalledTimes(1))
      } finally {
        mocks.mac = false
      }
    })

    it('ignores the shortcut while the page is not ready or a window is open', () => {
      const { getByTestId, rerender } = render(<Harness onValue={onValue} ready={false} />)
      fireEvent.keyDown(getByTestId('root'), { key: 'm', ctrlKey: true, altKey: true })
      rerender(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(menuDraft({ kind: 'open' })))
      fireEvent.keyDown(getByTestId('root'), { key: 'm', ctrlKey: true, altKey: true })
      expect(fake.bridge.setMode).not.toHaveBeenCalled()
    })
  })

  describe('#507 S8c the Select-mode key (D16, M24)', () => {
    it('Ctrl+E in the chrome turns Select mode on and takes the keyboard into the page; the second asks main for the menu, by panel id only', async () => {
      const { getByTestId } = render(<Harness onValue={onValue} />)
      fireEvent.keyDown(getByTestId('root'), { key: 'e', code: 'KeyE', ctrlKey: true })
      await waitFor(() => expect(latest.toolbar.mode).toBe(true))
      expect(fake.bridge.setMode).toHaveBeenCalledWith({ panelId: PANEL, on: true, showIcons: true })
      await waitFor(() => expect(focusPage).toHaveBeenCalledWith(PANEL))
      expect(fake.bridge.selectMenu).not.toHaveBeenCalled()
      fireEvent.keyDown(getByTestId('root'), { key: 'e', code: 'KeyE', ctrlKey: true })
      expect(fake.bridge.selectMenu).toHaveBeenCalledTimes(1)
      expect(fake.bridge.selectMenu).toHaveBeenCalledWith(PANEL)
      expect(fake.bridge.setMode).toHaveBeenCalledTimes(1)
    })

    it('the forwarded select-mode key (focus in the page) does the same, for this panel only', async () => {
      render(<Harness onValue={onValue} />)
      act(() => forwardedKey?.({ panelId: 'preview-other', key: 'select-mode', accel: true }))
      expect(fake.bridge.setMode).not.toHaveBeenCalled()
      act(() => forwardedKey?.({ panelId: PANEL, key: 'select-mode', accel: true }))
      await waitFor(() => expect(latest.toolbar.mode).toBe(true))
      act(() => forwardedKey?.({ panelId: PANEL, key: 'select-mode', accel: true }))
      expect(fake.bridge.selectMenu).toHaveBeenCalledWith(PANEL)
    })

    it('not Cmd+E on Windows, not with Shift or Alt, not before the page is ready, not while a menu or window is open', () => {
      const { getByTestId, rerender } = render(<Harness onValue={onValue} ready={false} />)
      fireEvent.keyDown(getByTestId('root'), { key: 'e', code: 'KeyE', ctrlKey: true })
      act(() => forwardedKey?.({ panelId: PANEL, key: 'select-mode', accel: true }))
      rerender(<Harness onValue={onValue} />)
      fireEvent.keyDown(getByTestId('root'), { key: 'e', code: 'KeyE', metaKey: true })
      fireEvent.keyDown(getByTestId('root'), { key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true })
      fireEvent.keyDown(getByTestId('root'), { key: 'e', code: 'KeyE', ctrlKey: true, altKey: true })
      act(() => fake.emitDraft(menuDraft()))
      act(() => forwardedKey?.({ panelId: PANEL, key: 'select-mode', accel: true }))
      expect(fake.bridge.setMode).not.toHaveBeenCalled()
      expect(fake.bridge.selectMenu).not.toHaveBeenCalled()
    })

    it('Cmd/Ctrl+Alt+M still toggles alongside it', async () => {
      const { getByTestId } = render(<Harness onValue={onValue} />)
      fireEvent.keyDown(getByTestId('root'), { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true })
      await waitFor(() => expect(latest.toolbar.mode).toBe(true))
      expect(fake.bridge.selectMenu).not.toHaveBeenCalled()
    })

    it('D20 the still label names the menu, then the dialog, while Select mode is on; nothing outside the mode', async () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(menuDraft()))
      expect(latest.stillLabel).toBeNull()
      act(() => latest.layer.onMenuClose(false))
      act(() => latest.toolbar.onToggleMode(false))
      await waitFor(() => expect(latest.toolbar.mode).toBe(true))
      act(() => fake.emitDraft(menuDraft()))
      expect(latest.stillLabel).toBe(selectModeLabel('menu'))
      act(() => latest.layer.onPromptDialog?.(true))
      expect(latest.stillLabel).toBe(selectModeLabel('dialog'))
      act(() => latest.layer.onMenuClose(true))
      act(() => latest.layer.onPromptDialog?.(false))
      expect(latest.stillLabel).toBeNull()
    })

    it('F9 a prompt that ended hands native focus back to the page', async () => {
      render(<Harness onValue={onValue} />)
      focusPage.mockClear()
      act(() => latest.layer.onReturnToPage?.())
      await waitFor(() => expect(focusPage).toHaveBeenCalledWith(PANEL))
      expect(latest.layer.prompts).toBe(true)
    })

    it('M33 Open thread opens the threads named by the menu, as a pin opens them', () => {
      render(<Harness onValue={onValue} />)
      const draft = menuDraft({ openThreadKeys: ['t1'] } as never)
      act(() => fake.emitDraft(draft))
      act(() => latest.layer.onOpenThreads?.(draft))
      expect(latest.layer.request).toMatchObject({ kind: 'threads', threadKeys: ['t1'], blockKeys: [], opener: 'page' })
    })
  })

  describe('menu matrix § 2 and § 3 – a file that cannot take a new comment (HTML)', () => {
    const CONFLICTED = fileView({ writable: false, readOnlyReason: 'conflict-markers' })
    const MODE_BLOCKED = 'Select mode is unavailable: index.html has two versions mixed together. Fix this first, or ask a developer to help.'

    it('M-07 the page\'s file is read-only: the toggle is unavailable with its reason, and asking for the mode does nothing', async () => {
      fake.bridge.list.mockResolvedValue({ ok: true, files: [CONFLICTED] })
      render(<Harness onValue={onValue} />)
      // Read once the page is ready – the drawer was never opened.
      await waitFor(() => expect(latest.toolbar.modeUnavailableText).toBe(MODE_BLOCKED))
      expect(latest.drawer).toBeNull()
      act(() => latest.toolbar.onToggleMode(true))
      expect(fake.bridge.setMode).not.toHaveBeenCalled()
      expect(latest.toolbar.mode).toBe(false)
    })

    it('M-07 the shortcut is refused the same way while the page\'s file is read-only', async () => {
      fake.bridge.list.mockResolvedValue({ ok: true, files: [CONFLICTED] })
      const { getByTestId } = render(<Harness onValue={onValue} />)
      await waitFor(() => expect(latest.toolbar.modeUnavailableText).toBe(MODE_BLOCKED))
      fireEvent.keyDown(getByTestId('root'), { key: 'm', ctrlKey: true, altKey: true })
      expect(fake.bridge.setMode).not.toHaveBeenCalled()
      expect(latest.toolbar.mode).toBe(false)
    })

    it('M-07 a mode that was on turns off when the file becomes read-only, with the reason on the toggle', async () => {
      render(<Harness onValue={onValue} />)
      await waitFor(() => expect(fake.bridge.list).toHaveBeenCalledTimes(1))
      act(() => fake.emitMode({ panelId: PANEL, on: true, reason: 'shortcut' }))
      expect(latest.toolbar.mode).toBe(true)
      expect(latest.toolbar.modeUnavailableText).toBeNull()
      // The file gains a conflict; main's change event re-reads the list.
      fake.bridge.list.mockResolvedValue({ ok: true, files: [CONFLICTED] })
      act(() => fake.emitChanged({ panelId: PANEL, counts: { open: 0, resolved: 0, attention: 0 } }))
      await waitFor(() => expect(fake.bridge.setMode).toHaveBeenCalledWith(expect.objectContaining({ panelId: PANEL, on: false })))
      expect(latest.toolbar.modeUnavailableText).toBe(MODE_BLOCKED)
      expect(latest.toolbar.mode).toBe(false)
    })

    it('M-07 only the page\'s own file decides: a read-only frame file leaves the mode available', async () => {
      fake.bridge.list.mockResolvedValue({ ok: true, files: [fileView(), fileView({ fileKey: 'f2', displayPath: 'frame.html', frame: true, writable: false, readOnlyReason: 'link' })] })
      render(<Harness onValue={onValue} />)
      await waitFor(() => expect(latest.layer.list.status).toBe('ready'))
      expect(latest.toolbar.modeUnavailableText).toBeNull()
    })

    it('M-07 a file read-only for another reason names it (a comment with no end)', async () => {
      fake.bridge.list.mockResolvedValue({ ok: true, files: [fileView({ writable: false, readOnlyReason: 'unterminated-block' })] })
      render(<Harness onValue={onValue} />)
      await waitFor(() =>
        expect(latest.toolbar.modeUnavailableText).toBe(
          "Select mode is unavailable: One comment in index.html is broken, so Erfana can't add new ones. Fix or delete the broken comment first."
        )
      )
    })

    it('M-05 M-10 the menu gets main\'s refusal reason and the tab\'s unavailable reason', () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(menuDraft({ draftToken: undefined, draftKey: undefined, target: undefined, reason: 'read-only' })))
      expect(latest.layer.menu).toMatchObject({ reason: 'read-only' })
      expect(latest.layer.unavailable).toBeNull()
      act(() => fake.emitChanged({ panelId: PANEL, counts: { open: 0, resolved: 0, attention: 0 }, unavailable: 'encoding' }))
      expect(latest.layer.unavailable).toBe('encoding')
    })
  })

  describe('drawer', () => {
    it('opens, reads the list and refreshes on a change event', async () => {
      fake.bridge.list.mockResolvedValue({ ok: true, files: [fileView({ threads: [thread(1)] })] })
      render(<Harness onValue={onValue} />)
      expect(latest.drawer).toBeNull()
      // The page is ready: the list is read before the drawer opens (M-07).
      await waitFor(() => expect(fake.bridge.list).toHaveBeenCalledTimes(1))
      act(() => latest.toolbar.onToggleDrawer())
      expect(latest.drawer).not.toBeNull()
      await waitFor(() => expect(latest.drawer?.list.status).toBe('ready'))
      await waitFor(() => expect(fake.bridge.list).toHaveBeenCalledTimes(2))
      act(() =>
        fake.emitChanged({ panelId: PANEL, counts: { open: 1, resolved: 0, attention: 0 } })
      )
      await waitFor(() => expect(fake.bridge.list).toHaveBeenCalledTimes(3))
      act(() => latest.drawer?.onRetry())
      await waitFor(() => expect(fake.bridge.list).toHaveBeenCalledTimes(4))
      act(() => latest.drawer?.onClose())
      expect(latest.drawer).toBeNull()
    })

    it('024-AC-019 C-13 (HTML) Alt+F9 in the page opens the first open comment, reading the list first; Alt+Shift+F9 the last', async () => {
      fake.bridge.list.mockResolvedValue({
        ok: true,
        files: [fileView({ threads: [thread(1), thread(2, { status: 'resolved' }), thread(3)] })]
      })
      render(<Harness onValue={onValue} />)
      expect(forwardedKey).not.toBeNull()
      act(() => forwardedKey?.({ panelId: PANEL, key: 'comment-next', accel: false }))
      // Opened from the page: closing the window hands focus back to the page.
      await waitFor(() => expect(latest.layer.request).toMatchObject({ kind: 'threads', threadKeys: ['t1'], opener: 'page' }))
      expect(fake.bridge.list).toHaveBeenCalled()
      expect(fake.bridge.reveal).toHaveBeenCalledWith(PANEL, 't1')
      act(() => latest.layer.onCloseWindow())
      act(() => forwardedKey?.({ panelId: PANEL, key: 'comment-previous', accel: false }))
      await waitFor(() => expect(latest.layer.request).toMatchObject({ kind: 'threads', threadKeys: ['t3'] }))
    })

    it('024-AC-019 C-13 (HTML) a step key for another panel, or another forwarded key, opens nothing', async () => {
      fake.bridge.list.mockResolvedValue({ ok: true, files: [fileView({ threads: [thread(1)] })] })
      render(<Harness onValue={onValue} />)
      act(() => forwardedKey?.({ panelId: 'preview-other', key: 'comment-next', accel: false }))
      act(() => forwardedKey?.({ panelId: PANEL, key: 'back', accel: false }))
      await act(async () => {})
      expect(latest.layer.request).toBeNull()
    })

    it('C-13 (HTML) a step in the window reveals its thread on the page', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.layer.onReveal?.('t2'))
      await waitFor(() => expect(fake.bridge.reveal).toHaveBeenCalledWith(PANEL, 't2'))
    })

    it('C-06 (HTML) the count names how many open comments changed, from the list main sent', async () => {
      const change = { state: 'changed' as const, was: 'Buy', now: 'Order' }
      fake.bridge.list.mockResolvedValue({
        ok: true,
        files: [fileView({ threads: [thread(1, { change }), thread(2), thread(3, { status: 'resolved', change })] })]
      })
      render(<Harness onValue={onValue} />)
      expect(latest.toolbar.changed).toBe(0)
      act(() => latest.toolbar.onToggleDrawer())
      await waitFor(() => expect(latest.toolbar.changed).toBe(1))
    })

    it('P-F22 (HTML) the toolbar counts open comments not found; a resolved one is history', async () => {
      fake.bridge.list.mockResolvedValue({
        ok: true,
        files: [fileView({ threads: [thread(1, { attached: false }), thread(2), thread(3, { status: 'resolved', attached: false })] })]
      })
      render(<Harness onValue={onValue} />)
      await waitFor(() => expect(latest.toolbar.notFound).toBe(1))
    })

    it('OD-06 (HTML) an open comment removed outside Erfana is noted in the drawer; one Erfana deleted is not; Copy text and dismiss', async () => {
      fake.bridge.list.mockResolvedValue({ ok: true, files: [fileView({ threads: [thread(1), thread(2)] })] })
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      await waitFor(() => expect(latest.drawer?.list.status).toBe('ready'))
      const [one, two] = [thread(1), thread(2)]
      await act(async () => {
        await latest.layer.onSave({ panelId: PANEL, op: 'deleteThread', fileKey: 'f1', threadKey: two.threadKey, rawHash: 'h' } as never)
      })
      fake.bridge.list.mockResolvedValue({ ok: true, files: [fileView({ threads: [] })] })
      act(() => latest.drawer?.onRetry())
      await waitFor(() => expect(latest.drawer?.removed).toHaveLength(1))
      expect(latest.drawer?.removed?.[0]).toMatchObject({ threadKey: one.threadKey })
      act(() => latest.drawer?.onCopyText?.('text'))
      expect(mocks.writeText).toHaveBeenCalledWith('text')
      act(() => latest.drawer?.onDismissRemoved?.())
      expect(latest.drawer?.removed).toEqual([])
    })

    it('OD-06 (HTML) a comment that is only damaged is not noted as removed, nor when Erfana then deletes the damaged block', async () => {
      const show = async (patch: Parameters<typeof fileView>[0], damagedCount: number): Promise<void> => {
        fake.bridge.list.mockResolvedValue({ ok: true, files: [fileView(patch)] })
        act(() => latest.drawer?.onRetry())
        await waitFor(() => expect(latest.drawer?.list.files[0]?.damaged).toHaveLength(damagedCount))
      }
      fake.bridge.list.mockResolvedValue({ ok: true, files: [fileView({ threads: [thread(1)] })] })
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      await waitFor(() => expect(latest.drawer?.list.status).toBe('ready'))
      await show({ damaged: [damaged(1, { threadKey: 't1' })] }, 1)
      expect(latest.drawer?.removed).toEqual([])
      await act(async () => {
        await latest.layer.onSave({ panelId: PANEL, op: 'deleteBlock', fileKey: 'f1', blockKey: 'b1', rawHash: 'h' })
      })
      await show({}, 0)
      expect(latest.drawer?.removed).toEqual([])
    })

    it('P-F21 the drawer offers to turn the mode on only while it is off', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      await waitFor(() => expect(latest.drawer?.list.status).toBe('ready'))
      act(() => latest.drawer?.onTurnOnMode?.())
      await waitFor(() => expect(latest.toolbar.mode).toBe(true))
      expect(fake.bridge.setMode).toHaveBeenCalledWith({ panelId: PANEL, on: true, showIcons: expect.any(Boolean) })
      expect(latest.drawer?.onTurnOnMode).toBeUndefined()
    })

    it('a bulk action goes out for this panel, and hears only this panel\'s settle', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      const request = { change: 'resolve', files: [] } as never
      await act(async () => {
        await latest.drawer?.bulk?.run(request)
      })
      expect(fake.bridge.bulk).toHaveBeenCalledWith({ panelId: PANEL, ...(request as object) })

      let emit: (event: { panelId: string }) => void = () => {}
      fake.bridge.onBulkSettled.mockImplementation((callback: typeof emit) => {
        emit = callback
        return () => {}
      })
      const heard = vi.fn()
      latest.drawer?.bulk?.onSettled(heard)
      emit({ panelId: 'preview-other' })
      expect(heard).not.toHaveBeenCalled()
      emit({ panelId: PANEL })
      expect(heard).toHaveBeenCalledWith({ panelId: PANEL })
    })

    it('E-005 an anchor status after the list wins over the flag the list was read with', async () => {
      fake.bridge.list.mockResolvedValue({
        ok: true,
        files: [fileView({ threads: [thread(1, { notVisible: true })] })]
      })
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      await waitFor(() => expect(latest.drawer?.list.status).toBe('ready'))
      const tags = (): string[] => {
        const drawer = latest.drawer!
        const [row] = drawerRows(drawer.list.files, new Set(drawer.notVisible)).open
        return row.tags.map(tag => tag.text)
      }
      expect(tags()).toContain(DRAWER_COPY.notVisible)
      // The element is rendered again: main reports nothing hidden.
      act(() => fake.emitAnchors({ panelId: PANEL, notVisible: [] }))
      expect(tags()).not.toContain(DRAWER_COPY.notVisible)
      act(() => fake.emitAnchors({ panelId: PANEL, notVisible: ['t1'] }))
      expect(tags()).toContain(DRAWER_COPY.notVisible)
    })

    it('re-reads on a page change while open', async () => {
      const { rerender } = render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      // Once when the page is ready, once when the drawer opens.
      await waitFor(() => expect(fake.bridge.list).toHaveBeenCalledTimes(2))
      rerender(<Harness onValue={onValue} filePath="/project/about.html" />)
      await waitFor(() => expect(fake.bridge.list).toHaveBeenCalledTimes(3))
    })

    it('goes full width in a narrow panel and hides its own page – through its panel gate', () => {
      render(<Harness onValue={onValue} width={500} />)
      act(() => latest.toolbar.onToggleDrawer())
      expect(latest.drawer?.full).toBe(true)
      expect(isCovered()).toBe(true)
    })

    it('in a narrow panel Select mode closes the list and moves focus to the page', async () => {
      render(<Harness onValue={onValue} width={500} />)
      act(() => latest.toolbar.onToggleDrawer())
      expect(latest.drawer?.full).toBe(true)
      // By mouse: a keyboard toggle focuses the page on its own, list or no list
      await act(async () => latest.toolbar.onToggleMode(false))
      expect(latest.toolbar.mode).toBe(true)
      expect(latest.drawer).toBeNull()
      await waitFor(() => expect(focusPage).toHaveBeenCalledWith(PANEL))
    })

    it('in a narrow panel opening the list ends Select mode, in main too', async () => {
      render(<Harness onValue={onValue} width={500} />)
      await act(async () => latest.toolbar.onToggleMode(false))
      expect(latest.toolbar.mode).toBe(true)
      await act(async () => latest.toolbar.onToggleDrawer())
      expect(latest.drawer?.full).toBe(true)
      expect(latest.toolbar.mode).toBe(false)
      expect(fake.bridge.setMode).toHaveBeenLastCalledWith(expect.objectContaining({ panelId: PANEL, on: false }))
    })

    it('in a wide panel the list and Select mode stay on together', async () => {
      render(<Harness onValue={onValue} />)
      await act(async () => latest.toolbar.onToggleDrawer())
      await act(async () => latest.toolbar.onToggleMode(false))
      expect(latest.drawer?.full).toBe(false)
      expect(latest.toolbar.mode).toBe(true)
      act(() => latest.drawer?.onClose())
      await act(async () => latest.toolbar.onToggleDrawer())
      expect(latest.toolbar.mode).toBe(true)
      expect(focusPage).not.toHaveBeenCalled()
    })

    it('stays a side panel without hiding anything in a wide one', () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      expect(latest.drawer?.full).toBe(false)
      expect(isCovered()).toBe(false)
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    })

    it('lifts the gate when the sheet closes, when the panel widens, and on unmount', () => {
      const { rerender, unmount } = render(<Harness onValue={onValue} width={500} />)
      act(() => latest.toolbar.onToggleDrawer())
      expect(isCovered()).toBe(true)
      act(() => latest.drawer?.onClose())
      expect(isCovered()).toBe(false)
      act(() => latest.toolbar.onToggleDrawer())
      expect(isCovered()).toBe(true)
      rerender(<Harness onValue={onValue} width={900} />)
      act(() => resizeAll())
      expect(latest.drawer?.full).toBe(false)
      expect(isCovered()).toBe(false)
      rerender(<Harness onValue={onValue} width={500} />)
      act(() => resizeAll())
      expect(isCovered()).toBe(true)
      unmount()
      expect(isCovered()).toBe(false)
    })

    // Owner bug: with the drawer open on one preview tab, switching to another
    // froze the other tab on its still frame. dockview hides an inactive tab
    // with `display: none`, so the hidden root measures 0×0 – which read as
    // "narrow" – and the full-width drawer's hide was the window's GLOBAL
    // occluder, which hides every preview, the one on screen included.
    it('a tab dockview hides keeps a side drawer a side drawer, and hides no other preview', () => {
      const { rerender } = render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      expect(latest.drawer?.full).toBe(false)
      rerender(<Harness onValue={onValue} width={0} height={0} />)
      act(() => resizeAll())
      expect(latest.drawer?.full).toBe(false)
      expect(isCovered()).toBe(false)
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    })

    it('a full-width drawer never hides the window\'s other previews – not even while its tab is hidden', () => {
      const { rerender } = render(<Harness onValue={onValue} width={500} />)
      act(() => latest.toolbar.onToggleDrawer())
      expect(latest.drawer?.full).toBe(true)
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
      rerender(<Harness onValue={onValue} width={0} height={0} />)
      act(() => resizeAll())
      // The last real width stands: the tab comes back as the sheet it left,
      // its own page still gated, so it is never shown over the sheet.
      expect(latest.drawer?.full).toBe(true)
      expect(isCovered()).toBe(true)
      expect(usePreviewCoveredStore.getState().covered).toEqual(new Set([PANEL]))
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    })

    it('Show in preview reveals the thread', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      const [row] = drawerRows(
        [fileView({ threads: [thread(1, { notVisible: true })] })],
        new Set()
      ).open
      act(() => latest.drawer?.onReveal(row))
      expect(fake.bridge.reveal).toHaveBeenCalledWith(PANEL, 't1')
    })

    it('I-6 a target that stays hidden gets the drawer\'s visible note', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      act(() => usePreviewCommentStore.getState().patch(PANEL, { notVisible: ['t1'] }))
      const [row] = drawerRows([fileView({ threads: [thread(1)] })], new Set(['t1'])).open
      act(() => latest.drawer?.onReveal(row))
      expect(latest.drawer?.revealNote ?? null).toBeNull()
      await waitFor(() => expect(latest.drawer?.revealNote).toBe(DRAWER_COPY.notOnScreen))
    })

    it('I-6 a target its closed section hid: the page reports it visible, and no note comes', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      act(() => usePreviewCommentStore.getState().patch(PANEL, { notVisible: ['t1'] }))
      const [row] = drawerRows([fileView({ threads: [thread(1)] })], new Set(['t1'])).open
      act(() => latest.drawer?.onReveal(row))
      act(() => usePreviewCommentStore.getState().patch(PANEL, { notVisible: [] }))
      await act(() => new Promise(done => setTimeout(done, REVEAL_SETTLE_MS + 50)))
      expect(latest.drawer?.revealNote ?? null).toBeNull()
    })

    it('Show in preview closes a full-width drawer first', () => {
      render(<Harness onValue={onValue} width={500} />)
      act(() => latest.toolbar.onToggleDrawer())
      const [row] = drawerRows([fileView({ threads: [thread(1)] })], new Set()).open
      act(() => latest.drawer?.onReveal(row))
      expect(latest.drawer).toBeNull()
    })

    it('H3 a full-width drawer closed by Show in preview hands focus natively to the page', async () => {
      render(<Harness onValue={onValue} width={500} />)
      act(() => latest.toolbar.onToggleDrawer())
      const [row] = drawerRows([fileView({ threads: [thread(1)] })], new Set()).open
      act(() => latest.drawer?.onReveal(row))
      await waitFor(() => expect(focusPage).toHaveBeenCalledWith(PANEL))
    })

    it('a side drawer keeps focus on its row after Show in preview', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      const [row] = drawerRows([fileView({ threads: [thread(1)] })], new Set()).open
      act(() => latest.drawer?.onReveal(row))
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      expect(focusPage).not.toHaveBeenCalled()
      expect(latest.drawer).not.toBeNull()
    })

    it('a block row has nothing to reveal and opens in source', () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      const [row] = drawerRows([fileView({ damaged: [damaged(1)] })], new Set()).cantEdit
      act(() => latest.drawer?.onReveal(row))
      expect(fake.bridge.reveal).not.toHaveBeenCalled()
      act(() => latest.drawer?.onOpenInSource(row))
      expect(mocks.openAsSource).toHaveBeenCalledWith(undefined, '/project/index.html', 41)
    })

    it('Open opens the threads window from the drawer', () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      const [row] = drawerRows([fileView({ damaged: [damaged(1)] })], new Set()).cantEdit
      act(() => latest.drawer?.onOpen(row))
      expect(latest.layer.request).toMatchObject({
        kind: 'threads',
        blockKeys: ['b1'],
        threadKeys: [],
        opener: 'drawer',
        // M7: the file rides along, so a failed read can name it.
        file: { fileKey: 'f1', displayPath: 'index.html', frame: false }
      })
      // A block row has no element to bring into view.
      expect(fake.bridge.reveal).not.toHaveBeenCalled()
    })

    it('§19 Rev 4 Open on a thread also reveals its element behind the window – unfolding a closed <details> – and keeps the drawer', () => {
      render(<Harness onValue={onValue} width={500} />)
      act(() => latest.toolbar.onToggleDrawer())
      const [row] = drawerRows([fileView({ threads: [thread(1, { notVisible: true })] })], new Set()).open
      act(() => latest.drawer?.onOpen(row))
      expect(fake.bridge.reveal).toHaveBeenCalledWith(PANEL, 't1')
      expect(latest.layer.request).toMatchObject({ kind: 'threads', threadKeys: ['t1'], opener: 'drawer' })
      // Unlike Show in preview, the window takes over: the drawer stays.
      expect(latest.drawer).not.toBeNull()
    })

    it('the drawer icons checkbox goes through main', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      act(() => latest.drawer?.onShowIconsChange(false))
      await waitFor(() =>
        expect(fake.bridge.setMode).toHaveBeenCalledWith({
          panelId: PANEL,
          on: false,
          showIcons: false
        })
      )
    })
  })

  describe('R-013 window close, focus return and live-region announcements', () => {
    it('announces "Comment saved" and closes the window after an add', async () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(menuDraft({ kind: 'open' })))
      act(() =>
        latest.layer.onWritten(
          { panelId: PANEL, op: 'add', draftToken: 'a'.repeat(32), text: '' },
          'index.html'
        )
      )
      expect(latest.layer.request).toBeNull()
      await waitFor(() => expect(focusPage).toHaveBeenCalledWith(PANEL))
    })

    it.each([
      [{ op: 'setStatus', status: 'resolved' }],
      [{ op: 'setStatus', status: 'open' }],
      [{ op: 'deleteThread' }],
      [{ op: 'reply', text: 'x' }]
    ])('re-reads the list after %o', async (op) => {
      render(<Harness onValue={onValue} />)
      act(() =>
        latest.layer.onWritten(
          {
            panelId: PANEL,
            fileKey: 'f1',
            threadKey: 't1',
            rawHash: 'a'.repeat(64),
            ...op
          } as never,
          ''
        )
      )
      await waitFor(() => expect(fake.bridge.list).toHaveBeenCalled())
    })

    it('closing the menu without choosing returns focus to the page', async () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(menuDraft()))
      act(() => latest.layer.onMenuClose(false))
      expect(latest.layer.menu).toBeNull()
      await waitFor(() => expect(focusPage).toHaveBeenCalled())
    })

    it('H2 a window closed for "Go to tab" does not hand focus back to the page', async () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(menuDraft({ kind: 'open' })))
      expect(latest.layer.request).not.toBeNull()
      act(() => latest.layer.onCloseWindow(false))
      expect(latest.layer.request).toBeNull()
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      await new Promise(resolve => requestAnimationFrame(resolve))
      expect(focusPage).not.toHaveBeenCalled()
    })

    it('a window opened from the drawer does not hand focus to the page', async () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      const [row] = drawerRows([fileView({ threads: [thread(1)] })], new Set()).open
      act(() => latest.drawer?.onOpen(row))
      act(() => latest.layer.onCloseWindow())
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      expect(focusPage).not.toHaveBeenCalled()
    })
  })

  describe('§19 Rev 4 owner test: open in source', () => {
    it('Open in file closes the window, opens the editor at the line, and leaves focus to it', async () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(pinDraft()))
      expect(latest.layer.request).not.toBeNull()
      act(() => latest.layer.onOpenInSource('/project/index.html', 11))
      expect(latest.layer.request).toBeNull()
      expect(mocks.openAsSource).toHaveBeenCalledWith(undefined, '/project/index.html', 11)
      // Not handed back to the page a frame later (H2): the editor has it.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      await new Promise(resolve => requestAnimationFrame(resolve))
      expect(focusPage).not.toHaveBeenCalled()
    })

    it("the drawer's Open in file leaves the drawer open", () => {
      render(<Harness onValue={onValue} />)
      act(() => latest.toolbar.onToggleDrawer())
      const [row] = drawerRows([fileView({ damaged: [damaged(1)] })], new Set()).cantEdit
      act(() => latest.drawer?.onOpenInSource(row))
      expect(mocks.openAsSource).toHaveBeenCalled()
      expect(latest.drawer).not.toBeNull()
    })
  })

  describe('I-23 text carried by Pick again stays in view until it is kept', () => {
    const TARGET = { tag: 'p', classes: [], line: 4, excerpt: 'Text' }
    const onCommented = () => ({ ...pinDraft(), draftToken: 'a'.repeat(32), draftKey: 'b'.repeat(32), target: TARGET })

    afterEach(() => carriedDrafts.clear(PANEL))

    it('I-23 in comment mode, a pick on a commented element opens a new comment there', () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitMode({ panelId: PANEL, on: true, reason: 'shortcut' }))
      carriedDrafts.put(PANEL, 'Make it bigger')
      act(() => fake.emitDraft(onCommented()))
      expect(latest.layer.request).toMatchObject({ kind: 'new', draftToken: 'a'.repeat(32), draftKey: 'b'.repeat(32), target: TARGET })
    })

    it('I-23 with the mode off, it opens the thread: the text waits', () => {
      render(<Harness onValue={onValue} />)
      carriedDrafts.put(PANEL, 'Make it bigger')
      act(() => fake.emitDraft(onCommented()))
      expect(latest.layer.request).toMatchObject({ kind: 'threads' })
      expect(carriedDrafts.peek(PANEL)).toBe('Make it bigger')
    })

    it('I-23 with no draft from main, it opens the thread: nothing can be saved there', () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitMode({ panelId: PANEL, on: true, reason: 'shortcut' }))
      carriedDrafts.put(PANEL, 'Make it bigger')
      act(() => fake.emitDraft(pinDraft()))
      expect(latest.layer.request).toMatchObject({ kind: 'threads' })
    })

    it('I-23 with nothing carried, a pick on a commented element opens its thread (C-22)', () => {
      render(<Harness onValue={onValue} />)
      act(() => fake.emitMode({ panelId: PANEL, on: true, reason: 'shortcut' }))
      act(() => fake.emitDraft(onCommented()))
      expect(latest.layer.request).toMatchObject({ kind: 'threads' })
    })
  })

  describe('§19 Rev 4 owner test: the window belongs to its tab', () => {
    it('is not drawn while another tab is shown, and comes back with its tab', () => {
      const { rerender } = render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(pinDraft()))
      const shown = latest.layer.request
      expect(shown).not.toBeNull()
      rerender(<Harness onValue={onValue} visible={false} />)
      expect(latest.layer.request).toBeNull()
      rerender(<Harness onValue={onValue} visible />)
      // The same request: kept while hidden, never re-minted.
      expect(latest.layer.request).toBe(shown)
    })

    it('a hidden tab drops its element menu – it pointed at a page no longer on screen', async () => {
      const { rerender } = render(<Harness onValue={onValue} />)
      act(() => fake.emitDraft(menuDraft()))
      expect(latest.layer.menu).not.toBeNull()
      rerender(<Harness onValue={onValue} visible={false} />)
      expect(latest.layer.menu).toBeNull()
      rerender(<Harness onValue={onValue} visible />)
      expect(latest.layer.menu).toBeNull()
      // Dropped quietly: no native focus handed to a page that is not shown.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      expect(focusPage).not.toHaveBeenCalled()
    })
  })

  it('stores the identity with the notice marked seen', async () => {
    const updateCommentIdentity = vi.fn(async () => true)
    useGlobalSettingsStore.setState({ updateCommentIdentity })
    render(<Harness onValue={onValue} />)
    await act(async () => {
      await latest.layer.onSaveIdentity({ name: 'Ada', email: '' })
      await latest.layer.onSaveIdentity({ name: 'Ada', email: 'a@b.io' })
    })
    expect(updateCommentIdentity).toHaveBeenNthCalledWith(1, {
      authorName: 'Ada',
      authorEmail: undefined,
      identityNoticeSeen: true
    })
    expect(updateCommentIdentity).toHaveBeenNthCalledWith(2, {
      authorName: 'Ada',
      authorEmail: 'a@b.io',
      identityNoticeSeen: true
    })
  })

  it('ignores Add comment for a draft with no token', () => {
    render(<Harness onValue={onValue} />)
    act(() => latest.layer.onAddComment(menuDraft({ draftToken: undefined })))
    expect(latest.layer.request).toBeNull()
  })

  it('Pick again leaves a mode that is already on alone', async () => {
    render(<Harness onValue={onValue} />)
    act(() => latest.toolbar.onToggleMode(false))
    await waitFor(() => expect(fake.bridge.setMode).toHaveBeenCalledTimes(1))
    act(() => latest.layer.onPickAgain())
    expect(fake.bridge.setMode).toHaveBeenCalledTimes(1)
  })

  it('Pick again closes the window and turns comment mode on', async () => {
    render(<Harness onValue={onValue} />)
    act(() => fake.emitDraft(menuDraft({ kind: 'open' })))
    act(() => latest.layer.onPickAgain())
    expect(latest.layer.request).toBeNull()
    await waitFor(() => expect(latest.toolbar.mode).toBe(true))
  })

  it('copies raw text through the clipboard service (#530)', () => {
    render(<Harness onValue={onValue} />)
    act(() => latest.layer.onCopyRaw('raw'))
    expect(mocks.writeText).toHaveBeenCalledWith('raw')
  })

  it('saves through the gateway and measures the page area', async () => {
    render(<Harness onValue={onValue} />)
    await act(async () => {
      await latest.layer.onSave({
        panelId: PANEL,
        op: 'add',
        draftToken: 'a'.repeat(32),
        text: 'x'
      })
    })
    expect(fake.bridge.save).toHaveBeenCalled()
    act(() => latest.layer.onRefresh())
    await waitFor(() => expect(fake.bridge.list).toHaveBeenCalled())
  })
})
