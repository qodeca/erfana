// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Markdown Preview comments Page Object Model (spec 024 commit 13).
 *
 * Unlike the HTML Preview, the Markdown Preview is drawn in the renderer's
 * own DOM: targets are real `[data-line-start]` elements in
 * `.markdown-preview-content`, and the outline, the icons and the mode tab sit
 * in the overlay layer beside the preview, never inside it (024-FR-024). So
 * every step here is a plain Playwright action on the window – no frame
 * evaluation, no main-side panel state.
 *
 * The drawer, the menu and the comment window are the shared components the
 * HTML Preview uses; the window and the menu are portals, one at a time.
 *
 * @see src/renderer/src/components/Editor/markdownComments/useMarkdownComments.tsx
 * @see src/renderer/src/components/Comments/overlay/useCommentOverlayHost.ts
 */

import { expect, type Locator, type Page } from '@playwright/test'
import { TEST_IDS } from '../../src/renderer/src/constants/testids'
import { EditorPanelPage } from './editor-panel.page'

/** How long a list, a write or a re-render may take on a cold Windows runner. */
export const MD_COMMENT_BUDGET_MS = 15_000

/** How far the selected outline's edges may sit from its block's: it is drawn just outside the block. */
const SELECTED_SLACK_PX = 8

export class MarkdownCommentsPage {
  readonly editor: EditorPanelPage

  constructor(private readonly page: Page) {
    this.editor = new EditorPanelPage(page)
  }

  // ---------------------------------------------------------------------------
  // Structure
  // ---------------------------------------------------------------------------

  /** The rendered Markdown (the scroller, a tab stop while comments are live). */
  preview(): Locator {
    return this.editor.previewPane()
  }

  /** The rendered content: what export, copy and Find read. */
  content(): Locator {
    return this.preview().locator('.markdown-preview-content')
  }

  /** A target by its tag and the file line it starts on. */
  target(tag: string, line: number): Locator {
    return this.content().locator(`${tag}[data-line-start="${line}"]`)
  }

  modeButton(): Locator {
    return this.editor.toolbar().getByTestId(TEST_IDS.COMMENT_TOOL_MODE)
  }

  listButton(): Locator {
    return this.editor.toolbar().getByTestId(TEST_IDS.COMMENT_TOOL_LIST)
  }

  overlay(): Locator {
    return this.page.getByTestId(TEST_IDS.COMMENT_HOST_OVERLAY)
  }

  icons(): Locator {
    return this.overlay().getByTestId(TEST_IDS.COMMENT_HOST_ICON)
  }

  modeTab(): Locator {
    return this.overlay().getByTestId(TEST_IDS.COMMENT_HOST_MODE_TAB)
  }

  /**
   * The tab's one polite region (#530 "Announcements"): beside the overlay in the preview pane, mounted whether or
   * not the overlay is, so a sentence said as the preview shows is heard.
   */
  announce(): Locator {
    return this.page.getByTestId(TEST_IDS.PREVIEW_PANE).getByTestId(TEST_IDS.COMMENT_ANNOUNCE)
  }

  pausedBand(): Locator {
    return this.page.getByTestId(TEST_IDS.COMMENT_HOST_PAUSED)
  }

  drawer(): Locator {
    return this.page.getByTestId(TEST_IDS.COMMENT_DRAWER)
  }

  /** The comment window (a portal). */
  window(): Locator {
    return this.page.getByTestId(TEST_IDS.COMMENT_WINDOW)
  }

  /** The comment menu on no target (a portal). */
  menu(): Locator {
    return this.page.getByTestId(TEST_IDS.COMMENT_CONTEXT_MENU)
  }

  /**
   * The Select menu (#509 D17, a portal): what the "…" bubble, Enter on the
   * selected target, Shift+F10 or a second Cmd/Ctrl+E opens in Select mode – the
   * comment items, a separator, then the prompts; its header names the target.
   */
  selectMenu(): Locator {
    return this.page.getByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
  }

  /**
   * Select mode's "…" actions bubble (owner decisions 2026-12-16): outside a corner of the selected target, or just
   * after selected words; its click opens the Select menu.
   */
  actionsBubble(): Locator {
    return this.overlay().getByTestId(TEST_IDS.COMMENT_HOST_ACTIONS_BUBBLE)
  }

  /**
   * The outline Select mode keeps on the selected target. It is drawn only while the target is not also the outlined
   * one (the pointer's or the focus's); on that one the outline itself marks it – see {@link selectionOutline}.
   */
  selectedOutline(): Locator {
    return this.overlay().getByTestId(TEST_IDS.COMMENT_HOST_SELECTED_OUTLINE)
  }

  /** The outline that shows the selection now: the kept one, or the live outline when the selected target is under it. */
  async selectionOutline(): Promise<Locator> {
    return (await this.selectedOutline().count()) > 0 ? this.selectedOutline() : this.overlay().getByTestId(TEST_IDS.COMMENT_HOST_OUTLINE)
  }

