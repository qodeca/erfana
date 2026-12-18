// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Freezing the page after a second-Ctrl/Cmd+E pick (spec 025, 025-FR-013,
 * 025-FR-028, 025-FR-053; ADR 0008 decisions 1, 4, 5, 7, 8 and its commit-8
 * probe results; spec change S-33).
 *
 * `Debugger.enable` then `Debugger.pause` on every frame target (workers keep
 * running), the pause sent again when it overtook the enable; a frame that attaches while frozen is paused before its
 * `Runtime.runIfWaitingForDebugger`, which the session sends on a later task.
 * The hang probe is suspended (`frozen`) and the audio muted while frozen.
 * Unfreeze: `Debugger.resume`, then `Debugger.disable` – which also drops a
 * pause still pending on an idle page – errors from vanished targets ignored.
 *
 * **The probe's fallback** (ADR 0008 decision 3): on an idle page a pending
 * pause makes Erfana's own next page function the first script to run, so
 * that call pauses inside itself and never answers. The capture therefore
 * reads everything it may need – the facts of every element refinement can
 * reach and the source hints – *before* {@link PickFreeze.freeze}, and runs
 * no page function until {@link PickFreeze.unfreeze}. While frozen a refined
 * element's hints come from its source attributes only (025-FR-053's own
 * fallback): the React lookup reports "source not found".
 *
 * A `Debugger.resumed` Erfana did not cause – the user resumed from DevTools
 * – counts as closing the menu or dialog without sending (025-FR-013):
 * `onExternalResume`.
 */
import type { CdpTargetInfo } from '../cdp/cdpSessionTypes'
import { logger } from '../../LoggingService'
import { TOP_SESSION, type PickCdp, type PickReader } from './pickCdp'

/** The page `webContents` audio controls the freeze uses. */
export interface FreezeAudio {
  isAudioMuted(): boolean
  setAudioMuted(muted: boolean): void
  isDestroyed(): boolean
}

const isFrame = (t: CdpTargetInfo): boolean => t.sessionKey === TOP_SESSION || t.type === 'iframe'

export class PickFreeze {
  /** A freeze was asked for: from here no page function goes out, as a pause may be pending (ADR 0008 decision 3). */
  private frozen = false
  /** Every frame answered the current freeze's pause; false again once the unfreeze has finished. */
  private paused = false
  /** Counts freezes, so an older freeze's late answer cannot mark a newer one paused. */
  private freezeTurn = 0
  /** Erfana's own resume is in flight: its `Debugger.resumed` events are expected. */
  private resuming = false
  private mutedByUs = false
  private readonly unsubscribe: Array<() => void> = []

  constructor(
    private readonly cdp: PickCdp,
    private readonly reader: PickReader,
    private readonly audio: FreezeAudio,
    private readonly onExternalResume: () => void
  ) {
    this.unsubscribe.push(
      cdp.on('targetAttached', (target) => {
        if (this.frozen && isFrame(target)) this.pauseTarget(target.sessionKey)
      }),
      cdp.on('protocolEvent', (event) => {
        if (event.method !== 'Debugger.resumed' || !this.frozen || this.resuming) return
        logger.info('Browser pick: the page was resumed outside Erfana')
        this.onExternalResume()
      })
    )
  }

  /** A freeze was asked for and not yet undone – its pauses may still be on their way (see {@link isPaused}). */
  get isFrozen(): boolean {
    return this.frozen
  }

  /**
   * Every frame target of the current freeze answered its `Debugger.pause` (the point main announces "Page paused"),
   * and the page has not been resumed since. Only from here is the page frozen: {@link isFrozen} turns true before
   * the pauses are sent, so a timer due meanwhile still runs.
   */
  get isPaused(): boolean {
    return this.paused
  }

  /** Pause every frame target; resolves when each has answered (or failed). */
  async freeze(): Promise<void> {
    if (this.frozen) return
    this.frozen = true
    const turn = ++this.freezeTurn
    this.cdp.hangProbe.suspend('frozen')
    if (!this.audio.isDestroyed() && !this.audio.isAudioMuted()) {
      this.audio.setAudioMuted(true)
      this.mutedByUs = true
    }
    await Promise.all(this.cdp.attachedTargets().filter(isFrame).map((t) => this.pauseTarget(t.sessionKey)))
    // Not when an unfreeze came first (its resume went out after these pauses), nor for an older freeze's late answer.
    if (turn === this.freezeTurn && this.frozen && !this.resuming) this.paused = true
  }

  /** Resume every frame target. Idempotent; never rejects. */
  async unfreeze(): Promise<void> {
    if (!this.frozen) return
    this.resuming = true
    try {
      const targets = this.cdp.attachedTargets().filter(isFrame)
      await Promise.all(
        targets.map(async (t) => {
          await this.reader.call('Debugger.resume', undefined, t.sessionKey).catch(() => undefined)
          await this.reader.call('Debugger.disable', undefined, t.sessionKey).catch(() => undefined)
        })
      )
    } finally {
      this.frozen = false
      this.paused = false
      this.resuming = false
      this.cdp.hangProbe.resume('frozen')
      if (this.mutedByUs && !this.audio.isDestroyed()) this.audio.setAudioMuted(false)
      this.mutedByUs = false
    }
  }

  dispose(): void {
    for (const off of this.unsubscribe.splice(0)) off()
  }

  /**
   * `Debugger.enable` then `Debugger.pause`, sent back to back so that on a
   * new frame both go out before the session's resume. Chromium delivers
   * `Debugger.pause` on its interrupt path, ahead of commands still queued
   * for the page's main thread, so it can overtake the enable and be refused
   * ("Debugger agent is not enabled") – the top document then never paused.
   * A refused pause is therefore sent again once the enable has answered, as
   * long as the page is still meant to be frozen.
   */
  private pauseTarget(sessionKey: string): Promise<void> {
    const enable = this.reader.call('Debugger.enable', undefined, sessionKey)
    const paused = this.reader.call('Debugger.pause', undefined, sessionKey).then(
      () => true,
      () => false
    )
    return enable
      .then(async () => {
        if (!(await paused) && this.frozen && !this.resuming) await this.reader.call('Debugger.pause', undefined, sessionKey)
      })
      .catch((error: unknown) => logger.debug('Browser pick: a frame could not be paused', { error: String(error) }))
  }
}
