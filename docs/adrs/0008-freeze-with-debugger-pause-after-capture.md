# ADR 0008: Freeze with `Debugger.pause`, after the capture and the source hints

- **Status**: accepted (owner decision, 2026-11-03) – revised 2026-11-02 after the expert panel; decision 3 amended 2026-11-03 for the engine-probe results of commit 8 (it uses its fallback); **amended 2026-11-26** (owner, #499): the device facts are read with the capture, before the freeze – see [Amendment 2026-11-26](#amendment-2026-11-26-device-facts-and-emulation-around-the-freeze); **amended 2026-12-13** (owner, #507/#509): decisions 2 and 3 – every confirm freezes, behind a page-call gate – see [Amended 2026-12-13](#amended-2026-12-13-by-507509-every-confirm-freezes-behind-a-page-call-gate); **amended 2026-12-17** (owner, #530 D9): selecting an element freezes the page too – see [Amended 2026-12-17](#amended-2026-12-17-owner-530-d9-selecting-freezes-the-page)
- **Date**: 2026-11-03
- **Deciders**: Marcin Obel (owner), Claude Code
- **Related**: [spec 025](../../specs/spec-t4-025-built-in-browser/requirements/02-requirements.md) 025-FR-013, 025-FR-028, 025-FR-053, 025-FR-056, 025-FR-065 · [ADR 0007](./0007-pick-overlay-engine-drawn-through-cdp.md) · [ADR 0011](./0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md) · [solution design](../../specs/spec-t4-025-built-in-browser/architecture/001-solution-design.md) § 6

## Context

A pick by the second Ctrl/Cmd+E keeps hover-only content as it is while Erfana's menu and dialog are open. 025-FR-028 defines frozen: no JavaScript or timers in any frame, input dropped and never replayed, the still image on screen, no hang report. 025-FR-053 orders capture, then source hints (≤ 750 ms), then freeze, and asks whether the React lookup can run while frozen. 025-FR-013: resuming from the DevTools debugger counts as closing without sending.

| Mechanism | Stops | Main-world calls while stopped | Page can tell |
|---|---|---|---|
| `Debugger.pause` | All JS in the target's isolate, before the next statement | Not on an idle page: the first call pauses inside itself (commit-8 probe); only after `Debugger.paused` has arrived | No |
| `Emulation.setScriptExecutionDisabled` | New script runs; queued timers undocumented | Unreliable | Yes |
| `Page.setWebLifecycleState('frozen')` (experimental) | Freezable task queues | No (queued, inferred) | Yes – `freeze` event; page marked hidden (inferred) |

## Decision

1. **`Debugger.pause` on every frame target** of the view; workers keep running. `Debugger` is enabled only at the freeze and disabled at the unfreeze, so page `debugger;` statements never stop browsing; no `Overlay.setPausedInDebuggerMessage` is sent.
2. **Order** at a second-Ctrl/Cmd+E pick: confirm the highlighted node (re-hit-test only after a row shift – spec change S-29); hide the highlight and take the screenshot; show the menu over the still image (solution design § 6.1 stage budget); run the source hints for ≤ 750 ms; then `Debugger.enable` + `Debugger.pause` on every frame target. "Page paused" appears when every target has acknowledged.
3. **No page function runs while frozen (the fallback, decided 2026-11-03).** Commit 8's probe paused an idle page and then ran `Runtime.callFunctionOn`: it **hangs** in both worlds, because Erfana's call is the first script to run and pauses inside itself (`Debugger.paused` arrives with it). The fallback therefore applies: the capture reads everything it may need – the facts of every element that Up and Down can reach, and the source hints – **before** `Debugger.pause`, and Erfana calls no page function until the unfreeze. While frozen, a refined element's hints come from its source attributes only and the React lookup reports "source not found" (025-FR-053's own fallback; its clause "unless ADR 0008's freeze mechanism allows main-world calls while frozen" resolves to "not allowed"). Once a `Debugger.paused` event has arrived, a further call answers in under 1 ms (probe), but Erfana does not rely on that. Every page function uses `throwOnSideEffect: true`, so a page getter that writes state aborts the lookup. Code: `src/main/services/browser/pick/pickFreeze.ts`, `cdp/cdpPickFunctions.ts`.
4. **Unfreeze** on every exit of 025-FR-065: `Debugger.resume`, then `Debugger.disable`, errors from vanished targets ignored.
5. **DevTools resume** – a `Debugger.resumed` that Erfana did not cause ends the menu or dialog without sending (025-FR-013). If DevTools is open while frozen, its Sources panel jumps to the paused location; accepted and noted in the user guide.
6. **Input while frozen** is dropped twice: the view is off-screen behind the still image (ADR 0011) and both input routers `preventDefault` for a frozen view, including the matching key-up and release.
7. **Audio is muted while frozen** (`webContents.setAudioMuted(true)`, restored after), so a paused page under a still image is silent (additive behaviour, spec note S-33).
8. **The hang probe** skips a frozen view, a view with a JavaScript dialog or `beforeunload` pending, and hidden tabs (ADR 0011).
9. **Shared renderer processes.** Chromium can put same-site tabs and popups in one renderer process; pausing one view's isolate then also stops those pages (inferred). The e2e suite opens a same-site popup and records what happens; the spec notes it (S-25).

