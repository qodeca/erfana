// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The surfaces `PageDeviceMode` (#499) is built with and read through: its
 * dependencies, the page features' side, the e2e fault names and the
 * snapshot the e2e hooks read. Kept apart so the owner stays one reviewable file.
 */
import type { Clock } from '../../../../shared/clock'
import type { DeviceProfileId } from '../../../../shared/browser/deviceProfiles'
import type { WidthPresetId } from '../../../../shared/browser/widthPresets'
import type { DeviceMechanism, FallbackReason } from './deviceModeState'
import type { FitContents } from './pageFitEmulation'
import type { PageMode, PlacementFit } from './widthPresetLayout'

/** What the leave-page prompt tells the preset reload (`dialogs/leavePage.ts`), and Leave's repeat. */
export interface PresetReloadOutcome {
  shown(): void
  stay(): void
  /** Leave repeated the reload. */
  repeated(): void
}

/** The page `webContents` surface device mode reads (the zoom) and the width-only fit drives. */
export type DeviceModeContents = FitContents & { getZoomFactor(): number }

export interface PageDeviceModeDeps {
  readonly contents: DeviceModeContents
  readonly frame: {
    setMode(mode: PageMode): void
    readonly currentFit: PlacementFit | null
    /** The device the view is placed at now; `null` while it is out or not in device mode (`TabViewFrame.placedDevice`). */
    readonly placedDevice: DeviceProfileId | null
  }
  readonly clock: Pick<Clock, 'now' | 'setTimeout' | 'clearTimeout'>
  /**
   * The Reload path with the cache bypassed (`BrowserTab.reloadForPreset`). Returns what abandons it when it
   * never starts (a POST result applied in place): its leave-page arm, pending address and local-load arm go.
   */
  readonly reloadForPreset: (outcome: PresetReloadOutcome) => () => void
  /** Whether a document committed (timeouts before one are expected, probe 1). */
  readonly hasDocument: () => boolean
  /** Whether the tab shows the empty tab or the certificate page. */
  readonly erfanaPage: () => boolean
  readonly stateChanged: () => void
  /**
   * The host platform (`process.platform` when omitted). On Linux the device-size screenshot is given up for
   * the tab after its first timeout (#499, owner decision 2026-12-13).
   */
  readonly platform?: NodeJS.Platform
  /**
   * `false`: no touch emulation at Phone and Tablet – the `<webview>` engine until Erfana's touch patch (fix 5)
   * is measured (engine plan A5, `03-app-migration.md` § P5). Omitted: touch as Chrome's device mode has it.
   */
  readonly touchEmulation?: boolean
}

/** The page features' side (`BrowserTabPage`): pick end, the site's zoom reset, and its load-error and crashed pages. */
export interface DevicePageLink {
  endPick(): void
  resetZoom(): void
  showsErrorPage(): boolean
}

/**
 * A fault the e2e hooks plant (`testHooks/browserDeviceHook.ts`): `timeout` – every later device send never
 * settles; `detach` – the debugger detaches; `screenshotTimeout` – only the device-size screenshot never
 * settles, so the capture's 3-s fallback runs (025-AC-034).
 */
export type DeviceModeFault = 'timeout' | 'detach' | 'screenshotTimeout'

/** The device mode as the e2e hooks read it. */
export interface DeviceModeSnapshot {
  readonly chosen: WidthPresetId
  readonly applied: WidthPresetId
  readonly pending: WidthPresetId | null
  readonly mechanism: DeviceMechanism
  readonly deviceNote: 'widthOnly' | null
  readonly fallbackReason: FallbackReason | null
  readonly detachedForLife: boolean
  readonly generation: number
  readonly scale: number
  /** The scale of the last metrics sent; `null` when none are in force. */
  readonly sentScale: number | null
  /** The scale of the last metrics the page answered; `null` when none are in force. */
  readonly answeredScale: number | null
  readonly devToolsOpen: boolean
  /** Touch is off while pick mode runs (#499 plan § 1.9). */
  readonly touchSuspended: boolean
  /** Whether the tab emulates touch at Phone and Tablet at all (`PageDeviceModeDeps.touchEmulation`). */
  readonly touchEmulation: boolean
  /** The last capture's facts did not show the profile; the preset is set again when the pick ends. */
  readonly captureMismatch: boolean
  /** How many metrics overrides were sent (`Emulation.setDeviceMetricsOverride`), for the e2e checks. */
  readonly metricsSent: number
  /** When DevTools last closed (the app clock, ms), or `null`. */
  readonly devToolsClosedAt: number | null
  /** When the re-assert after DevTools closed settled (the app clock, ms), or `null`: the e2e measures the re-apply in the app. */
  readonly reassertedAt: number | null
  /** How many rotations were sent in place (#499 addition); a reload apply, a re-assert or a scale change adds none. */
  readonly rotationsInPlace: number
  /** When the last rotation's sends went out (the app clock, ms), or `null`. */
  readonly lastRotateSentAt: number | null
  /** The last verify that answered, of any generation (the app clock, ms), or `null`: the e2e settle point. */
  readonly lastVerify: { readonly generation: number; readonly match: boolean; readonly at: number } | null
}
