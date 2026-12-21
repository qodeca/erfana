// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Native-view geometry with DOM browser pages (engine plan A7): a `<webview>` page is not a native view,
 * so menus, toasts and tooltips stop steering around it; HTML previews still count.
 */
import { describe, expect, it } from 'vitest'
import type { PreviewRect } from '../../stores/usePreviewViewportStore'
import { createNativeViewGeometry } from './nativeViewGeometry'

const PAGE: PreviewRect = { left: 400, top: 80, width: 500, height: 600 }
const PREVIEW: PreviewRect = { left: 0, top: 40, width: 400, height: 300 }

function geometry(browserPagesInDom: boolean | undefined) {
  const rects = new Map<string, PreviewRect>([
    ['preview-a', PREVIEW],
    ['browser-panel-1', PAGE]
  ])
  return createNativeViewGeometry({
    rects: () => rects,
    browserTabOf: (panelId) => (panelId === 'browser-panel-1' ? 'tab-1' : null),
    subscribe: () => () => undefined,
    ...(browserPagesInDom === undefined ? {} : { browserPagesInDom: () => browserPagesInDom })
  })
}

describe('nativeViewGeometry with DOM browser pages (engine plan A7)', () => {
  it('leaves a DOM browser page out and keeps the preview', () => {
    const found = geometry(true)
    expect(found.visibleNativeRects().map((view) => view.id)).toEqual(['preview-a'])
    expect(found.intersectsNativeView({ left: 500, top: 100, width: 50, height: 50 })).toBe(false)
  })

  it.each([false, undefined])('keeps a native browser page (browserPagesInDom: %s)', (inDom) => {
    const found = geometry(inDom)
    expect(found.visibleNativeRects().map((view) => view.kind)).toEqual(['preview', 'browser'])
    expect(found.intersectsNativeView({ left: 500, top: 100, width: 50, height: 50 })).toBe(true)
  })
})
