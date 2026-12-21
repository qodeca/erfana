// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Select outline in all three tabs (#507 "Outline"; plan D1–D3, S5; QG-4b
 * M32; ac-map 507-5a): a 2 screen-px `--color-brand-violet-active` line just
 * outside the element's border box, with the `--color-brand-violet-muted`
 * fill over it, at 100 % and at the nearest real zoom step.
 *
 * - **Browser**: Erfana's band (a click-through child window of plain views)
 *   read natively at zoom 100 %, 150 % and at Phone – four 2 DIP line strips
 *   and one fill view, in the token colours. The band is in DIP, so page zoom
 *   and the Phone fit scale never change the line.
 * - **HTML Preview**: the outline is drawn by the preload in a closed shadow
 *   root, so it is measured in the view's pixels – 2 screen px at 100 % and at
 *   144 % (zoom level 2, the preview's step nearest 150 %: its steps are
 *   Electron levels, 1.2ⁿ). The line width is `2px / zoom` in CSS (D3).
 * - **Markdown Preview**: 100 % only – it has no page zoom (the app's UI zoom
 *   is out of the measurement). Read from the outline box's computed style.
 *
 * This is the partial proof the ac-map records for "page zoom 150 %" (M32).
 * Condition-based waits only.
 */
import * as fs from 'fs'
import * as path from 'path'
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { TEST_IDS } from '../src/renderer/src/constants/testids'
import { BrowserTabPage } from './pages/browser-tab.page'
import { applyPreset } from './pages/browser-device.page'
import { cssToDip } from './pages/browser-device-input.page'
import { MOD, PickFlow, PICK_WAIT_MS, type OutlineBandRead } from './pages/browser-pick-flow.page'
import { CommentChrome, centreOf, elementBox, mouseAt, openCommentPage } from './pages/html-preview.comments-ui'
import { HtmlPreviewPage, PREVIEW_BUDGET_MS } from './pages/html-preview.page'
import { previewZoomLevel, zoomInPreview } from './pages/html-preview.navigation'
import { MarkdownCommentsPage, MD_COMMENT_BUDGET_MS } from './pages/markdown-comments.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { htmlOutline, selectModeTab } from './pages/select-mode.page'
import { mainHook } from './pages/browser-pick.page'

const LINE = '#7680ff'
/** `--color-brand-violet-muted` as the band's `#AARRGGBB`. */
const FILL_ARGB = '#33a0a8ff'

const STATIC = 'comments/static-design/index.html'
const STATIC_TITLE = '-HPC-STATIC-'
const STATIC_TARGET = HtmlPreviewPage.target(STATIC)
const MD_FILE = 'outline.md'

test.use({
  needsOsFocus: true,
  testProjectFiles: {
    [STATIC]: fs.readFileSync(path.join(__dirname, 'fixtures', 'html-preview-corpus', 'comments', 'static-design', 'index.html'), 'utf-8'),
    [MD_FILE]: '# Outline\n\nA paragraph to outline.\n'
  }
})

/** The shown band's strips by tone: how many, and each strip's thickness. */
function bandShape(band: OutlineBandRead): { shown: number; colours: { line: string; fill: string | null } | null; lines: number; lineWidths: number[]; fills: number } {
  const strips = band.hook?.strips ?? []
  const lines = strips.filter((s) => s.tone === 'line')
  return {
    shown: band.windows.filter((w) => w.visible).length,
    colours: band.hook?.colours ?? null,
    lines: lines.length,
    lineWidths: [...new Set(lines.map((s) => Math.min(s.rect.width, s.rect.height)))],
    fills: strips.filter((s) => s.tone === 'fill').length
  }
}

const BAND = { shown: 1, colours: { line: LINE, fill: FILL_ARGB }, lines: 4, lineWidths: [2], fills: 1 }

/**
 * The browser's hover outline as drawn on this engine: Erfana's band on stock Electron; on the own engine with the
 * outline patch (engine plan A6) the engine's `hover` outline in the line token, with no band shown. The engine's
 * line is 2 DIP by its pinned width at every zoom and fit, so only its colour is read here
 * (`browser-select-outline-engine.e2e.ts` reads its paint).
 */
async function expectHoverOutline(app: ElectronApplication, flow: PickFlow, message: string): Promise<void> {
  if (process.env.ERFANA_ENGINE !== 'own') {
    await expect.poll(async () => bandShape(await flow.outlineBand()), { timeout: PICK_WAIT_MS, message }).toEqual(BAND)
    return
  }
  const tabId = await flow.tabId()
  await expect
    .poll(
      async () => {
        const engine = await mainHook<{ support: string | null; hover: { line: string } | null } | null>(app, 'pick', 'engineOutline', tabId)
        return { support: engine?.support ?? null, line: engine?.hover?.line ?? null, bandShown: bandShape(await flow.outlineBand()).shown }
      },
      { timeout: PICK_WAIT_MS, message }
    )
    .toEqual({ support: 'present', line: LINE, bandShown: 0 })
}

