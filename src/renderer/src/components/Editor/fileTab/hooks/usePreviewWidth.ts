// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { useCallback, useState } from 'react'
import { useGlobalSettingsStore } from '../../../../stores/useGlobalSettingsStore'
import { isMarkdownPreviewFullWidth } from '../../../../../../shared/ipc/global-settings-schema'

/**
 * Whether this tab's preview fills its pane. It follows the default in Settings
 * (`markdownPreview.fullWidth`) until the toolbar button sets the tab apart; a
 * tab switched back to the default follows it again. Never written to disk.
 */
export function usePreviewWidth(): { fullWidth: boolean; toggleFullWidth: () => void } {
  const byDefault = useGlobalSettingsStore((state) => isMarkdownPreviewFullWidth(state.settings))
  const [own, setOwn] = useState<boolean | null>(null)
  const fullWidth = own ?? byDefault
  const toggleFullWidth = useCallback(() => setOwn(!fullWidth === byDefault ? null : !fullWidth), [fullWidth, byDefault])
  return { fullWidth, toggleFullWidth }
}
