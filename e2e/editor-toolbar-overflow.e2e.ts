// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * E2E: the Markdown and Mermaid toolbars keep every action reachable when
 * narrow (#461, after #451).
 *
 * Narrows the editor area with real splitter drags (the project tree and the
 * terminal widened as far as the dock allows, leaving the editor at its
 * minimum), then checks each action of the source code tab and of the preview:
 * either its button is whole inside the toolbar, or the toolbar's "More actions"
 * (…) menu lists it. Then narrows a Mermaid diagram to a narrow column and checks its direction and fullscreen actions the same way.
 *
 * The contract is the Toolbar overflow card
 * (docs/design-system/system/patterns/toolbar-overflow, decided 2026-11-03);
 * the design is docs/designs/editor-toolbar-overflow/.
 *
 * Waits are condition-based only (Playwright auto-waiting and `expect.poll`).
 */

import { test, expect } from './fixtures/index'
import { TEST_IDS } from './utils/helpers'
import { ProjectTreePage } from './pages/project-tree.page'
import { TabBarPage } from './pages/tab-bar.page'
import { EditorPanelPage } from './pages/editor-panel.page'
import { TerminalPage } from './pages/terminal.page'
import { ToolbarOverflowPage, type Reach } from './pages/toolbar-overflow.page'

/** Far enough to reach a dock limit from any start. */
const DRAG_FAR_PX = 1500

/** The dock keeps the editor at least 400 px wide (`MIN_SIZES.centerEditor`); allow the sashes. */
const EDITOR_NARROW_MAX_PX = 460

/** A diagram column narrower than any toolbar of five directions and fullscreen. */
const DIAGRAM_NARROW_PX = 120

const DOC = [
  '# Diagram',
  '',
  '```mermaid',
  'flowchart LR',
  '  A --> B',
  '```',
  ''
].join('\n')

/** Every action of the source code tab of a Markdown file, left to right. */
const SOURCE_ACTIONS = [
  TEST_IDS.TOOLBAR_BTN_BOLD,
  TEST_IDS.TOOLBAR_BTN_ITALIC,
  TEST_IDS.TOOLBAR_BTN_STRIKETHROUGH,
  TEST_IDS.TOOLBAR_BTN_CODE,
  TEST_IDS.TOOLBAR_BTN_LINK,
  TEST_IDS.TOOLBAR_BTN_IMAGE,
  TEST_IDS.TOOLBAR_BTN_HEADING,
  TEST_IDS.TOOLBAR_BTN_LIST,
  TEST_IDS.TOOLBAR_BTN_LIST_ORDERED,
  TEST_IDS.TOOLBAR_BTN_SEARCH,
  TEST_IDS.TOOLBAR_BTN_WRAP_LINES,
  TEST_IDS.TOOLBAR_BTN_OPEN_PREVIEW
]

/** Every action of the Markdown preview, left to right. */
const PREVIEW_ACTIONS = [
  TEST_IDS.TOOLBAR_BTN_SEARCH,
  TEST_IDS.TOOLBAR_BTN_FULL_WIDTH,
  TEST_IDS.TOOLBAR_BTN_EXPORT_PDF,
  TEST_IDS.TOOLBAR_BTN_EXPORT_DOCX,
  TEST_IDS.TOOLBAR_BTN_OPEN_AS_SOURCE
]

/** A flowchart's actions: five directions, then fullscreen. */
const MERMAID_ACTIONS = [
  ...['TB', 'TD', 'BT', 'LR', 'RL'].map((d) => `${TEST_IDS.MERMAID_DIRECTION_BTN}-${d}`),
  TEST_IDS.MERMAID_BTN_EXPAND
]

function unreachable(reach: Record<string, Reach>): string[] {
  return Object.entries(reach)
    .filter(([, how]) => how === 'unreachable')
    .map(([id]) => id)
}

test.describe('Editor toolbar overflow (#461)', () => {
  test.use({ testProjectFiles: { 'diagram.md': DOC } })

  test('every Markdown and Mermaid toolbar action stays reachable when narrow, by pointer and keyboard', async ({
    windowWithTestProject: page
  }) => {
    test.setTimeout(120_000)

    const tree = new ProjectTreePage(page)
    const tabs = new TabBarPage(page)
    const panel = new EditorPanelPage(page)
    const terminal = new TerminalPage(page)
    const bars = new ToolbarOverflowPage(page)

    await tree.fileRow('diagram.md').click()
    await tabs.waitForTab('diagram.md')
    await panel.waitForReady()
    await terminal.open()

    // At a width where nothing overflows; in a narrow row "…" takes the corner
    await test.step('Open as source and Open preview are in one corner', async () => {
      const left = async (id: string): Promise<number> => (await page.getByTestId(id).boundingBox())?.x ?? Number.NaN
      const toSource = await left(TEST_IDS.TOOLBAR_BTN_OPEN_AS_SOURCE)
      await panel.openAsSource()
      await expect(bars.moreButton(bars.sourceToolbar())).toHaveCount(0)
      expect(Math.abs((await left(TEST_IDS.TOOLBAR_BTN_OPEN_PREVIEW)) - toSource)).toBeLessThanOrEqual(1)
    })

    await test.step('narrow the editor to the dock minimum → every action of the source code tab reachable', async () => {
      const projectTree = page.locator(`[data-testid="${TEST_IDS.PROJECT_TREE}"]`)
      const terminalPanel = page.locator(`[data-testid="${TEST_IDS.TERMINAL_PANEL}"]`)
      await bars.dragPanelEdge(projectTree, 'right', DRAG_FAR_PX)
      await bars.dragPanelEdge(terminalPanel, 'left', -DRAG_FAR_PX)
      await expect
        .poll(async () => (await panel.content().boundingBox())?.width ?? Number.POSITIVE_INFINITY)
        .toBeLessThanOrEqual(EDITOR_NARROW_MAX_PX)

      // Twelve 32 px buttons with their separators do not fit in 400 px: some must have moved.
      await expect(bars.moreButton(bars.sourceToolbar())).toBeVisible()
      const reach = await bars.reachability(bars.sourceToolbar(), SOURCE_ACTIONS)
      expect(unreachable(reach), JSON.stringify(reach)).toEqual([])
      expect(Object.values(reach)).toContain('menu')
      // Rightmost first – but the way to the preview is raised, so it stays in its corner.
      expect(reach[TEST_IDS.TOOLBAR_BTN_WRAP_LINES]).toBe('menu')
      expect(reach[TEST_IDS.TOOLBAR_BTN_OPEN_PREVIEW]).toBe('row')
      expect(reach[TEST_IDS.TOOLBAR_BTN_BOLD]).toBe('row')
      // The live region never moves.
      await expect(bars.sourceToolbar().getByRole('status')).toHaveCount(1)
    })

    await test.step('keyboard: ↑ opens on the last item, Esc returns to …, a switch is a checked item', async () => {
      const more = bars.moreButton(bars.sourceToolbar())
      await more.focus()
      await page.keyboard.press('ArrowUp')
      await expect(bars.menu()).toBeVisible()
      await expect(more).toHaveAttribute('aria-expanded', 'true')
      await expect(bars.menuItem('Wrap lines')).toBeFocused()
      await expect(bars.menuItem('Wrap lines')).toHaveAttribute('aria-checked', 'false')
      await page.keyboard.press('Escape')
      await expect(bars.menu()).toHaveCount(0)
      await expect(more).toBeFocused()
    })

    await test.step('the preview, as narrow → every action reachable, Open as source still in the row', async () => {
      await panel.openPreview()
      const reach = await bars.reachability(bars.markdownToolbar(), PREVIEW_ACTIONS)
      expect(unreachable(reach), JSON.stringify(reach)).toEqual([])
      expect(reach[TEST_IDS.TOOLBAR_BTN_OPEN_AS_SOURCE]).toBe('row')
    })

    await test.step('the diagram in the preview → every Mermaid action reachable', async () => {
      const toolbar = bars.mermaidToolbar()
      await bars.mermaidGroup(toolbar).hover()
      await expect(toolbar).toBeVisible()
      const reach = await bars.reachability(toolbar, MERMAID_ACTIONS)
      expect(unreachable(reach), JSON.stringify(reach)).toEqual([])
    })

    await test.step('narrow the diagram to a thin column → its actions move into … and stay reachable', async () => {
      const toolbar = bars.mermaidToolbar()
      await toolbar.evaluate((row, width) => {
        const container = row.closest<HTMLElement>('.mermaid-container')
        if (!container) throw new Error('no .mermaid-container around the Mermaid toolbar')
        container.style.width = `${width}px`
      }, DIAGRAM_NARROW_PX)
      await bars.mermaidGroup(toolbar).hover()
      await expect(bars.moreButton(toolbar)).toBeVisible()
      const reach = await bars.reachability(toolbar, MERMAID_ACTIONS)
      expect(unreachable(reach), JSON.stringify(reach)).toEqual([])
      expect(Object.values(reach)).toContain('menu')

      // The current direction is the checked item; it is disabled, there is nothing to change to.
      await bars.moreButton(toolbar).click()
      await expect(bars.menuItem('Left to Right')).toHaveAttribute('aria-checked', 'true')
      await expect(bars.menuItem('Left to Right')).toHaveAttribute('aria-disabled', 'true')
      await page.keyboard.press('Escape')
      await expect(bars.menu()).toHaveCount(0)
      await expect(bars.moreButton(toolbar)).toBeFocused()
    })
  })
})
