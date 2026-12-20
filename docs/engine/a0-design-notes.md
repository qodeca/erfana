# A0 design notes – what the early measurements decide

- **Date:** 2026-12-20
- **For:** tasks A3 (page host) and A4 (focus and keys) in [PLAN.md](PLAN.md)
- **Evidence:** [A0 results](../testing/engine-switch/probes/README.md), measured on `v46.0.0-beta.6-erfana.0` (Chromium 160) on Linux x64, Windows x64 and macOS arm64

Each note states a decision, the table it rests on, and what it changes in the plan. Where a note and an older statement in `plan/` or `decisions.md` differ, the measurement wins; the differences are listed under each note.

## 1. The page host is body-level and never re-parented (answers O-1)

**Decision.** A3 builds the body-level `PageHostLayer` ([plan/03 § 3.3](plan/03-app-migration.md#33-renderer-page-host)). A tab's `<webview>` is appended once and stays under the same parent until the tab closes. The in-panel variant is dropped.

**Why.** Moving a `<webview>` to another parent, or removing it and adding it back, does not just re-attach it: the old guest is destroyed and a new one loads the page from scratch – typed text, page state and timers are lost. This held 20/20 on all three OS ([linux § 2](../testing/engine-switch/probes/linux-x64.md#2-o-2p-1-attach-count-and-guest-state-20-runs-per-action-each-screen), [windows § 2](../testing/engine-switch/probes/windows-x64.md#2-o-2p-1-attach-count-and-guest-state-20-runs-per-action), [macos § 2](../testing/engine-switch/probes/macos-arm64.md#2-o-2p-1-attach-count-and-guest-state-20-runs-per-action), rows c and d). A main-armed remount can let the new guest in, but it cannot bring the old page back, so the in-panel variant would reload the page on every dockview group move.

Inside Erfana, the spike's host layer kept the same guest through tab switch, group move, split, maximise and panel hide: 0 attaches and page state kept in 50 of 50 runs on macOS ([P-1](../testing/engine-switch/probes/p1-erfana-macos-arm64.md)).

**Still open for A3.** P-1's second criterion, frame misses during a 5 s sash drag, was not measured. P-1 inside Erfana ran on macOS only.

## 2. Hide with CSS only – `display:none` or `visibility:hidden` (answers O-2)

**Decision.** A hidden tab's `<webview>` is hidden by CSS on it or an ancestor. Both `display:none` and `visibility:hidden` are allowed. Never hide a tab by taking the element out of the DOM.

**Why.** Hiding an ancestor with `display:none` or `visibility:hidden` for 500 ms and showing it again gave 0 attaches, the same guest and all page state kept, 20/20 on all three OS ([linux § 2](../testing/engine-switch/probes/linux-x64.md#2-o-2p-1-attach-count-and-guest-state-20-runs-per-action-each-screen), [windows § 2](../testing/engine-switch/probes/windows-x64.md#2-o-2p-1-attach-count-and-guest-state-20-runs-per-action), [macos § 2](../testing/engine-switch/probes/macos-arm64.md#2-o-2p-1-attach-count-and-guest-state-20-runs-per-action), rows a and b). In Erfana the host layer's clip was `display:none` during tab switch and panel hide, with 0 attaches ([P-1](../testing/engine-switch/probes/p1-erfana-macos-arm64.md)).

**Differs from the plan.** [plan/03 § 3.3](plan/03-app-migration.md#33-renderer-page-host) says `display:none` detaches the guest (from the upstream PR text) and that hidden tabs must never use it. On this build it does not detach.

## 3. Engine self-check: read the `<embed>` early, the token late (answers O-3)

**Decision.** A check that the `<webview>` is on the Surface Embed path can read `webview.shadowRoot` right after `createElement('webview')`: the `<embed>` is already there. A check of the `<embed>`'s `data-content-id` must wait for `did-start-loading` in the host or `did-attach-webview` in main.

**Why.** The `<embed>` was present at `createElement` and after `appendChild` in 20/20 runs, but `data-content-id` was set only in the first shadow-root change after `appendChild` (median 1.1–1.8 ms, max 6.7 ms). At `did-start-loading` and at `did-attach-webview` it was set and matched the guest's token, 20/20 on all three OS ([linux § 1](../testing/engine-switch/probes/linux-x64.md#1-o-3-shadow-root-timing-20-runs-each-screen), [windows § 1](../testing/engine-switch/probes/windows-x64.md#1-o-3-shadow-root-timing-20-runs), [macos § 1](../testing/engine-switch/probes/macos-arm64.md#1-o-3-shadow-root-timing-20-runs)).

## 4. Page keys arrive on the guest's `webContents` (K0)

**Decision.** A4's main-side key guard (L10 in [plan/03 § 3.4](plan/03-app-migration.md#34-main-process-services-new-folder-srcmainservicesbrowserwebview)) listens to `before-input-event` on the **guest** `webContents`. The host `webContents` never sees keys typed into the page, so it cannot be the hook for them.

**Why.** Real OS keys (xdotool on Linux xvfb, `SendInput` on Windows, `osascript` on macOS) fired `before-input-event` on the guest only, and all 20 landed in the page, with 0 host `keydown`s ([linux § 3](../testing/engine-switch/probes/linux-x64.md#3-k0-keys-20-keys-at-per-method), [windows § 3](../testing/engine-switch/probes/windows-x64.md#3-k0-keys-20-keys-at-per-method), [macos real input § 3](../testing/engine-switch/probes/macos-arm64-real-input.md#3-k0-keys-20-keys-focus-by-element-focus-guest-hasfocus-true)).

**Differs from the plan.** The risk in [plan/05](plan/05-quality-a11y-ime.md) that the guest's `before-input-event` gets no keys on Chromium 160 did not happen on any OS.

## 5. Tests drive the page with OS input or guest CDP, never host `sendInputEvent`

**Decision.**

- A test that checks key routing or the key guard sends real OS input (xdotool, `SendInput`, `osascript`).
- A test that only needs text in the page may use CDP `Input.dispatchKeyEvent` on the guest. Those keys skip `before-input-event` on both sides, so they skip the key guard too.
- No test sends page keys with the host's `webContents.sendInputEvent`.

**Why.** Keys from the host's `sendInputEvent` fired only on the host and reached the focused guest 0/20 times, on all three OS. Guest CDP keys fired neither hook and landed 20/20 (K0 rows of the [cross-OS summary](../testing/engine-switch/probes/README.md#cross-os-summary)).

## 6. Focus hand-back with `inert` works (fix 2)

**Decision.** A4 can rely on `inert` on the page host's ancestor to take focus away from the page, and on a host `focus()` call to hand focus back to Erfana. The main-side key guard stays as the plan says.

**Why.** With real keys, setting `inert` took focus from the guest, a key pressed while `inert` was on never reached the guest, and after `hostInput.focus()` the next key landed in the host input – 20/20 on all three OS ([linux § 4](../testing/engine-switch/probes/linux-x64.md#4-fix-2-inert-and-focus-hand-back-20-runs-xvfb), [windows § 4](../testing/engine-switch/probes/windows-x64.md#4-fix-2-inert-and-focus-hand-back-20-runs), [macos real input § 4](../testing/engine-switch/probes/macos-arm64-real-input.md#4-fix-2-inert-focus-hand-back-20-runs-real-keys)).

**Differs from the plan.** [decisions.md](decisions.md) fact 15 and the `KeyGuard` row in [plan/03 § 3.4](plan/03-app-migration.md#34-main-process-services-new-folder-srcmainservicesbrowserwebview) say `inert` and focus hand-back are still broken in Chromium 160. That statement predates this measurement. Both are true: upstream Chromium 160 is still broken, and the build measured here carries our patch `surface_embed_return_focus_to_the_parent_when_the_embed_element_blurs.patch` (erfana-engine `series/chromium/`), which is "fix 2". So the result holds for the engine Erfana ships, not for stock Electron. Measurement 4 runs again whenever the patch series changes.

## 7. `confirm()` shows a native, blocking dialog

**Decision.** A9's dialog checks and the A10 defect "`alert`/`confirm` returning at once" start from this: on this build, a `confirm()` from the page opens a native OS dialog and blocks until the user answers.

**Why.** In 10/10 runs per OS, `confirm('x')` did not return within 500 ms or within 5 s, a native dialog was on screen, and it returned `true` after Return ([linux § 5](../testing/engine-switch/probes/linux-x64.md#5-confirmx-from-the-guest-10-runs-xvfb), [windows § 5](../testing/engine-switch/probes/windows-x64.md#5-confirmx-from-the-guest-10-runs), [macos real input § 5](../testing/engine-switch/probes/macos-arm64-real-input.md#5-confirmx-return-value-10-runs-run-ax)).

**Open for A9.** On macOS, removing the `<webview>` while the dialog was open left the dialog on screen and `confirm` never returned (10/10) ([macos § 5](../testing/engine-switch/probes/macos-arm64.md#5-confirmx-from-the-guest-10-runs)). Closing a tab with an open page dialog needs its own handling and test. `alert()` was not measured.

## Open items

| Item | What was seen | Where | Blocks |
|---|---|---|---|
| Guest CDP keys on a real Linux Wayland screen | 0/20 in 1 of 3 runs (guest had focus, no error); 20/20 in the 2 repeats; cause not found | [linux § 3](../testing/engine-switch/probes/linux-x64.md#3-k0-keys-20-keys-at-per-method) | Trust in CDP-driven page tests on Wayland |
| Focus by a real OS click on macOS | System Events `click at` on the guest input did not focus the guest (every run); a person's click was not measured | [macos real input](../testing/engine-switch/probes/macos-arm64-real-input.md#focus-by-a-real-click-does-not-reach-the-guest) | A4's mouse router on macOS; macOS tests that focus the page by clicking |
| Real keys on the Linux Wayland screen | Not run (no xdotool on the host) | [linux § 3](../testing/engine-switch/probes/linux-x64.md#3-k0-keys-20-keys-at-per-method) | – |
| Frame misses during a sash drag | Not measured | [plan/03 § 3.3](plan/03-app-migration.md#33-renderer-page-host) | A3 layout follow-up |
| P-1 inside Erfana on Linux and Windows | Not run | [P-1](../testing/engine-switch/probes/p1-erfana-macos-arm64.md) | – |
| Build used | Resolved: every run used `v46.0.0-beta.6-erfana.0`; the beta.5 build was retired by owner decision (2026-12-20). The macOS and Windows patched Electron trees are identical (tree `ecc4ddd7`) although their commit ids differ | [results index](../testing/engine-switch/probes/README.md) | – |
