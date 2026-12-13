// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The engine side of turning pick mode on and off for one tab (spec 025,
 * 025-FR-025; ADR 0007 decisions 3 and 4; spec change S-11). Kept out of
 * `BrowserTabPick.ts`, which decides when.
 *
 * - **On**: touch suspended first, so the first hover reaches the page as a
 *   mouse move, not a touch; then `DOM`, `CSS` and `Overlay` enabled (a
 *   failure is logged; hover then finds nothing), focus emulation on every frame target so hover-only
 *   content stays open while focus is elsewhere, and the default arrow cursor
 *   forced over the top document, links included (`insertCSS`, user origin
 *   – it does not reach frames, commit-8 probe; issue #507).
 * - **Off**: the cursor rule removed, focus emulation off, every pick handle
 *   released, the pick domains disabled and the isolated worlds forgotten. An
 *   on still running is not raced: `stillOn` stops it at each step, and the
 *   caller waits for {@link PickModeSwitch.ready} before it turns off.
 */
import { logger } from '../../LoggingService'
import type { PickCdp, PickReader } from './pickCdp'
import type { PickFrames } from './pickFrames'

/** The default arrow over the live top document, links and generated content included (S-11, issue #507). */
export const DEFAULT_CURSOR_CSS = '*, *::before, *::after { cursor: default !important }'

/** The page `webContents` surface the switch needs. */
export interface ModeSwitchContents {
  isDestroyed(): boolean
  insertCSS(css: string, options?: { cssOrigin?: 'user' | 'author' }): Promise<string>
  removeInsertedCSS(key: string): Promise<void>
}

export class PickModeSwitch {
  private cursorKey: string | null = null
  /** The {@link on} still running, or null. */
  private turningOn: Promise<void> | null = null

  constructor(
    private readonly cdp: PickCdp,
    private readonly reader: PickReader,
    private readonly frames: PickFrames,
    private readonly contents: ModeSwitchContents,
    /** Touch off (`true`) while Select mode is on (#499); absent when the tab emulates no touch. */
    private readonly suspendTouch?: (suspended: boolean) => Promise<void>
  ) {}

  /**
   * Whether {@link on} is still running. Until it ends the session refuses every `DOM` call ("pick mode is
   * off"), so a hit test or a start-target read made meanwhile finds nothing.
   */
  get starting(): boolean {
    return this.turningOn !== null
  }

  /**
   * Resolves once the running {@link on} has ended, its `afterOn` included – at once when none runs. Never rejects. A key or a confirm
   * that arrives in the first moments of Select mode waits on it, rather than read the page before the pick
   * domains are on and answer "move the mouse" for a page that has a start target (plan D29).
   */
  ready(): Promise<void> {
    return this.turningOn === null ? Promise.resolve() : this.turningOn.catch(() => undefined)
  }

  /**
   * Turn the engine side on. `stillOn` is asked after touch is suspended, after the pick domains are enabled and
   * when the cursor rule lands, any of which may be after an off: nothing is turned on for a mode already off, so
   * an {@link off} that ran meanwhile leaves no focus emulation behind (delta review F-03). `afterOn` runs last,
   * while still on, as part of the start {@link ready} waits for – the hover where the pointer already is, so a
   * key's start target never races it (delta review F-02).
   */
  on(stillOn: () => boolean, afterOn?: () => Promise<void>): Promise<void> {
    const run = this.turnOn(stillOn, afterOn).finally(() => {
      if (this.turningOn === run) this.turningOn = null
    })
    this.turningOn = run
    return run
  }

  private async turnOn(stillOn: () => boolean, afterOn?: () => Promise<void>): Promise<void> {
    if (this.suspendTouch !== undefined) {
      await this.suspendTouch(true)
      if (!stillOn()) return
    }
    try {
      await this.cdp.enablePickDomains()
    } catch (error) {
      logger.warn('Browser pick: the pick domains could not be enabled', { error: String(error) })
    }
    if (!stillOn()) return
    for (const t of this.frames.frameTargets()) this.focusEmulation(t.sessionKey, true)
    this.contents
      .insertCSS(DEFAULT_CURSOR_CSS, { cssOrigin: 'user' })
      .then((key) => {
        if (stillOn()) this.cursorKey = key
        else void this.contents.removeInsertedCSS(key).catch(() => undefined)
      })
      .catch(() => undefined)
    if (afterOn !== undefined && stillOn()) await afterOn()
  }

  /** Turn the engine side off. Never rejects for a tab that is going away. */
  async off(): Promise<void> {
    if (this.cursorKey !== null && !this.contents.isDestroyed()) {
      await this.contents.removeInsertedCSS(this.cursorKey).catch(() => undefined)
    }
    this.cursorKey = null
    if (!this.cdp.attached) return
    for (const t of this.frames.frameTargets()) this.focusEmulation(t.sessionKey, false)
    await this.reader.releaseAll()
    await this.cdp.disablePickDomains()
    this.reader.reset()
  }

  /** Focus emulation on one frame target (a frame that attached while pick mode is on). */
  focusEmulation(sessionKey: string, enabled: boolean): void {
    this.reader.call('Emulation.setFocusEmulationEnabled', { enabled }, sessionKey).catch(() => undefined)
  }
}
