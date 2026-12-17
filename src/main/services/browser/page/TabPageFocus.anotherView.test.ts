// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * `focusPlaceOf` (#530): where the app's keyboard focus is for a tab's page focus request – so the request neither
 * takes the keyboard from an HTML preview or another tab the user went to, nor waits for a window focus that a
 * platform never reports while the window's own contents hold the keyboard. Split from `TabPageFocus.test.ts`:
 * `electron` is mocked at module scope here.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const focused = vi.hoisted(() => ({ contents: null as object | null }))
vi.mock('electron', () => ({ webContents: { getFocusedWebContents: () => focused.contents } }))

import { focusPlaceOf, type FocusPlace } from './TabPageFocus'
import { windowViewStack } from '../../windowViews/WindowViewStack'

const page = { id: 'page' }
const windowPage = { id: 'window' }
const layerContents = { id: 'layer' }
const preview = { id: 'preview' }
const hiddenTab = { id: 'hidden-tab' }
const otherWindow = { id: 'other-window' }

/** An app window with its menu layer and an HTML preview on it; a hidden tab's view was taken off it. */
function appWindow(): Parameters<typeof focusPlaceOf>[0] {
  const host = { contentView: { addChildView: vi.fn(), removeChildView: vi.fn() }, isDestroyed: () => false, webContents: windowPage }
  const stack = windowViewStack(host)
  stack.add({ webContents: layerContents }, 'layer')
  stack.add({ webContents: preview }, 'page')
  const hidden = { webContents: hiddenTab }
  stack.add(hidden, 'page')
  stack.remove(hidden)
  return host
}

describe('focusPlaceOf (#530)', () => {
  beforeEach(() => {
    focused.contents = null
  })

  it.each<[string, object | null, FocusPlace]>([
    ['no contents (another app is active)', null, 'none'],
    ['the tab\'s own page', page, 'own'],
    ['Erfana\'s own document', windowPage, 'own'],
    ['the window\'s menu layer', layerContents, 'own'],
    ['an HTML preview on the window', preview, 'another'],
    ['a tab view taken off the window (hidden)', hiddenTab, 'outside'],
    ['another window\'s contents (a DevTools window)', otherWindow, 'outside']
  ])('focus in %s: %s', (_what, contents, expected) => {
    focused.contents = contents
    expect(focusPlaceOf(appWindow(), page)).toBe(expected)
  })
})
