// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The HTML preview panel behind the **Run HTML files** switch (AC21).
 *
 * With the switch off, main destroys every live page. A preview tab that was
 * open kept its toolbar over an empty area, said nothing, and stayed empty
 * after the switch came on again. Here the switch decides what the tab holds:
 * the running preview, or a message with a way to the source. The panel is
 * mounted again when the switch comes on, and a mounted panel opens its page.
 *
 * @module HtmlPreviewPanel/SwitchableHtmlPreviewPanel
 */
import type { IDockviewPanelProps } from 'dockview'

import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import { openFileInPanel } from '../../../utils/openFileInPanel'
import { PreviewBanner } from './components'
import { HtmlPreviewPanel, type HtmlPreviewPanelParams } from './HtmlPreviewPanel'

/** User-facing copy (sentence case); the switch is named as Settings names it. */
const COPY = {
  off: '“Run HTML files” is off in settings.',
  openAsSource: 'Open as source'
} as const

/**
 * The running preview, or – with the switch off – the message in its place.
 *
 * @param props - The dockview panel props of {@link HtmlPreviewPanel}
 * @returns The panel body
 */
export function SwitchableHtmlPreviewPanel(props: IDockviewPanelProps<HtmlPreviewPanelParams>): JSX.Element {
  // Unknown (settings not loaded yet) counts as on, as in the settings section: main refuses the open if it is off.
  const enabled = useGlobalSettingsStore(state => state.settings?.htmlPreview?.enabled ?? true)
  if (enabled) return <HtmlPreviewPanel {...props} />
  return (
    <div className="html-preview-panel">
      <PreviewBanner
        message={COPY.off}
        actionLabel={COPY.openAsSource}
        onAction={() => openFileInPanel(props.containerApi, props.params.filePath, { kind: 'editor' })}
      />
    </div>
  )
}
