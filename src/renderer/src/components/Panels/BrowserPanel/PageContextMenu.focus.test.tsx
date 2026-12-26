// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What has the window's focus at the moment the page menu asks main to edit the page. Main edits the page at once,
 * and the menu's own way back to the page (`onClosed`) starts only after the request. The menu itself gives focus
 * back to its opener first: the page when it had the keys, the terminal when that had them. Real menu, real focus.
 */
import { StrictMode, type ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { steps, page } = vi.hoisted(() => ({ steps: [] as string[], page: { element: null as HTMLElement | null } }))
const focused = (): string => document.activeElement?.tagName.toLowerCase() ?? 'none'
vi.mock('../../../services/browserTabGateway', () => ({
  browserTabGateway: {
    contextAction: vi.fn(async ({ action }: { action: string }) => {
      steps.push(`${action} asked, focus in ${focused()}`)
      return { ok: true }
    })
  }
}))
vi.mock('../../../services/browser/pageHost/pageHostLayer', () => ({
  pageHostLayer: { focus: () => (page.element?.focus(), true), shownRects: () => [] }
}))
vi.mock('../../../services/browser/browserStill', () => ({ browserStill: { release: vi.fn() }, CONTEXT_MENU_STILL_HOLDER: 'contextMenu' }))

import { PageContextMenu } from './PageContextMenu'
import type { ContextAction } from './browserMenus.logic'
import { useBrowserChromeStore } from '../../../stores/useBrowserChromeStore'

const TAB = 'browser-tab-1'
let terminal: HTMLTextAreaElement

beforeEach(() => {
  const portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  terminal = document.createElement('textarea')
  // eslint-disable-next-line no-restricted-syntax -- a test stand-in for the page host's <webview> (jsdom loads nothing)
  page.element = document.createElement('webview')
  page.element.tabIndex = -1
  document.body.append(portalRoot, terminal, page.element)
  steps.length = 0
})

afterEach(() => {
  cleanup()
  useBrowserChromeStore.setState({ menu: null })
  document.body.innerHTML = ''
})

function choose(action: ContextAction, label: RegExp, wrapper?: (props: { children: ReactNode }) => ReactNode): void {
  render(<PageContextMenu tabId={TAB} pageOrigin={() => null} onClosed={() => steps.push('menu closed')} />, { wrapper })
  act(() => useBrowserChromeStore.getState().openMenu({ tabId: TAB, menuId: 'm1', items: [action], linkOrigin: null, at: { x: 40, y: 30 } }))
  const item = screen.getByRole('menuitem', { name: label })
  expect(screen.getByRole('menu').contains(document.activeElement), 'the menu has the keys').toBe(true)
  // Nothing closed it as it opened – in development an effect's extra cleanup once did.
  expect(steps).toEqual([])
  fireEvent.click(item)
}

/** Asked for once, with the focus in the page; and the menu closed once, though taking that focus closes it too. */
function expectAsked(action: ContextAction): void {
  expect(steps.filter((step) => step !== 'menu closed')).toEqual([`${action} asked, focus in webview`])
  expect(steps.filter((step) => step === 'menu closed')).toHaveLength(1)
}

describe('an item that edits the page is asked for while the page has the focus', () => {
  const EDITS: ReadonlyArray<readonly [ContextAction, RegExp]> = [
    ['copy', /^Copy/],
    ['paste', /^Paste/],
    ['selectAll', /^Select all/]
  ]
  const MODES = [
    ['as built', undefined],
    ['as in development (StrictMode)', StrictMode as unknown as (props: { children: ReactNode }) => ReactNode]
  ] as const

  describe.each(MODES)('%s', (_mode, wrapper) => {
    it.each(EDITS)('%s, with the terminal typing before the menu', (action, label) => {
      terminal.focus()
      choose(action, label, wrapper)
      expectAsked(action)
    })

    it.each(EDITS)('%s, with the page typing before the menu', (action, label) => {
      page.element?.focus()
      choose(action, label, wrapper)
      expectAsked(action)
    })

    it.each(EDITS)('%s, with nothing focused before the menu', (action, label) => {
      choose(action, label, wrapper)
      expectAsked(action)
    })
  })
})
