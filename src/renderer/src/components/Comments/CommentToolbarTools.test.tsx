// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The comment tools in the preview toolbar
 * (docs/designs/comments/html-preview-comments.md §10.1, §10.10; R-010, R-021;
 * comments-v2 C-15, C-20, OD-04: two tools since the icons toggle moved to the drawer).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CommentUnavailableReasonSchema } from '../../../../shared/ipc/preview-comment-schema'
import { TOOL_COPY, unavailableTooltip } from './commentCopy'
import { CommentToolbarTools, selectModeTool, type CommentToolbarToolsProps } from './CommentToolbarTools'
import { HTML_WORDS, MARKDOWN_WORDS } from './commentCopyWords'
import { CommentWordsContext } from './commentWords'

function setup(patch: Partial<CommentToolbarToolsProps> = {}) {
  const props: CommentToolbarToolsProps = {
    mode: false,
    drawerOpen: false,
    drawerId: 'drawer-1',
    counts: null,
    ready: true,
    unavailable: null,
    onToggleMode: vi.fn(),
    onToggleDrawer: vi.fn(),
    ...patch
  }
  return { props, ...render(<CommentToolbarTools {...props} />) }
}

const modeButton = () => screen.getByTestId('preview-band-comment-mode')
const listButton = () => screen.getByTestId('preview-band-comments')

