// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What `ContextMenu` asks before it chooses a host (#530 plan slice 12 step
 * 7, QG A3): is the menu layer ready, is any native view on screen, does a
 * rect cross one – and the gateway a layer-drawn menu talks to. Production
 * reads the live sources; a test passes its own through
 * {@link MenuHostProvider}.
 */
import { createContext, useContext, type ReactNode } from 'react'
import type { MenuLayerBridge } from '../../../../shared/ipc/menu-layer-schema'
import { menuLayerGateway } from '../../services/menuLayer/menuLayerGateway'
import { menuLayerReady } from '../../services/menuLayer/menuLayerStatus'
import { intersectsNativeView, visibleNativeRects, type DOMRectLike } from '../../services/nativeViews/nativeViewGeometry'

/** The host-choice sources. */
export interface MenuHostSources {
  /** The menu layer can draw now. */
  readonly layerReady: () => boolean
  /** Any native view (browser page, HTML preview) is on screen now. */
  readonly nativeViewsShown: () => boolean
  /** Whether `rect` crosses a native view on screen. */
  readonly crossesNativeView: (rect: DOMRectLike) => boolean
  /** The layer's channels. */
  readonly gateway: Pick<MenuLayerBridge, 'open' | 'update' | 'close' | 'onEvent'>
}

const PRODUCTION: MenuHostSources = {
  layerReady: menuLayerReady,
  nativeViewsShown: () => visibleNativeRects().length > 0,
  crossesNativeView: intersectsNativeView,
  gateway: menuLayerGateway
}

const MenuHostContext = createContext<MenuHostSources>(PRODUCTION)

/** Use other sources below (tests). */
export function MenuHostProvider({ sources, children }: { sources: MenuHostSources; children: ReactNode }): JSX.Element {
  return <MenuHostContext.Provider value={sources}>{children}</MenuHostContext.Provider>
}

/** The sources in force. */
export function useMenuHostSources(): MenuHostSources {
  return useContext(MenuHostContext)
}