/**
 * Hover `div#outer` itself: its centre is its button's label (the deepest element there), so the pointer goes to its
 * 12 px padding, left of the button, and waits for the outline to name it.
 */
async function hoverOuter(app: ElectronApplication, flow: PickFlow): Promise<void> {
  const outer = await flow.rect('#outer')
  const button = await flow.rect('#save-button')
  // Page input is in view DIP: the CSS point times the zoom and the Phone fit scale.
  const point = await cssToDip(app, await flow.panel.page(), { x: (outer.x + button.x) / 2, y: button.y + button.height / 2 })
  let step = 0
  await expect
    .poll(
      async () => {
        await flow.move(point.x, point.y + (step++ % 2))
        return (await flow.highlightLabel()) ?? ''
      },
      { timeout: PICK_WAIT_MS, message: 'highlight div#outer' }
    )
    .toMatch(/^div#outer /)
}

test.describe('#507 the Select outline in three tabs', () => {
  test('browser: four 2 DIP violet line strips and one fill view at 100 %, at 150 % and at Phone (own engine: the engine’s violet outline, no band)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await selectModeTab.browser(flow).on()
    await hoverOuter(appWithTestProject, flow)
    await expectHoverOutline(appWithTestProject, flow, 'at 100 %')

    // Chrome's zoom steps: 110, 125, 150.
    const page = await flow.panel.page()
    for (const step of [110, 125, 150]) {
      await page.key('=', [MOD])
      await flow.panel.waitForState({ zoomPercent: step })
    }
    await hoverOuter(appWithTestProject, flow)
    await expectHoverOutline(appWithTestProject, flow, 'at 150 %')
    await page.key('0', [MOD])
    await flow.panel.waitForState({ zoomPercent: 100 })

    const tabs = new BrowserTabPage(appWithTestProject, windowWithTestProject)
    await tabs.installRecorder()
    await applyPreset(tabs, page, 'phone')
    await selectModeTab.browser(flow).on()
    await hoverOuter(appWithTestProject, flow)
    await expectHoverOutline(appWithTestProject, flow, 'at Phone')
  })

  test('HTML Preview: the line is 2 screen px at 100 % and at 144 % (zoom level 2)', async ({ appWithTestProject, windowWithTestProject }) => {
    const app = appWithTestProject
    const preview = new HtmlPreviewPage(windowWithTestProject, app)
    const chrome = new CommentChrome(windowWithTestProject, preview, 'index.html')
    const panelId = await openCommentPage(preview, app, STATIC, STATIC_TITLE)
    await selectModeTab.html(chrome, app, panelId, STATIC_TARGET).on()

    const lineAtCurrentZoom = async (label: string): Promise<void> => {
      await expect
        .poll(
          async () => {
            const box = await elementBox(app, 'team-copy', STATIC_TARGET)
            if (box === null) return null
            await mouseAt(app, centreOf(box), 'none', STATIC_TARGET)
            const read = await htmlOutline(app, box, STATIC_TARGET)
            return read === null ? null : Math.round(read.lineScreenPx)
          },
          { timeout: PREVIEW_BUDGET_MS, message: `the outline line at ${label}` }
        )
        .toBe(2)
    }
    await lineAtCurrentZoom('100 %')

    for (let tries = 0; tries < 4 && ((await previewZoomLevel(app, STATIC_TARGET)) ?? 0) < 2; tries++) {
      const before = (await previewZoomLevel(app, STATIC_TARGET)) ?? 0
      await zoomInPreview(app, STATIC_TARGET)
      await expect.poll(async () => (await previewZoomLevel(app, STATIC_TARGET)) ?? 0, { timeout: PREVIEW_BUDGET_MS }).toBeGreaterThan(before)
    }
    expect(await previewZoomLevel(app, STATIC_TARGET), 'zoom level 2 is 144 %').toBe(2)
    await lineAtCurrentZoom('144 %')
  })

  test('Markdown Preview: a 2 px violet-active outline with no offset and the muted fill, at 100 %', async ({ windowWithTestProject }) => {
    const page = windowWithTestProject
    const md = new MarkdownCommentsPage(page)
    await new ProjectTreePage(page).fileRow(MD_FILE).click()
    await md.editor.waitForReady()
    await md.waitForComments()
    await selectModeTab.markdown(md).on()
    await md.target('p', 3).hover()
    const outline = md.overlay().getByTestId(TEST_IDS.COMMENT_HOST_OUTLINE)
    await expect(outline).toBeVisible({ timeout: MD_COMMENT_BUDGET_MS })
    const style = await outline.evaluate((el) => {
      const css = getComputedStyle(el)
      return { width: css.outlineWidth, style: css.outlineStyle, colour: css.outlineColor, offset: css.outlineOffset, fill: css.backgroundColor }
    })
    expect(style).toEqual({ width: '2px', style: 'solid', colour: 'rgb(118, 128, 255)', offset: '0px', fill: 'rgba(160, 168, 255, 0.2)' })
  })
})
