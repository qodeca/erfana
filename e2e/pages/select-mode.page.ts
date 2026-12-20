// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode in all three tabs (#507, #508, #509; plan S9) – one driver over
 * the built-in browser, the Markdown Preview and the HTML Preview, so a spec
 * can say "turn Select mode on, open the menu, read what it says" once and
 * run it in each tab.
 *
 * Each tab keeps its own POM for the details (`PickFlow`,
 * `MarkdownCommentsPage`, `CommentChrome`); this module only names the parts
 * the three share – the toggle and the Select menu – plus the
 * banned-wording scan of #507 "Renaming" and the HTML Preview's outline
 * reader (its outline is drawn in a closed shadow root, so pixels are the only
 * outside view of it).
 *
 * ```ts
 * const tab = selectModeTab.markdown(md)
 * await tab.on()
 * await expect(tab.toggle()).toHaveAccessibleName('Select mode')
 * expect(await bannedPhrasesIn(window)).toEqual([])
 * ```
 *
 * Condition-based waits only.
 */
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import type { CommentChrome, ElementBox } from './html-preview.comments-ui'
import { SELECT_LINE_RGB } from './html-preview.comments-ui'
import type { PreviewTarget } from './html-preview.page'
import { PREVIEW_BUDGET_MS } from './html-preview.page'
import type { MarkdownCommentsPage } from './markdown-comments.page'
import { MD_COMMENT_BUDGET_MS } from './markdown-comments.page'
import type { PickFlow } from './browser-pick-flow.page'
import { PICK_WAIT_MS } from './browser-pick-flow.page'

/** The toggle's accessible name in every tab (`SELECT_MODE_NAME`). */
export const SELECT_MODE = 'Select mode'

/**
 * The words #507 retires (issue § Renaming): none may reach a screen or a
 * screen reader. The same list as `src/shared/selectMode/noPickWording.test.ts`.
 */
export const BANNED_PHRASES: readonly RegExp[] = [
  /\bpick element\b/i,
  /\bpick mode\b/i,
  /\bpicking –/i,
  /\bstop picking\b/i,
  /\bpick this element\b/i,
  /\bcomment mode\b/i,
  /\bpick again\b/i,
  /\bpick the element again\b/i
]

/** One tab's Select mode, seen the same way in all three. */
export interface SelectModeTab {
  /** Which tab this is, for failure messages. */
  readonly name: 'browser' | 'markdown' | 'html'
  /** The toolbar toggle. */
  toggle(): Locator
  /** The Select menu while it is open. */
  menu(): Locator
  /** Choose the open Select menu's item `name`, as a user clicks it – in the menu layer past its pointer guard (#530 D14). */
  choose(name: string): Promise<void>
  /** Turn Select mode on with the toggle and wait until the tab agrees. */
  on(): Promise<void>
}

/** The built-in browser's Select mode, which also has a polite region. */
export interface BrowserSelectModeTab extends SelectModeTab {
  /** The tab's polite region (what Select mode says). */
  announcer(): Locator
}

/** The built-in browser's Select mode. */
function browserTab(flow: PickFlow): BrowserSelectModeTab {
  return {
    name: 'browser',
    toggle: () => flow.pickButton,
    menu: () => flow.actions,
    choose: (name) => flow.ui.chooseAction(name),
    // The browser tab has no polite region any more: a send is proven in the terminal (`AgentTerminal.waitForSend`).
    announcer: () => {
      throw new Error('The browser tab has no polite region: read the violet label or the terminal instead')
    },
    async on() {
      if ((await flow.pickButton.getAttribute('aria-pressed')) !== 'true') await flow.pickButton.click()
      await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'true', { timeout: PICK_WAIT_MS })
      await flow.waitForActive(true)
    }
  }
}

/** The Markdown Preview's Select mode. */
function markdownTab(md: MarkdownCommentsPage): SelectModeTab {
  return {
    name: 'markdown',
    toggle: () => md.modeButton(),
    menu: () => md.selectMenu(),
    choose: (name) => md.selectMenu().getByRole('menuitem', { name, exact: true }).click(),
    async on() {
      await md.modeOn()
      await expect(md.modeButton()).toHaveAttribute('aria-pressed', 'true', { timeout: MD_COMMENT_BUDGET_MS })
    }
  }
}