## Amendment 2026-11-26: device facts and emulation around the freeze

**Found.** At Phone and Tablet (025-FR-012, #499) three things depend on the page's own device values: whether DevTools device mode overrides the preset (025-FR-013), the page's `devicePixelRatio` for the context file (025-FR-033), and the checks after a navigation. Decision 3 already rules out any page function while frozen, so these cannot be read at the pick's confirm step by running a function on the paused page.

**Decided.**

- The device-facts read (`Runtime.evaluate` in Erfana's isolated world, pinned in the allow-list, ADR 0007 amendment 2026-11-26) is one of the **capture reads, before `Debugger.pause`**, with the facts of decision 3. The record of 025-FR-033 is decided from those facts and does not change during the pick. The read is skipped, and the page's pixel ratio recorded as unknown, if the page is already frozen.
- The device-size screenshot (`Page.captureScreenshot`, ADR 0011 decision 6) is also taken before the freeze. It never runs on a frozen page.
- **No emulation command is sent while the page is frozen**, with one exception: the latest fit scale, queued during the freeze, is sent when the page unfreezes. A panel resize while frozen therefore shows at the unfreeze, not before.
- **Re-assert after the send.** If the facts read before the freeze did not match the preset (DevTools device mode was on), Erfana applies its preset again after the pick ends, with the metrics at the last scale and no page-scale reset, and with touch off if pick mode is still on. It does not re-assert before a send, which would need a page function on a page about to freeze.
- **Touch while picking.** Touch emulation is off from the start of pick mode (025-FR-025) and returns at every end of pick mode, including the unfreeze after a frozen cancel.
- **Rotation while frozen** (2026-11-27, #499 addition). A rotation between a device's portrait and landscape presets that reaches a frozen page is applied as state only (`rotationQueued`) and sent when the page unfreezes, never while it is frozen; a DevTools re-assert queued at the same time runs instead and clears both.

**Why.** The decision 3 fallback is unchanged: everything the capture may need is read first. The facts are four numbers and a string, so the read adds little to the stage budget of the solution design.

## Amended 2026-12-13 by #507/#509: every confirm freezes, behind a page-call gate

**Found.** Decision 2 froze the page only for a pick by the second Ctrl/Cmd+E, and a pick by click, by Enter or by **Select this element** left the page running under the still image. #509 gives every Select mode confirm one route and one menu, and the owner decided (2026-12-12) that every confirm freezes the page until the menu and dialog close, so what the user sees under the menu is what the capture holds. The accepted cost: same-site tabs and popups that share the renderer process pause too (decision 9), and audio is muted while the page is frozen (decision 7).

**Decided. Decision 2 (order) now reads, for every confirm** (a click, a right-click, Ctrl+click on macOS, a two-finger tap, Enter, Shift+F10, the Menu key, the second Ctrl/Cmd+E or **Select this element**):

1. Hit test, hide the outline, take the screenshot; "Capturing…" shows in the status bar and the Select menu opens over the still image (≤ 500 ms, 025-NFR-005). *Amended by #530: there is no status bar any more – "Capturing…" and "Page paused." are spoken by the tab's hidden polite live region (`PickAnnouncer.tsx`) and not shown; the Select menu opens in the menu layer over the paused live page, or over the still image where the layer is off ([ADR 0011](./0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md)).*
2. **Reads.** The source hints keep their own 750 ms budget with abort (025-FR-053). The facts, the render moment and the prefetch run until they finish or until `CAPTURE_READS_DEADLINE_MS` (1,500 ms after the screenshot).
3. **The gate closes.** `PickReader.call` (`pickCdp.ts`) then refuses every new `Runtime.*` page function at once – `PickReadError('gated')`, nothing is sent – and counts the calls still in flight. A read the gate cut off resolves to the capture's "not read" values, so the context file says "not read" and a send still completes.
4. **Freeze or skip.** The freeze (`Debugger.enable` + `Debugger.pause` on every frame target) goes ahead only when no page function is in flight, waiting up to `FREEZE_DRAIN_MS` (250 ms) for the calls to answer. If one is still in flight then – the page's main thread is blocked – **the freeze is skipped for this capture**: the still image stays, input stays dropped, "Page paused" does not show, and one log line records it. "Page paused" shows when every target has acknowledged.
5. The gate opens again at the unfreeze or the release of the capture. A held capture is never refined, so no page function is needed while the menu or dialog is open.

**Decision 3 (no page function while frozen)** stands and is now enforced rather than assumed: the problem it records is that a page function sent to a paused page never answers, and a timeout that does not cancel the call could leave one running into `Debugger.pause`. `withTimeout` is therefore not used for these reads; the gate is. Code: `src/main/services/browser/pick/pickFreezeGate.ts` (`CAPTURE_READS_DEADLINE_MS`, `FREEZE_DRAIN_MS`), `pickCdp.ts`, `BrowserTabPick.ts`.

**Unfreeze.** Esc in the menu, Esc or **Cancel** in the dialog, a navigation, hiding the tab and every end of Select mode unfreeze the page as before. A successful send unfreezes it too, but **Select mode stays on** (025-FR-032, 025-FR-060). If the shell guard or a failed write keeps the menu or dialog open, the page stays frozen until it closes (025-FR-046).

**The touch rule of the 2026-11-26 amendment** now reads "Select mode" for "pick mode": touch emulation stays off from the start of Select mode and returns at every end of it.

## Amended 2026-12-17 (owner, #530 D9): selecting freezes the page

**Found.** Since #530 a click or Enter only selects; the Select menu opens from the "…" bubble (spec 025-FR-030). On the way from the element to the bubble the pointer leaves the element, so a menu the page shows only on hover closed before the confirm could freeze it.

**Decided (owner, 2026-12-17: "Freeze the page on the click").** The click, key or drag that **selects** also freezes the page, with this ADR's freeze and gate unchanged – `Debugger.pause` on every frame, sound muted, the hang probe suspended, the page-call gate closed first and the freeze skipped when a page function is still running. While the page is held for a selection, pointer moves and the wheel are not delivered to it, so the page still sees the pointer where it was at the click. The page runs again when the selection is cleared (Esc) or Select mode ends, and for the moment another element is being selected; the new selection holds it again once its mark is drawn. A page that has not drawn the mark yet – its view is out of the window under a still picture (a toast or another surface covers it), or it is busy – is not frozen until it has: a paused page paints nothing new and would be held without the line and the "…" bubble. The pointer is held meanwhile and the freeze is asked again every 250 ms. A confirm lets the page run for its capture reads with the pointer still held, then freezes it under the menu as decided on 2026-12-13; when the menu and dialog close with the element still selected, the selection holds the page again. Code: `src/main/services/browser/pick/pickSelectHold.ts`, `pickMouse.ts` (implementation in progress on 2026-12-17).

**Consequence.** The page is frozen for longer – for as long as something is selected, not only while the menu or dialog is open. Its timers and script-driven animations stop, and it does not scroll with the wheel, while something is selected (to be checked in UAT). Whether "Page paused" shows for a selection hold before a menu opens is to be checked in code.

## Consequences

- A pending pause on an idle page is a freeze; "Page paused" means the commands were acknowledged.
- CSS animations and video keep running under the still image, muted.
- The freeze shares ADR 0007's DevTools risk; a lost session while frozen is "closed without sending".
- A frame attaching while frozen is paused before `runIfWaitingForDebugger`.

## Alternatives considered

- **`Emulation.setScriptExecutionDisabled`** – undocumented for queued work, observable, no resume hook. Rejected.
- **`Page.setWebLifecycleState('frozen')`** – the page runs a `freeze` handler and may close the hover menu on hide; evaluation queues. Rejected.
- **Freeze before capture** – the hints need a running page, and it adds round trips to the 500 ms interval. Rejected.

## References

- [CDP Page](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Page.pdl) – `setWebLifecycleState` experimental
- [Page Lifecycle API](https://developer.chrome.com/blog/page-lifecycle-api)
- `src/main/services/preview/PreviewStillFrameCache.ts` – empty-first-capture retry

## Probe results (commit 8, 2026-11-03)

Electron 44.9.3, macOS 27.2 (Darwin 27.2.0, arm64), `e2e/browser-engine-probes.e2e.ts`, 5 runs each, all consistent. Playwright is attached as a second CDP client to every page in these runs. Recorded for the owner's acceptance decision. On 2026-11-03 the owner accepted this ADR and decision 3 was amended to use its fallback.

| Probe | Result | Bears on |
|---|---|---|
| Idle page, `Debugger.pause` pending, then `Runtime.callFunctionOn` | **Hangs in either world** (main and isolated): Erfana's call is the first script to run and pauses inside itself; `Debugger.paused` arrives with it | Decision 3: "a pending pause on an idle page" is not enough – the first lookup triggers the pause |
| Same page once `Debugger.paused` has arrived | A further `callFunctionOn` answers in 0.3–0.4 ms | Decision 3's 100 ms budget holds once actually paused |
| Timer page, after `Debugger.paused` | Main world 0.4–0.5 ms, isolated world 0.2–0.3 ms | Decision 3 holds |
| Outer-HTML cut with `throwOnSideEffect: true` | Passes, main and isolated world | Decision 3's "every call uses `throwOnSideEffect`" is workable for this read |
| `window.print` (see ADR 0011) | Blocks the page; the hang probe's `Runtime.evaluate('0')` gets no answer | Decision 8: a print in progress reads as a hang |
