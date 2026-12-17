// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where the preview's find bar is drawn (owner, 2026-12-16): it floats over
 * the live page, drawn by the window's find layer (`Search/useFindLayer.ts`),
 * and only where that layer cannot draw it (`band`: Windows, the layer off or
 * failed) is the native view inset from the top so the DOM bar is not
 * occluded by it (UX-002, `SEARCH_BAR_INSET_PX`).
 *
 * Until the bar has said where it is, the layer's status is the answer, so
 * the page does not jump down for a frame when find opens.
 */
import { useState } from 'react'
import type { FindPlace } from '../../../Search/useFindLayer'
import { useMenuLayerStatus } from '../../../../services/menuLayer/menuLayerStatus'

/** What the panel reads and hands to its search bar. */
export interface PreviewFindPlace {
  /** The bar needs a band above the page: the bounds hook insets the view while find is open. */
  readonly inBand: boolean
  /** The search bar reports where it is drawn (`SearchBar`'s `nativePage.onPlaceChange`). */
  readonly onPlaceChange: (place: FindPlace) => void
}

/**
 * Follow where the panel's find bar is drawn.
 *
 * @returns {@link PreviewFindPlace}
 */
export function usePreviewFindPlace(): PreviewFindPlace {
  const layerOn = useMenuLayerStatus((s) => s.menu)
  const [place, setPlace] = useState<FindPlace | null>(null)
  return { inBand: (place ?? (layerOn ? 'over' : 'band')) === 'band', onPlaceChange: setPlace }
}