/** The HTML Preview's Select mode; `panelId` and `target` name the page main must agree on. */
function htmlTab(chrome: CommentChrome, app: ElectronApplication, panelId: string, target: PreviewTarget): SelectModeTab {
  return {
    name: 'html',
    toggle: () => chrome.modeButton(),
    menu: () => chrome.menu(),
    choose: (name) => chrome.chooseMenuItem(chrome.menu().getByRole('menuitem', { name, exact: true })),
    async on() {
      await chrome.modeOn(app, panelId, target)
      await expect(chrome.modeButton()).toHaveAttribute('aria-pressed', 'true', { timeout: PREVIEW_BUDGET_MS })
    }
  }
}

/** Build a {@link SelectModeTab} for each kind of tab. */
export const selectModeTab = { browser: browserTab, markdown: markdownTab, html: htmlTab } as const

/**
 * Every banned phrase in the window's accessibility tree – names,
 * descriptions and text of everything a screen reader reaches, portals
 * (menus, dialogs) included – as `phrase: line`. Empty means #507's renaming
 * holds for what is on screen now.
 */
export async function bannedPhrasesIn(window: Page): Promise<string[]> {
  const tree = await window.locator('body').ariaSnapshot()
  return tree
    .split('\n')
    .flatMap((line) => BANNED_PHRASES.filter((re) => re.test(line)).map((re) => `${re.source}: ${line.trim()}`))
}

/** What {@link htmlOutline} reads at the element's left edge, in screen px. */
export interface OutlineRead {
  /** Width of the violet line just outside the element's left edge, in screen px (device px ÷ scale factor). */
  readonly lineScreenPx: number
  /** The page's zoom factor when read. */
  readonly zoomFactor: number
}

/**
 * Measure the HTML Preview's Select outline (#507 D2, D3; QG-4b M32): capture
 * the view, walk the row through the element's vertical centre outward from
 * its left edge, and count the run of `--color-brand-violet-active` pixels.
 * The count is in device pixels; it is divided by the display's scale factor,
 * so a correct line reads 2 at any page zoom. `null` while the view cannot be
 * captured – the caller polls.
 */
export async function htmlOutline(app: ElectronApplication, box: ElementBox, target: PreviewTarget = {}): Promise<OutlineRead | null> {
  return app.evaluate(async ({ webContents, screen, BrowserWindow }, { b, urlIncludes, rgb }) => {
    const wc = webContents.getAllWebContents().find((c) => {
      try {
        const url = c.getURL()
        return url.startsWith('erfana-preview://') && (urlIncludes === undefined || url.includes(urlIncludes))
      } catch {
        return false
      }
    })
    if (!wc) return null
    const image = await wc.capturePage().catch(() => null)
    if (image === null || image.isEmpty()) return null
    const window = BrowserWindow.getAllWindows()[0]
    const scale = window ? screen.getDisplayMatching(window.getBounds()).scaleFactor : 1
    const size = image.getSize()
    // CSS px → captured px: the page zoom times the scale factor (the capture holds the whole view).
    const perCss = b.viewportWidth > 0 ? size.width / b.viewportWidth : scale
    const bitmap = image.toBitmap()
    const y = Math.round((b.top + b.height / 2) * perCss)
    const edge = Math.round(b.left * perCss)
    const violet = (x: number): boolean => {
      if (x < 0 || x >= size.width || y < 0 || y >= size.height) return false
      const i = (y * size.width + x) * 4
      const near = (a: number, c: number): boolean => Math.abs(a - c) <= 24
      // toBitmap is BGRA on every platform Electron ships.
      return near(bitmap[i], rgb[2]) && near(bitmap[i + 1], rgb[1]) && near(bitmap[i + 2], rgb[0])
    }
    // The line sits just outside the border box: start one device px outside the edge, walk outward.
    let run = 0
    for (let x = edge - 1; violet(x); x -= 1) run += 1
    return { lineScreenPx: run / scale, zoomFactor: wc.getZoomFactor() }
  }, { b: box, urlIncludes: target.urlIncludes, rgb: [...SELECT_LINE_RGB] })
}