  /** A drawer filter cell (C-15, OD-04). */
  filter(which: 'open' | 'resolved' | 'cantEdit'): Locator {
    const ids = {
      open: TEST_IDS.COMMENT_FILTER_OPEN,
      resolved: TEST_IDS.COMMENT_FILTER_RESOLVED,
      cantEdit: TEST_IDS.COMMENT_FILTER_CANT_EDIT
    }
    return this.drawer().getByTestId(ids[which])
  }

  /** The drawer's sort menu button (C-15). */
  sortButton(): Locator {
    return this.drawer().getByTestId(TEST_IDS.COMMENT_DRAWER_SORT)
  }

  /** The drawer's "Show comment icons and underlines" checkbox (C-20). */
  iconsCheckbox(): Locator {
    return this.drawer().getByTestId(TEST_IDS.COMMENT_DRAWER_SHOW_ICONS)
  }

  /** The texts of the ranges the comment mark paints now (CSS Custom Highlight API). */
  async markedWords(): Promise<string[]> {
    return this.page.evaluate(() => {
      const highlight = CSS.highlights.get('erf-comment')
      return highlight === undefined ? [] : [...highlight].map(range => (range as Range).toString())
    })
  }

  // ---------------------------------------------------------------------------
  // Steps
  // ---------------------------------------------------------------------------

  /** The tools are up and the first list has been read (the toggle is no longer waiting). */
  async waitForComments(): Promise<void> {
    await expect(this.modeButton()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(this.overlay()).toBeAttached({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(this.preview()).toHaveAttribute('tabindex', '0', { timeout: MD_COMMENT_BUDGET_MS })
  }

  /**
   * Select the first occurrence of `words` inside the target, as a drag
   * would leave it, and return the selection's last line box in page pixels.
   */
  async selectWords(tag: string, line: number, words: string): Promise<{ x: number; y: number; right: number; left: number; top: number }> {
    return this.selectWordsIn(this.target(tag, line), words)
  }

  /**
   * {@link selectWords} on any block, for one the tag and line do not name alone (two cells on a line). Also gives the
   * first line's left edge and centre (`left`, `top`), where a drag over the words starts.
   */
  async selectWordsIn(block: Locator, words: string): Promise<{ x: number; y: number; right: number; left: number; top: number }> {
    const box = await block.evaluate((el, wanted) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const at = (node as Text).data.indexOf(wanted)
        if (at === -1) continue
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + wanted.length)
        const selection = window.getSelection()!
        selection.removeAllRanges()
        selection.addRange(range)
        const rects = range.getClientRects()
        const first = rects[0]
        const last = rects[rects.length - 1]
        return { x: last.left + last.width / 2, y: last.top + last.height / 2, right: last.right, left: first.left, top: first.top + first.height / 2 }
      }
      throw new Error(`"${wanted}" is not in the target`)
    }, words)
    return box
  }

  /**
   * Comment on `words` in the block `tag` on `line`: Select mode on (outside it the menus have no comment item –
   * #530 A6), drag across the words – a drag selects them and their "…" bubble shows at their end (owner decisions
   * 2026-12-16) – then the bubble's Selection menu and its one Add comment, which takes the words (#530 T14). The
   * selection is set to exactly `words` after the drag (a drag ends on the nearest character boundary), before the
   * bubble is clicked. The new-comment window opens.
   */
  async addCommentOnWords(tag: string, line: number, words: string): Promise<void> {
    await this.modeOn()
    await this.dragSelect(this.target(tag, line), words)
    await this.addCommentOnSelection()
  }

  /**
   * In Select mode, select `words` in `block` – or all of its text with `null` – as a user does: a drag across them
   * (a drag selects words, and their "…" bubble shows at their end – owner decisions 2026-12-16). The drag ends on the
   * nearest character boundary, so the selection is then set to exactly those words.
   */
  async dragSelect(block: Locator, words: string | null): Promise<void> {
    const exact = async (): Promise<{ x: number; y: number; right: number; left: number; top: number }> =>
      words !== null
        ? this.selectWordsIn(block, words)
        : block.evaluate(el => {
            const range = document.createRange()
            range.selectNodeContents(el)
            const selection = window.getSelection()!
            selection.removeAllRanges()
            selection.addRange(range)
            const rects = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0)
            const first = rects[0]
            const last = rects[rects.length - 1]
            return { x: last.left + last.width / 2, y: last.top + last.height / 2, right: last.right, left: first.left, top: first.top + first.height / 2 }
          })
    const at = await exact()
    await this.page.evaluate(() => window.getSelection()?.removeAllRanges())
    await this.page.mouse.move(at.left + 1, at.top)
    await this.page.mouse.down()
    await this.page.mouse.move(at.right - 1, at.y, { steps: 5 })
    await this.page.mouse.up()
    await expect(this.actionsBubble()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await exact()
  }

