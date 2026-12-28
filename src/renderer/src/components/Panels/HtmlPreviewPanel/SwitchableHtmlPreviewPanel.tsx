// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The HTML preview panel behind the **Run HTML files** switch (AC21).
 *
 * With the switch off, main destroys every live page. A preview tab that was
 * open kept its toolbar over an empty area, said nothing, and stayed empty
 * after the switch came on again. Here the switch decides what the tab holds:
 * the running preview, or a message with a way to the source and to Settings. The panel is
 * mounted again when the switch comes on, and a mounted panel opens its page.
 *
 * Main learns here that this tab is the active one, whatever it holds, so View
 * > Reload never reloads Erfana's window over a preview tab.
 *
 * @module HtmlPreviewPanel/SwitchableHtmlPreviewPanel
 */
import type { IDockviewPanelProps } from 'dockview'

import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import { useSettingsStore } from '../../../stores/useSettingsStore'
import { openAsSource } from '../../../utils/openFileInPanel'
import { PreviewBanner } from './components'
import { usePreviewCloseKey, usePreviewReloadKey, useReportActivePreview } from './hooks'
import { HtmlPreviewPanel, type HtmlPreviewPanelParams } from './HtmlPreviewPanel'

/** User-facing copy (sentence case); the switch is named as Settings names it. */
const COPY = {
  off: 'This page is not running because “Run HTML files” is off. Turn it on in Settings to see the page.',
  openAsSource: 'Open as source',
  openSettings: 'Open settings'
} as const

/** Cmd/Ctrl+R with no page. */
const keepTheKey = (): void => {}

/**
 * The message in the page's place while the switch is off.
 *
 * @param props - The dockview panel props of {@link HtmlPreviewPanel}
 * @returns The panel body
 */
function PreviewOff({ api, containerApi, params }: IDockviewPanelProps<HtmlPreviewPanelParams>): JSX.Element {
  // No page to reload: the key is only kept from the View menu, which has nothing to reload here either.
  usePreviewReloadKey(api, keepTheKey)
  return (
    <div className="html-preview-panel">
      <PreviewBanner
        message={COPY.off}
        actionLabel={COPY.openAsSource}
        onAction={() => openAsSource(containerApi, params.filePath)}
        secondaryAction={{ label: COPY.openSettings, onAction: () => useSettingsStore.getState().openSettings({ section: 'html-preview' }) }}
      />
    </div>
  )
}

/**
 * The running preview, or – with the switch off – the message in its place.
 *
 * @param props - The dockview panel props of {@link HtmlPreviewPanel}
 * @returns The panel body
 */
export function SwitchableHtmlPreviewPanel(props: IDockviewPanelProps<HtmlPreviewPanelParams>): JSX.Element {
  // Unknown (settings not loaded yet) counts as on, as in the settings section: main refuses the open if it is off.
  const enabled = useGlobalSettingsStore(state => state.settings?.htmlPreview?.enabled ?? true)
  useReportActivePreview(props.api, props.params?.panelId || props.api?.id)
  usePreviewCloseKey(props.api)
  return enabled ? <HtmlPreviewPanel {...props} /> : <PreviewOff {...props} />
}
