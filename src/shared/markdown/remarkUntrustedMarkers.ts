// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Keeps the marker lines of a capture file readable in the preview.
 *
 * A capture file fences page text with `<<<ERFANA-UNTRUSTED-…>>>` lines
 * (`shared/browser/captureFiles.ts`). Markdown reads the inner `<ERFANA-…>` as
 * an HTML tag, sanitize drops it, and only `<<>>` was left. This step turns
 * exactly that tag into plain text. It adds no markup: text is escaped when the
 * tree is drawn, and every other HTML node goes on to raw and sanitize as before.
 *
 * @module shared/markdown/remarkUntrustedMarkers
 */
import type { Nodes, Root } from 'mdast'

const MARKER_TAG = /^<(?:END-)?ERFANA-UNTRUSTED-[0-9a-f]{32}>$/

function markersToText(node: Nodes): void {
  if (!('children' in node)) return
  node.children.forEach((child, index) => {
    if (child.type === 'html' && MARKER_TAG.test(child.value)) {
      node.children[index] = { type: 'text', value: child.value, position: child.position }
    } else {
      markersToText(child)
    }
  })
}

/** The remark plugin; see the module header. */
export function remarkUntrustedMarkers(): (tree: Root) => void {
  return markersToText
}
