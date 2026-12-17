// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer's page (#530 plan slice 12 step 2, design D14): one of four
 * surfaces – `menu`, `toast`, `label` or `find` – named by `?surface=`, drawn from
 * main's data-only model over a live page. Its own entry, so a layer view
 * never evaluates the app's module graph or sees `window.api`; its only
 * bridge is `window.menuLayerApi` (`src/preload/menuLayer.ts`).
 */
import ReactDOM from 'react-dom/client'
import '../styles/fonts.css'
import '../styles/design-tokens.css'
import '../components/ContextMenu/ContextMenu.css'
import '../components/Toast/Toast.css'
import '../components/Panels/BrowserPanel/SelectLabelRow.css'
import '../components/Search/SearchBar.css'
import './menuLayer.css'
import { startLayer, surfaceOf } from './layerApi'
import { MenuSurface } from './MenuSurface'
import { ToastSurface } from './ToastSurface'
import { LabelSurface } from './LabelSurface'
import { FindSurface } from './FindSurface'

const SURFACES = { menu: MenuSurface, toast: ToastSurface, label: LabelSurface, find: FindSurface } as const

const surface = surfaceOf(window.location.search)
const container = document.getElementById('root')
if (surface !== null && container !== null) {
  const Surface = SURFACES[surface]
  document.body.dataset.surface = surface
  // Before the render: a model that arrives before the surface mounts is kept and replayed to it.
  startLayer(surface)
  ReactDOM.createRoot(container).render(<Surface />)
}