  /** In Select mode, with words selected by a drag: click their "…" bubble and wait for the Select menu it opens. */
  async openWordsMenu(): Promise<void> {
    await this.actionsBubble().click()
    await expect(this.selectMenu()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
  }

  /**
   * In Select mode, with words selected by a drag: click their "…" bubble and choose the Selection menu's Add comment
   * (#530 UAT 8, 10 – no Comment chip; owner decisions 2026-12-16 – a click on the words changes nothing, the bubble
   * opens the menu). The new-comment window opens.
   */
  async addCommentOnSelection(): Promise<void> {
    await this.actionsBubble().click()
    const menu = this.page.getByRole('menu', { name: 'Selection' })
    await expect(menu).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    await menu.getByTestId(TEST_IDS.COMMENT_MENU_ADD).click()
    await expect(this.window()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
  }

  /**
   * In Select mode, select `block` with a click – its outline stays and the "…" bubble shows, no menu opens (owner
   * decisions 2026-12-16) – then click the bubble and wait for the Select menu.
   */
  async openSelectMenuOn(block: Locator): Promise<void> {
    await block.click()
    await this.waitForSelected(block)
    await expect(this.selectMenu()).toHaveCount(0)
    await this.actionsBubble().click()
    await expect(this.selectMenu()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
  }

  /**
   * Wait until Select mode's selected outline is on `block` (its box within a few px of the block's: the outline is
   * drawn just outside it) and the "…" bubble shows – the bubble of what was selected before moves with it.
   */
  async waitForSelected(block: Locator): Promise<void> {
    await expect(async () => {
      const outline = await (await this.selectionOutline()).boundingBox()
      const wanted = await block.boundingBox()
      expect(outline, 'the selected outline is drawn').not.toBeNull()
      expect(wanted, 'the block is drawn').not.toBeNull()
      // Each edge within a few px: the outline is drawn just outside the block. The edges are named so a miss says
      // which one and by how much.
      expect({
        left: Math.abs(outline!.x - wanted!.x) <= SELECTED_SLACK_PX ? 'on' : outline!.x - wanted!.x,
        top: Math.abs(outline!.y - wanted!.y) <= SELECTED_SLACK_PX ? 'on' : outline!.y - wanted!.y,
        right: Math.abs(outline!.x + outline!.width - (wanted!.x + wanted!.width)) <= SELECTED_SLACK_PX ? 'on' : outline!.x + outline!.width - (wanted!.x + wanted!.width),
        bottom: Math.abs(outline!.y + outline!.height - (wanted!.y + wanted!.height)) <= SELECTED_SLACK_PX ? 'on' : outline!.y + outline!.height - (wanted!.y + wanted!.height)
      }, 'the selected outline is on the block').toEqual({ left: 'on', top: 'on', right: 'on', bottom: 'on' })
    }).toPass({ timeout: MD_COMMENT_BUDGET_MS })
    await expect(this.actionsBubble()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
  }

  /**
   * In Select mode, select `block`, open the Select menu from its "…" bubble and choose Add comment (#509 D17): the
   * new-comment window opens.
   */
  async addCommentOn(block: Locator): Promise<void> {
    await this.openSelectMenuOn(block)
    await this.selectMenu().getByTestId(TEST_IDS.COMMENT_MENU_ADD).click()
    await expect(this.window()).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
  }

  /** Select mode on with the toolbar toggle. */
  async modeOn(): Promise<void> {
    await expect(this.modeButton()).not.toHaveAttribute('aria-disabled', 'true', { timeout: MD_COMMENT_BUDGET_MS })
    if ((await this.modeButton().getAttribute('aria-pressed')) !== 'true') await this.modeButton().click()
    await expect(this.modeButton()).toHaveAttribute('aria-pressed', 'true')
    await expect(this.modeTab()).toBeVisible()
  }

  /**
   * In an open new-comment window: answer the identity step when it shows,
   * type `text` and Save; wait until the window has closed and the polite
   * region says where the comment went.
   */
  /** Take the one-time identity step if the window shows it, and wait for the new-comment view. */
  async passIdentity(name: string): Promise<void> {
    const win = this.window()
    await expect(win).toHaveAttribute('data-view', /^(identity|new)$/, { timeout: MD_COMMENT_BUDGET_MS })
    if ((await win.getAttribute('data-view')) === 'identity') {
      await this.page.getByTestId('comment-identity-name').fill(name)
      await this.page.getByTestId('comment-identity-continue').click()
    }
    await expect(win).toHaveAttribute('data-view', 'new', { timeout: MD_COMMENT_BUDGET_MS })
  }

  async saveNewComment(text: string, file: string, name: string): Promise<void> {
    const win = this.window()
    await this.passIdentity(name)
    await this.page.getByTestId('comment-new-field').fill(text)
    await this.page.getByTestId('comment-save').click()
    await expect(win).toHaveCount(0, { timeout: MD_COMMENT_BUDGET_MS })
    await expect(this.announce()).toHaveText(`Comment saved to ${file}.`, { timeout: MD_COMMENT_BUDGET_MS })
  }

  /** Open a message's `…` menu in the window and choose `item`. */
  async messageAction(index: number, item: 'Edit' | 'Delete'): Promise<void> {
    await this.window().getByTestId('comment-message-actions').nth(index).click()
    await this.page.getByRole('menuitem', { name: item }).click()
  }
}