describe('CommentToolbarTools', () => {
  describe('R-010 toggles', () => {
    it('mode is a pressed toggle with its shortcut (#507: Select mode, both chords)', async () => {
      const user = userEvent.setup()
      const { props, rerender } = setup()
      expect(modeButton()).toHaveAccessibleName('Select mode')
      expect(modeButton()).toHaveAttribute('aria-pressed', 'false')
      expect(modeButton()).toHaveAttribute('aria-keyshortcuts', 'Control+E Control+Alt+M')
      await user.click(modeButton())
      expect(props.onToggleMode).toHaveBeenCalledWith(false)
      rerender(<CommentToolbarTools {...props} mode />)
      expect(modeButton()).toHaveAttribute('aria-pressed', 'true')
      // The pressed state is aria-pressed; the tooltip names the mode and both chords, on or off (D6).
      expect(modeButton()).toHaveAttribute('data-tip', 'Select mode (Ctrl+E or Ctrl+Alt+M)')
    })

    it('tells a keyboard activation apart from a click', () => {
      const { props } = setup()
      fireEvent.click(modeButton(), { detail: 0 })
      expect(props.onToggleMode).toHaveBeenCalledWith(true)
    })

    // Changed expectation: preview toolbars are icons only, so the name is also the tooltip.
    it('the count is a disclosure named "3 comments", drawn as the icon and the number', async () => {
      const user = userEvent.setup()
      const { props, rerender } = setup({ counts: { open: 3, resolved: 1, attention: 0 } })
      expect(listButton()).toHaveAccessibleName('3 comments')
      expect(listButton()).toHaveTextContent(/^3$/)
      expect(listButton()).toHaveAttribute('data-tip', '3 comments')
      expect(listButton()).toHaveAttribute('aria-expanded', 'false')
      expect(listButton()).not.toHaveAttribute('aria-controls')
      await user.click(listButton())
      expect(props.onToggleDrawer).toHaveBeenCalled()
      rerender(<CommentToolbarTools {...props} drawerOpen />)
      expect(listButton()).toHaveAttribute('aria-expanded', 'true')
      expect(listButton()).toHaveAttribute('aria-controls', 'drawer-1')
    })

    // Changed expectation under C-15 (was 'shows the badge with "· !n"' and "Comments, 4 open, 2 need attention").
    it('C-15 damaged comments are the ▲ attention counter, a shape; the name adds only non-zero parts', () => {
      const { rerender, props } = setup({ counts: { open: 4, resolved: 0, attention: 2 } })
      const counter = listButton().querySelector('.erf-counter--attention')
      expect(counter).toHaveTextContent('2')
      expect(listButton()).toHaveAccessibleName('4 comments, 2 damaged')
      rerender(<CommentToolbarTools {...props} counts={{ open: 7, resolved: 0, attention: 1 }} changed={4} />)
      expect(listButton()).toHaveAccessibleName('7 comments, 4 changed, 1 damaged')
      rerender(<CommentToolbarTools {...props} counts={{ open: 1, resolved: 0, attention: 0 }} />)
      expect(listButton()).toHaveAccessibleName('1 comment')
      expect(listButton().querySelector('.erf-counter--attention')).toBeNull()
    })

    // Changed expectation: icons only, so no visible word and no number.
    it('P-F22 D-12 comments not found show as a quiet hint with no place, and in the name', () => {
      setup({ counts: { open: 3, resolved: 0, attention: 1 } as never, notFound: 2 })
      expect(within(listButton()).getByText('2 not found')).toHaveClass('erf-counter')
      expect(listButton()).toHaveAccessibleName('3 comments, 2 not found, 1 damaged')
      expect(listButton()).toHaveAttribute('data-tip', '3 comments, 2 not found, 1 damaged')
    })

    it('P-F22 no not-found comments, no hint', () => {
      setup({ counts: { open: 3, resolved: 0, attention: 0 } as never, notFound: 0 })
      expect(within(listButton()).queryByText(/not found/)).toBeNull()
    })

    it('with no open comments the count is the icon alone, named "Comments"', () => {
      setup({ counts: { open: 0, resolved: 2, attention: 0 } })
      expect(listButton()).toHaveTextContent(/^$/)
      expect(listButton()).toHaveAccessibleName('Comments')
      expect(listButton().querySelector('.erf-comment-count__number')).toBeNull()
    })

    it('shows the icon and the number at every width, with no width rule to hide them', () => {
      setup({ counts: { open: 7, resolved: 0, attention: 0 } })
      expect(listButton().querySelector('.erf-comment-count__icon svg')).not.toBeNull()
      expect(listButton().querySelector('.erf-comment-count__number')).toHaveTextContent('7')
      const css = readFileSync(resolve(__dirname, 'CommentToolbarTools.css'), 'utf8')
      expect(css).not.toMatch(/@container/)
    })

    it('C-20 the icons toggle is gone from the row at every tier: two tools only', () => {
      setup({ counts: { open: 2, resolved: 0, attention: 0 } })
      expect(screen.queryByTestId('preview-band-comment-icons')).toBeNull()
      expect(screen.getAllByRole('button')).toHaveLength(2)
      expect(screen.queryByRole('button', { name: TOOL_COPY.pins })).toBeNull()
    })

    it('mode is disabled before the page has loaded', async () => {
      const user = userEvent.setup()
      const { props } = setup({ ready: false })
      expect(modeButton()).toHaveAttribute('aria-disabled', 'true')
      expect(modeButton().dataset.tip).toBe(TOOL_COPY.modeNotReady)
      await user.click(modeButton())
      expect(props.onToggleMode).not.toHaveBeenCalled()
      // The list still opens: reading comments needs no live page.
      expect(listButton()).not.toHaveAttribute('aria-disabled')
    })

    it('a blocked mode that is on can still be switched off', async () => {
      const user = userEvent.setup()
      const { props } = setup({ mode: true, ready: false })
      await user.click(modeButton())
      expect(props.onToggleMode).toHaveBeenCalled()
    })
  })

  describe('R-021 unavailable state', () => {
    it.each(CommentUnavailableReasonSchema.options)('explains %s in the mode tooltip', reason => {
      setup({ unavailable: reason })
      expect(modeButton()).toHaveAttribute('aria-disabled', 'true')
      expect(modeButton().dataset.tip).toBe(unavailableTooltip(reason))
    })

    // C-20: the icons tool these rows also checked is the drawer's checkbox now.
    it.each(['disabled', 'too-large', 'encoding', 'prepare-failed'] as const)(
      'blocks the list too when the file is unreadable (%s)',
      async reason => {
        const user = userEvent.setup()
        const { props } = setup({ unavailable: reason })
        expect(listButton()).toHaveAttribute('aria-disabled', 'true')
        expect(listButton().dataset.tip).toBe(unavailableTooltip(reason))
        await user.click(listButton())
        expect(props.onToggleDrawer).not.toHaveBeenCalled()
      }
    )

    it.each(['page-too-large', 'overlay-removed', 'document-replaced'] as const)(
      'keeps the list usable when only the overlay is out (%s)',
      reason => {
        setup({ unavailable: reason })
        expect(listButton()).not.toHaveAttribute('aria-disabled')
      }
    )

    it('a blocked list that is open can still be closed', async () => {
      const user = userEvent.setup()
      const { props } = setup({ unavailable: 'encoding', drawerOpen: true })
      await user.click(listButton())
      expect(props.onToggleDrawer).toHaveBeenCalled()
    })
  })

  describe('#507 M3 per-host toggle: both previews are Select mode (Markdown since S8b, HTML since S8c)', () => {
    it('S8c: the HTML host (the band, HTML words) draws the Select-mode toggle with its description', () => {
      setup({ modeTool: selectModeTool() })
      expect(modeButton()).toHaveAccessibleName('Select mode')
      expect(modeButton()).toHaveAttribute('aria-keyshortcuts', 'Control+E Control+Alt+M')
      expect(modeButton()).toHaveAttribute('data-tip', 'Select mode (Ctrl+E or Ctrl+Alt+M)')
      expect(modeButton()).toHaveAccessibleDescription('Shortcut: Ctrl+E or Ctrl+Alt+M.')
      expect(modeButton().querySelector('svg.lucide-square-mouse-pointer')).not.toBeNull()
      expect(modeButton().querySelector('svg.lucide-message-square-plus')).toBeNull()
      expect(modeButton()).not.toHaveAccessibleName(/comment mode/i)
    })

    it('without a host tool, the toggle is the Select-mode toggle too: no host can draw the old comment-mode one', () => {
      setup()
      expect(modeButton()).toHaveAccessibleName('Select mode')
      expect(modeButton()).toHaveAccessibleDescription('Shortcut: Ctrl+E or Ctrl+Alt+M.')
      expect(modeButton().querySelector('svg.lucide-square-mouse-pointer')).not.toBeNull()
    })

    it('S8c M13: the HTML host\'s blocked toggle is described by its HTML reason first, then both chords', () => {
      const reason = HTML_WORDS.modeUnavailable('page.html is read-only.')
      setup({ modeTool: selectModeTool(), modeUnavailableText: reason })
      expect(reason).toBe('Select mode is unavailable: page.html is read-only.')
      expect(modeButton()).toHaveAttribute('aria-disabled', 'true')
      expect(modeButton()).toHaveAccessibleDescription(`${reason} Shortcut: Ctrl+E or Ctrl+Alt+M.`)
    })

    it('the Select-mode tool: square-mouse-pointer, "Select mode", both chords, the Select-mode tooltip', async () => {
      const user = userEvent.setup()
      const onToggleMode = vi.fn()
      render(
        <CommentWordsContext.Provider value={MARKDOWN_WORDS}>
          <CommentToolbarTools
            mode={false}
            drawerOpen={false}
            drawerId="drawer-1"
            counts={null}
            ready
            unavailable={null}
            variant="toolbar"
            onToggleMode={onToggleMode}
            onToggleDrawer={vi.fn()}
            modeTool={selectModeTool()}
          />
        </CommentWordsContext.Provider>
      )
      expect(modeButton()).toHaveAccessibleName('Select mode')
      expect(modeButton()).toHaveAttribute('aria-keyshortcuts', 'Control+E Control+Alt+M')
      expect(modeButton()).toHaveAttribute('data-tip', 'Select mode (Ctrl+E or Ctrl+Alt+M)')
      expect(modeButton()).toHaveAttribute('aria-pressed', 'false')
      expect(modeButton().querySelector('svg.lucide-square-mouse-pointer')).not.toBeNull()
      await user.click(modeButton())
      expect(onToggleMode).toHaveBeenCalledWith(false)
    })

    it('M13: both chords are reachable through aria-describedby, with no reason while the toggle can be used', () => {
      setup({ modeTool: selectModeTool() })
      expect(modeButton()).toHaveAccessibleDescription('Shortcut: Ctrl+E or Ctrl+Alt+M.')
      const described = document.getElementById(modeButton().getAttribute('aria-describedby') ?? '')
      expect(described).toHaveClass('erf-comment-sr')
    })

    it('M13: a blocked toggle is described by its reason first, then both chords', () => {
      const reason = MARKDOWN_WORDS.modeUnavailable('notes.md is read-only.')
      setup({ modeTool: selectModeTool(), modeUnavailableText: reason })
      expect(modeButton()).toHaveAttribute('aria-disabled', 'true')
      expect(modeButton()).toHaveAttribute('data-tip', reason)
      expect(modeButton()).toHaveAccessibleDescription(`${reason} Shortcut: Ctrl+E or Ctrl+Alt+M.`)
    })

    it('M3: a host tool without a description draws no hidden text and no aria-describedby; its own tooltip wins', () => {
      const tooltip = vi.fn((on: boolean) => (on ? 'Pick is on' : 'Pick is off'))
      const { container } = setup({ mode: true, modeTool: { icon: 'square-mouse-pointer', name: 'Pick', keyShortcuts: 'Control+P', tooltip } })
      expect(modeButton()).toHaveAccessibleName('Pick')
      expect(modeButton()).not.toHaveAttribute('aria-describedby')
      expect(modeButton()).toHaveAttribute('data-tip', 'Pick is on')
      expect(tooltip).toHaveBeenCalledWith(true)
      expect(container.querySelector('.erf-comment-sr')).toBeNull()
    })
  })

  describe('P-F17 saving', () => {
    it('while a saved comment\'s icon is on its way the count is busy and says so in words', () => {
      const { rerender, props } = setup({ counts: { open: 2, resolved: 0, attention: 0 }, saving: true })
      expect(listButton()).toHaveAttribute('aria-busy', 'true')
      expect(within(listButton()).getByText('Saving…')).toBeInTheDocument()
      rerender(<CommentToolbarTools {...props} saving={false} />)
      expect(listButton()).not.toHaveAttribute('aria-busy')
      expect(within(listButton()).queryByText('Saving…')).toBeNull()
    })
  })

  describe('narrow toolbar tiers (PreviewNavControls.css)', () => {
    const css = readFileSync(resolve(__dirname, '../Panels/HtmlPreviewPanel/components/PreviewNavControls.css'), 'utf8')
    const blocks = [...css.matchAll(/@container \(width < (\d+)px\) \{([\s\S]*?)\n\}/g)].map(m => ({
      width: Number(m[1]),
      body: m[2]
    }))

    // Changed expectation under C-20 (was "Show comment icons gives way first – in the narrow tier, before Find"):
    // the icons tool left the row at every tier, so only Find's tier remains to check.
    it('C-20 Find keeps its tier at the editor area minimum; no comment tool needs one', () => {
      setup()
      const find = blocks.find(b => b.body.includes("aria-label='Find'"))
      expect(find, 'Find has no tier').toBeDefined()
      // Find stays at the editor area's minimum width (400px).
      expect(find?.width).toBeLessThanOrEqual(400)
    })

    it('Select mode and the list stay in every tier', () => {
      setup()
      for (const name of [modeButton(), listButton()].map(b => b.getAttribute('aria-label'))) {
        for (const block of blocks) expect(block.body).not.toContain(`aria-label='${name}'`)
      }
      expect(css).not.toMatch(/erf-band__tool--count\s*\{[^}]*display:\s*none/)
    })
  })

  describe('#530 the app tooltip instead of a native title (audit A12)', () => {
    it('neither tool carries a native title; both carry the tooltip text', () => {
      setup({ counts: { open: 3, resolved: 0, attention: 0 } })
      for (const tool of [modeButton(), listButton()]) {
        expect(tool).not.toHaveAttribute('title')
        expect(tool.getAttribute('data-tip')).toBeTruthy()
      }
    })

    it('a toggle described by its hidden text takes the bubble only, so nothing is read twice', () => {
      setup({ modeTool: selectModeTool() })
      expect(modeButton()).not.toHaveAttribute('aria-description')
      expect(modeButton()).toHaveAccessibleDescription('Shortcut: Ctrl+E or Ctrl+Alt+M.')
    })

    it('a host tool without a description is described by its tooltip, as its title did', () => {
      setup({ mode: true, modeTool: { icon: 'square-mouse-pointer', name: 'Pick', keyShortcuts: 'Control+P', tooltip: () => 'Pick is on' } })
      expect(modeButton()).toHaveAccessibleDescription('Pick is on')
    })

    it('the count repeats its name in the bubble only', () => {
      setup({ counts: { open: 3, resolved: 0, attention: 0 } })
      expect(listButton()).toHaveAttribute('data-tip', '3 comments')
      expect(listButton()).not.toHaveAttribute('aria-description')
    })

    it('a blocked count is described by why it cannot be read', () => {
      setup({ unavailable: 'encoding' })
      expect(listButton()).toHaveAccessibleDescription(unavailableTooltip('encoding'))
    })
  })
})
