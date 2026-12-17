// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `browser-tab:selectLabel` (send; #530 plan slice 12 step 10): the
 * Select-mode label words to draw over a tab's page, or `null` for none.
 *
 * As every `browser-tab:` handler: registered through `registry.ts`, then the
 * identity gate (`tabRequestGate.ts` – exact-URL trust, strict payload, the
 * window from the sender, a tab that window owns), and never a throw. The
 * text is only ever drawn, as text, in the label's layer page.
 */
import type { IpcMainEvent } from 'electron'
import { BROWSER_TAB_CHANNELS } from '../../../shared/ipc/browser-tab-channels'
import { SelectLabelRequestSchema } from '../../../shared/ipc/menu-layer-schema'
import type { BrowserTab } from '../../services/browser/BrowserTab'
import type { SelectLabels } from '../../services/browser/pick/selectLabels'
import { registerOn } from '../registry'
import { isTrustedSender as defaultIsTrustedSender } from '../senderValidation'
import { createTabGate, guarded, resolveWindowId as defaultResolveWindowId } from './tabRequestGate'

export interface SelectLabelHandlerDeps {
  readonly tabOf: (windowId: number, tabId: string) => BrowserTab | null
  readonly labels: Pick<SelectLabels<BrowserTab>, 'set'>
  readonly isTrustedSender?: (event: IpcMainEvent) => boolean
  readonly resolveWindowId?: (event: IpcMainEvent) => number | null
}

/** Register `browser-tab:selectLabel`. */
export function registerSelectLabelHandler(deps: SelectLabelHandlerDeps): void {
  const channel = BROWSER_TAB_CHANNELS.selectLabel
  const { acceptTab } = createTabGate<IpcMainEvent, number, BrowserTab>({
    isTrusted: deps.isTrustedSender ?? defaultIsTrustedSender,
    resolveWindow: deps.resolveWindowId ?? defaultResolveWindowId,
    tabOf: deps.tabOf
  })
  registerOn(channel, (event, arg: unknown) => {
    const accepted = acceptTab(channel, event, SelectLabelRequestSchema, arg)
    if (accepted === null) return
    guarded(channel, undefined, () => deps.labels.set(accepted.tab, accepted.data.text))
  })
}
