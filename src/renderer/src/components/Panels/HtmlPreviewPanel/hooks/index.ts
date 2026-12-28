// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Component-scoped hooks for the HTML preview panel.
 *
 * @module HtmlPreviewPanel/hooks
 */

export { usePreviewBounds } from './usePreviewBounds'
export type { UsePreviewBoundsOptions, UsePreviewBoundsResult } from './usePreviewBounds'

export { usePreviewLifecycle } from './usePreviewLifecycle'
export type {
  UsePreviewLifecycleOptions,
  UsePreviewLifecycleResult
} from './usePreviewLifecycle'

export { usePreviewEvents } from './usePreviewEvents'
export { usePreviewFindShortcuts } from './usePreviewFindShortcuts'

export { usePreviewNavigation, failedBannerNavigation } from './usePreviewNavigation'
export type { PreviewNavigation, UsePreviewNavigationOptions } from './usePreviewNavigation'

export type { PreviewFrameScheduler } from './previewFrameScheduler'

export { usePreviewPageEntry } from './usePreviewPageEntry'
export { usePreviewOccluded } from './usePreviewOccluded'
export type { PreviewPageEntry, UsePreviewPageEntryOptions } from './usePreviewPageEntry'

export { usePreviewGroupKeys } from './usePreviewGroupKeys'
export type { PreviewKeyEventLike, UsePreviewGroupKeysOptions } from './usePreviewGroupKeys'

export { usePreviewCloseKey } from './usePreviewCloseKey'
export { usePreviewReloadKey } from './usePreviewReloadKey'
export { usePreviewReloadRequest } from './usePreviewReloadRequest'
export { useReportActivePreview } from './useReportActivePreview'

export { usePreviewPanelActions } from './usePreviewPanelActions'
export type {
  PreviewPanelActions,
  UsePreviewPanelActionsOptions
} from './usePreviewPanelActions'
