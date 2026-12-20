# Accessibility, IME and Windows on Surface Embed – re-check and pre-ship measurement plan

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). In particular, **screen-reader support is dropped from Erfana** (owner, 2026-12-20): every screen-reader finding, row and stop rule below is history only and no longer applies. Keyboard, focus and IME rows stay. This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo.

**Date:** 2026-12-19 · **Area:** screen readers, Asian-language typing (IME – input method editor) and Windows behaviour of the browser tab on Chromium Surface Embed in Erfana's own Electron 46 build · **Method:** read-only. Re-read the 2026-12-17 research, then checked each claim against the files on disk, the Chromium source of the versions Electron 46 pins, the build reports of the own Electron 46 build, and official web sources. Nothing was built, run or installed.

**Tags.** MEASURED = I checked it myself now (command or file named). SOURCED = from a web page (URL named). INFERRED = my reading, not proven. "Earlier research" = the 2026-12-17 notes in `.local/browser-tab-direction/`.

---

## 1. Summary in plain words

- **Still not one real screen reader, one real Asian-language input method, or one Surface Embed run on Windows.** This is unchanged since 2026-12-17. Every "works" claim in this area is still inferred from code or from Chromium's internal tree. (MEASURED – no result file for any of these exists in `browser-tab-direction/`, `erfana-electron/surface-embed-pr54314/` or `erfana-electron/build/reports/`.)
- **Good news – the Windows test machine and the build are ready.** Erfana's own Electron `v46.0.0-beta.5-erfana.1` was built on all three machines on 2026-12-17/18, including a real Windows x64 workstation (Intel Xeon, Windows 11). Electron's own `<webview>` test file passed there (129 tests). But the Surface Embed probe ("G3") was **not run on any of the three builds**. (MEASURED – `erfana-electron/build/reports/*.md`.)
- **New finding – Windows screen readers will likely hear the page area as "unavailable".** Chromium's internal tree marks the page container as `embeddedObject … restriction=disabled` (measured on macOS and Linux dumps). Chromium's Windows code turns that into "unavailable" for NVDA and JAWS, and "not enabled" for Narrator. NVDA with Chrome already says "Grouping unavailable" for an `<embed>` that has content. Whether the page content is still readable after that is **not known**. This was a "may" in the earlier research; the cause is now confirmed in code and in the dumps.
- **The page container has no name.** Electron 46's `<webview>` adds an `<embed>` with no label. Erfana must wrap it in a named region. (MEASURED in the port branch.)
- **Three upstream gaps that touch my area are still open in Chromium 160 (Electron 46) and 162 (Electron main):** `inert` does not reach the page, screen positions are not re-sent after the element moves (IME candidate window can sit in the wrong place), and the accessibility id workaround. (MEASURED – grep of the cached Chromium files.)
- **Some earlier statements are now stale.** The focus fix was compiled and passed a scripted test on macOS (not "uncompiled"). The port is now compiled on three OSes (not "nothing compiled"). Surface Embed is on by default from Chromium 160 (not "off by default"). Details in section 2.
- **What it means for you.** Nothing found blocks the plan. But "screen readers work" and "IME works" cannot be claimed yet, and Windows has the highest risk. Section 6 lists the exact measurements per OS, with pass bars. About 10 of them need a person at an unlocked desktop. Agents cannot do them alone. Section 8 has six questions for you.

---

## 2. Re-check of earlier claims

| # | Earlier claim (source) | Verdict now | Evidence |
|---|---|---|---|
| 1 | "Screen readers should work on all three systems" (`surface-embed-security-a11y-ime.md` summary) | **Unproven, and Windows is at risk.** The Chromium tree and the Linux AT-SPI tree hold the page (MEASURED in the earlier dumps). No screen reader has spoken anything. | Section 3 |
| 2 | "Windows may announce the page area as unavailable" (same, § 2.2) | **Cause confirmed, effect still unknown.** Embedded objects always get `STATE_SYSTEM_UNAVAILABLE`, and the node also carries `restriction=disabled`. | MEASURED: `ax_platform_node_win.cc` at Chromium tag `160.0.8195.20` lines 8186-8212 (downloaded from chromium.googlesource.com to the scratchpad); `probe-out-linux/x11/x11-e-axtree-native.txt` line 18 and `surface-embed-macos-shots/raw/ax-axtree-native.txt` (`embeddedObject … childTreeId … htmlTag='embed' … restriction=disabled`) |
| 3 | Focus fix (`aa9ec29b83`) "not compiled or run" (security-a11y-ime § 3.2) | **Stale.** It was compiled into the macOS testing build on 2026-12-17. Check 8b passed 4 of 4 ways (host field got "ab", page got ""). It has not been checked with real keys on an unlocked screen, with two `<webview>`s, or when switching apps. | MEASURED: `surface-embed-fixes.md` § 3.1; `erfana-electron/surface-embed-pr54314/fixes/retest/out/results-p-k4.json` (`"worked": true`, `"screenLocked"` run with another app in front – `results-p-k3.json`) |
| 4 | Port "NOT compiled" (`PORT-REPORT.md`, also stated in the task brief) | **Stale.** `v46.0.0-beta.5-erfana.1` was built and published for macOS arm64, Windows x64 and Linux x64 on 2026-12-18. G1 (Electron's spec subset) passed. The G3 Surface Embed probe was not run. | MEASURED: `erfana-electron/build/reports/{macos-arm64,windows-x64,linux-x64}-v46.0.0-beta.5-erfana.1.md`; `gh release view v46.0.0-beta.5-erfana.1 -R qodeca/erfana-electron` (published 2026-12-18T06:41:13Z, 20 assets) |
| 5 | `kSurfaceEmbed` "off by default in Chromium 155" (security-a11y-ime § 4.1) | **True for 155, stale for 46.** It is on by default in 160 and 162. | MEASURED: `electron-port/chromium-files/{155.0.8046.0,160.0.8195.20,162.0.8222.0}/components/surface_embed/common/features.cc:13` |
| 6 | `inert` not propagated, `TODO(crbug.com/493315755)` | **Still true in 160 and 162.** | MEASURED: `surface_embed_connector_impl.h:270` (160), `:274` (162) |
| 7 | Screen rects not re-sent after the element moves, `TODO(crbug.com/496266440)` – IME candidate window and pop-ups may appear at an old spot | **Code gap still there in 160 and 162. Effect not measured.** | MEASURED: `surface_embed_connector_impl.cc:800` (160 and 162) |
| 8 | Accessibility id workaround (DOM node id used as the AX id), with a warning that a half-stitched tree "crashes AX consumers" | **Still there in 160.** | MEASURED: `surface_embed_web_plugin.cc:137-175` (160) |
| 9 | Blur no-op `TODO(crbug.com/508638062)` still upstream | **Still in 162.** Our fix 2 is still needed. | MEASURED: `surface_embed_host.cc:275` (162); PORT-REPORT § 3 |
| 10 | Upstream tests cover only Chromium's internal accessibility tree | **True for 160.** 6 accessibility tests in the connector test file (stitching, dedupe, nested, navigation). 0 tests named for IME, composition or text input. | MEASURED: grep of `content/browser/surface_embed/surface_embed_connector_impl_browsertest.cc` (160, 47 tests) |
| 11 | Accessibility is switched on process-wide on Windows when a screen reader is detected | **True in the Electron 46 port.** `WM_GETOBJECT` with `OBJID_CLIENT` while Narrator, NVDA, JAWS, Window-Eyes or ZoomText is detected → `kAXModeComplete` for the whole process. | MEASURED: `git show erfana/46-x-y:shell/browser/native_window_views_win.cc` lines 248-260, 306-335 |
| 12 | The `<embed>` sits in an open shadow root, `tabIndex = 0`, no accessible name | **True in the 46 port.** No `aria-*` or `role` set. | MEASURED: `git show erfana/46-x-y:lib/renderer/web-view/web-view-impl.ts` lines 39-57 |
| 13 | K7 "Esc cancels the composition, not an Erfana action (router's IME flag)" | **The flag exists.** `routeKey` sends every key to the page or to the focused control while `isComposing` is true or `key === 'Process'`. Electron's `before-input-event` input object has `isComposing`. Whether a Surface Embed guest's key events carry `isComposing` correctly is **not measured**. | MEASURED: `src/shared/browser/routingState.ts:477`, `src/shared/browser/browserKeys.ts:122-124`. SOURCED: [webContents `before-input-event`](https://www.electronjs.org/docs/latest/api/web-contents) |
| 14 | "Upstream Windows tests: about 87 webview tests passed on two Windows x64 shards" | **Superseded by our own run.** On our Windows x64 build, `webview.spec.ts` passed 129 tests (12 skipped). Those tests check no screen reader, IME or OS accessibility tree (INFERRED from the spec subset named in BUILD.md and the test names upstream). | MEASURED: windows-x64 build report |
| 15 | Windows test builds "expire 2026-12-23" (`windows-test-handoff.md`) | **No longer a risk.** The `win_x64` and `win_arm64` CI builds are backed up as release assets. The local `.local/downloads/electron-surface-embed-pr54314/` folder the handoff names **no longer exists**. | MEASURED: `ls` (folder missing); `gh release view pr54314-ci-builds-2026-12-17` lists `win_x64__dist.zip` (207,829,160 bytes) |
| 16 | Security report cites source at a local Electron source tree from the earlier build | **That tree is gone.** Its line citations (Chromium 155) can no longer be re-checked locally except for the files cached in `electron-port/chromium-files/`. | MEASURED: `ls` returns "No such file or directory" |
| 17 | Linux test results "X11 and Wayland" | **True, but arm64 in Docker with software drawing, weston kiosk shell.** Not x64, not GNOME or KDE, no GPU, OS sandbox off. | MEASURED: `surface-embed-linux-test.md` lines 3, 101-110, 136-141 |
| 18 | ADR 0014: "Windows, real screen readers and real Asian-language typing have not been tested yet" | **Still true.** | As row 1 |
| 19 | Electron 46 schedule | Stable **2027-01-05** (tentative), end of life 2027-06-22 (tentative), Chromium M160. | SOURCED: [releases.electronjs.org/schedule](https://releases.electronjs.org/schedule) |
| 20 | PR #54314 status | Still a draft. Last activity 2026-09-24. No human reviews. No mention of accessibility, IME or Windows on the page. | SOURCED: [electron/electron#54314](https://github.com/electron/electron/pull/54314) |

All accessibility, IME and keyboard measurements so far were on **Chromium 155** (the PR's own build). Electron 46 uses **Chromium 160**. Every check in section 6 must be re-run on the 160 build. (MEASURED – version strings in `results-p-k4.json` and the build reports.)

---

## 3. Screen readers – what is known

### 3.1 How the page joins the window's accessibility tree

The `<embed>` inside `<webview>` tells the browser its node id. The browser stitches the page's tree under that node. Chromium then treats it like a cross-process iframe. (Earlier research § 2.1, re-checked in 160 for the plugin side – MEASURED `surface_embed_web_plugin.cc:126-175`.)

Accessibility is switched on for the page only by **process-wide** switches. On Windows this happens when a known screen reader is running and asks for the window's object (MEASURED, row 11). Tools that are not screen readers (Accessibility Insights, `inspect.exe`) are not in Electron's list. INFERRED: a test that dumps the tree with those tools must first call `app.setAccessibilitySupportEnabled(true)`. Otherwise the dump may show no page.

### 3.2 Measured so far

| OS | Chromium internal tree | OS tree | Real screen reader |
|---|---|---|---|
| macOS arm64 (Chromium 155) | Page under the embed node, 91 of 179 lines (MEASURED, macOS check 11) | **Not read** – the screen was locked and `osascript` was refused | Never run |
| Linux arm64, Docker (155) | Same | AT-SPI read from outside: `embedded` → `document web "SE probe guest"` → heading, entry, combo box, push button, link (MEASURED, `probe-out-linux/x11/x11-e2-ax-2.txt`) | Never run (no Orca) |
| Windows | Never run | Never run | Never run |

### 3.3 The "unavailable" container (new detail)

- The container node is `embeddedObject` and carries `restriction=disabled` in both the macOS and Linux dumps. (MEASURED, row 2.) Why Blink marks it disabled is not checked (INFERRED: probably the generic plugin path).
- On Windows MSAA and IAccessible2 (the interfaces NVDA and JAWS use with Chromium), every `kEmbeddedObject` gets `STATE_SYSTEM_UNAVAILABLE`, and `restriction=disabled` adds it again. The role is `ROLE_SYSTEM_GROUPING` / `IA2_ROLE_SECTION` when it has children. A code comment says JAWS and NVDA would otherwise not "see" the content. (MEASURED, Chromium 160 lines 6805-6812, 7356-7363, 8186-8212.)
- On UI Automation (the interface Narrator uses), `IsEnabled` is false when `restriction=disabled`. (MEASURED, line 5580-5588.) Chromium switched to native UIA by default from Chrome 138. (SOURCED: [developer.chrome.com – Native UI Automation for Windows](https://developer.chrome.com/blog/windows-uia-support-update).)
- In real use, NVDA 2025.3 with Chrome 143 announces an `<embed>` with children as "Grouping unavailable" and then reads the content inside. (SOURCED: [PowerMapper – NVDA with Chrome](https://www.powermapper.com/tests/screen-readers/ua/ua-nvda-cr).) INFERRED: Erfana's page area will likely be announced "grouping unavailable" by NVDA. Whether browse mode, Tab and the elements list still reach the page is **unknown**.
- macOS (INFERRED): `restriction=disabled` normally maps to `AXEnabled = false`, so VoiceOver may say "dimmed" on the container. Not measured.

### 3.4 Other known gaps

| Gap | Status | Effect for Erfana |
|---|---|---|
| No accessible name on the page container (row 12) | MEASURED (46 port) | Erfana wraps `<webview>` in `role="region"` with `aria-label` = page title (fallback "Web page"). INFERRED fix |
| Tab switch hides the page with `display:none`, which destroys and re-creates the plugin (macOS and Linux check 9) | MEASURED (plugin re-attach); re-stitch after re-attach NOT measured | Screen reader may lose the page after a tab switch |
| Host reload left the old page alive (defect 3) | Fixed by our fix 3 on macOS (4 of 4, MEASURED `surface-embed-fixes.md` § 3.1) | Stale stitch should go with it; not measured |
| Select marks painted by Chromium (ADR decision 8) are not in any accessibility tree | INFERRED from the patch: it draws in the inspector overlay and adds no DOM node | Select mode must keep announcing through Erfana's live region and keyboard path (the polite live region of spec 025-FR-060, "Sent {action} to {terminal name}") |
| Windows high contrast (forced colours) | Today main reads the system highlight colour for the outline (`pickAppSetup.ts:117`). The outline patch takes colours from the caller (`feat_overlay_persistent_outline.patch` lines 40-61, 199-220) | Erfana must pass the forced-colours highlight into the new protocol command. INFERRED feasible |
| Today's engine baseline | **Never measured** with a screen reader. I found no VoiceOver, NVDA or Orca result for the browser tab in `docs/` or `.local/` | The "no worse than today" stop rule (A10) has nothing to compare against yet |

---

## 4. IME (Asian-language typing) and keyboard – what is known

- **Path.** The page uses the host window's text-input manager. So composition, the candidate window and the caret go through the host's native window: macOS `NSTextInputClient`, Windows TSF (Text Services Framework), Linux ibus or fcitx on X11 and `text-input` on Wayland. (Earlier research § 3.3; INFERRED from code, Chromium 155.)
- **Measured:** only a scripted composition on Linux (`Input.imeSetComposition` → `compositionstart`, 3 updates, `compositionend`, field holds 日本). macOS IME: not tested. Windows: not tested. No real input method anywhere. (MEASURED, `surface-embed-linux-test.md` check 12; macOS check 12 "NOT TESTED".)
- **Known code gap:** screen positions are not re-sent when the element moves (row 7). INFERRED: after a panel drag or split move, the candidate window may open at the old spot until the page itself sends a new caret position.
- **CSS scale:** only the corner of the caret box is converted (earlier research § 3.3, Chromium 155, not re-checked on 160). Erfana uses the debugging-protocol scale for Phone/Tablet, so this should not apply (INFERRED).
- **Focus hand-back.** Unfixed, typed text **and IME input** keep going to the page after Erfana focuses its own field by script (MEASURED macOS and Linux, check 8). Fix 2 cures the scripted case on macOS (MEASURED, row 3). The same defect would send an IME composition to the wrong place; not measured with an IME.
- **Erfana's own IME rules.** Spec 025-FR-014: "While an input method (IME) is composing text, every key goes to the composition, including Esc and Enter." The main-process router follows it (row 13). The renderer side checks `isComposing` in the address bar, find row, strip row, prompt dialog, roving toolbar and browser keys (MEASURED: grep of `src/renderer/src/components/Panels/BrowserPanel/*` and `Dialog/PromptDialogBody.tsx`).
- **Modals.** `inert` does not stop the page from getting keys (row 6). The gate design has a key guard (L10) that drops page keys while Erfana owns focus. (MEASURED in the gate attack tests on macOS, F3 PASS.)
- **Owner's layout.** Polish (Programmers) on macOS and Windows (machine facts). On Windows, AltGr arrives as Ctrl+Alt. INFERRED risk: a Ctrl+letter browser key must not fire on AltGr letters (ą, ę, ł …). Today's engine already faces this; not measured on Surface Embed.

---

## 5. Windows – what is known

| Topic | Known | Tag |
|---|---|---|
| A build exists | `electron-v46.0.0-beta.5-win32-x64.zip`, signed checksum file verified | MEASURED (build report) |
| Machine | Windows 11, Intel Xeon, real GPU not recorded in the report | MEASURED (build report); GPU unknown |
| `<webview>` spec on Windows | 129 passed, 12 skipped | MEASURED (build report) |
| Surface Embed probe (12 checks) on Windows | Never run | MEASURED (no result file) |
| Erfana's menu layer | Off on Windows today (`menuLayerSupported` returns true only for darwin and linux) – so a DOM menu over a live page would be new on Windows | MEASURED: `src/main/services/menuLayer/menuLayerSupport.ts` |
| Platform-only code in Surface Embed | None found except Android branches (Chromium 155) | INFERRED / earlier research § 4.1, not re-checked on 160 |
| DirectComposition video overlays, per-monitor DPI change, `<select>` pop-up placement, file drop into the page | No Surface Embed-specific code or test found | INFERRED |
| Parallels Windows on the Mac | It is Windows on Apple silicon (arm64). Erfana ships Windows **x64** only, so tests there do not cover the shipped build's native path | INFERRED from machine facts and ADR decision 5 |
| Windows-only screen-reader risk | "Unavailable" container (section 3.3) | MEASURED cause, unknown effect |

---

## 6. Measurements needed before shipping, with pass bars

### 6.1 Common rules for every run

- **Build under test:** the same own-Electron build that will ship (today `v46.0.0-beta.5-erfana.1`; repeat on the 46 stable build) running **Erfana itself** on the Surface Embed path – not only the probe app. Record `process.versions` in every result.
- **Baseline:** the same steps on today's native-view engine (decision 7 switch) on the same machine, same day. Every "no worse than today" bar compares these two.
- **Machines:** macOS arm64 (owner's Mac, external monitor, plus the built-in Retina panel); Windows x64 (the Intel Xeon workstation, a 100 % and a 150 % monitor); Linux x64 (Fedora Workstation, GNOME Wayland, real GPU, OS sandbox on) and the same box in an X11 session. arm64 Windows and Linux-in-Docker results do not count for shipping.
- **Screen unlocked, Erfana in front.** Earlier runs were invalidated by a locked screen. Each result file must record "front app" and "screen locked".
- **Fixed fixture page** (new, in `e2e/fixtures/`): heading levels 1-3, a landmark, a paragraph, a text field, a `<textarea>`, a `contenteditable` box, a `<select>`, a button, a link, a table, an image with alt text, and a field placed at the right edge (for candidate-window checks). Same page for every OS and both engines.
- **Results** go to `docs/testing/` or `.local/engine-plan/…/results/` as JSON plus a short Markdown note per run, with screenshots or recordings for manual steps.

### 6.2 Accessibility (A-rows)

| # | Measurement | OS | How | Pass bar | Who |
|---|---|---|---|---|---|
| A1 | Chromium tree holds the page | all 3 | Script: `app.setAccessibilitySupportEnabled(true)`, then dump (probe check 11 adapted to Erfana) | Every fixture element present under the embed node, same roles and names as on the native-view engine | Agent |
| A2 | OS tree holds the page | macOS | Script using the AX API (needs Accessibility permission for the runner) or Accessibility Inspector export | Every fixture element reachable from the window; record the container's `AXEnabled` value | Agent (owner grants permission once) |
| A3 | OS tree holds the page | Windows | Script with UI Automation (PowerShell `UIAutomationClient`) **and** an IAccessible2 dump (`inspect.exe` in MSAA mode or NVDA's object navigator log) | Every fixture element reachable; record the container's UIA `IsEnabled` and MSAA state (expected "unavailable" – recorded, not yet a fail) | Agent |
| A4 | OS tree holds the page | Linux X11 + GNOME Wayland | Existing `atspi-dump.py` | Same as the Docker run: all fixture elements under `embedded` | Agent |
| A5 | VoiceOver | macOS | Manual script: VO+Right from the address bar through the page to the status bar; Rotor headings, links, form controls; Tab into and out of the page | Reading order matches DOM order (0 skipped fixture items); Rotor counts equal the fixture's counts; entering and leaving the page announced; result ≥ baseline on every item | **Owner** |
| A6 | NVDA (current release, version recorded) | Windows | Manual script: browse mode H, K, F, T quick keys; elements list (NVDA+F7); Tab in and out; read the whole page (NVDA+Down) | All fixture items reachable by quick keys and the elements list; Tab reaches the page and returns; the word "unavailable" either absent or, if present, nothing inside the page is skipped; ≥ baseline | **Owner** |
| A7 | Narrator | Windows | Same script with scan mode | Same bar as A6 | **Owner** |
| A8 | JAWS (scope to be decided – Q2) | Windows | Same script | Same bar as A6 | Owner |
| A9 | Orca | Linux GNOME Wayland and X11 | Same script with browse mode | Same bar as A6 | **Owner** |
| A10 | Tab switch and back, split move, host reload | all 3 | Repeat A1/A3/A4 dump after each; one spoken spot-check per OS | Page still fully in the tree after each action, 10 of 10 cycles; no crash of the screen reader or Erfana | Agent + owner spot check |
| A11 | Container name | all 3 | e2e: Playwright accessibility snapshot of the host | Page region has role `region` and a non-empty name equal to the page title | Agent (CI) |
| A12 | Focus follows | all 3 | Script reading the OS focused element while Tab walks host → page → host, and after Erfana focuses its find bar by script | OS focus is on the expected element at every step, 20 of 20 | Agent |
| A13 | Forced colours / high contrast | Windows | Turn on a contrast theme; Select mode on; screenshot | Outline uses the system highlight colour, no fill (same as today, #507 D4) | Agent |
| A14 | Accessibility on, cost | all 3 | Tab switch and page-load timing with accessibility on vs off | No more than +20 % (same limit the migration map uses for CPU) | Agent |

**Stop rows:** A5, A6, A7, A9 (A8 if JAWS is in scope) – "no worse than today" for each screen reader. If A6 or A7 fails on Windows only, see Q3.

### 6.3 IME and keyboard (K-rows)

Use fixed input so that no native speaker is needed: Japanese romaji `nihongo` + Space + Enter → 日本語; Pinyin `zhongwen` + 1 → 中文; Korean 2-set keys `gksrmf` → 한글. Each IME, each OS, 10 compositions per target field (text field, `<textarea>`, `contenteditable`).

| # | Measurement | OS / IME | Pass bar | Who |
|---|---|---|---|---|
| K1 | Commit text | macOS Japanese (Romaji), Pinyin – Simplified, Korean 2-Set · Windows Microsoft IME (Japanese), Microsoft Pinyin, Microsoft Korean IME · Linux GNOME Wayland ibus (mozc, libpinyin, hangul) and X11 fcitx5 (mozc) | 30 of 30 commits produce exactly the expected string in the page field; 0 characters in any Erfana field; 0 stray Latin letters | **Owner** (agent can record) |
| K2 | Candidate window place | Same | Candidate window's top-left within 1 line height (≈ 24 px at 100 %) of the caret, measured on a screenshot; also after a panel drag, after a split move, at 150 % (Windows) and at Phone scale | **Owner** + agent measures screenshots |
| K3 | Esc and Enter during composition | Same | Esc cancels the composition and does nothing else (no find bar closed, no Select mode exit, no fullscreen exit) – 10 of 10; Enter commits and does not submit or confirm a pick – 10 of 10 | Owner |
| K4 | Browser keys during composition | Same | Ctrl/Cmd+F, L, E pressed mid-composition: per 025-FR-014 they go to the composition; Erfana fires 0 actions | Owner |
| K5 | Focus hand-back with an IME | all 3 | With a composition just committed in the page, Ctrl/Cmd+F then type with the IME: text lands in the find field, page gets 0 characters – 10 of 10 | Owner |
| K6 | Polish (Programmers) and dead keys | macOS, Windows, Linux | AltGr/Option letters ą ć ę ł ń ó ś ź ż, and `´` + `e` → é, in the page and in the address bar: 100 % correct; no browser key fired by AltGr on Windows | Owner |
| K7 | Windows extras | Windows | Emoji panel (Win+.) inserts into the page field; clipboard history (Win+V) pastes into the page field | Owner |
| K8 | Real-key focus walk | all 3 | Click into page, type, Tab 10 steps each way, Cmd/Ctrl+F → find bar gets the next text, page 0 – the check 8 that was never valid on an unlocked screen | Agent with OS keystrokes (owner unlocks) |
| K9 | Modal key guard | all 3 | With an Erfana dialog open over a focused page, typed text reaches the page 0 times (L10 guard) | Agent |
| K10 | Scripted composition | all 3 | `Input.imeSetComposition` + `insertText` reaches the page; also used as a CI smoke test | Agent (CI on Linux) |
| K11 | `isComposing` in `before-input-event` for page keys | all 3 | During a real composition, main's router sees `isComposing: true` (or `key: 'Process'`) on every keydown – logged | Agent records, owner types |

**Stop rows:** K1, K2 (Japanese, Chinese, Korean on each OS), K5, K9.

### 6.4 Windows platform (W-rows)

| # | Measurement | Pass bar | Who |
|---|---|---|---|
| W1 | All 12 probe checks (+ 8b focus fix, gate attack suite) on the Windows x64 build | Same results as macOS and Linux; any difference named and explained | Agent |
| W2 | Erfana menu, toast, find bar over a live animating page (new on Windows – the menu layer is off there today) | Drawn over the page with no still picture; clicks land on the menu, 0 reach the page | Agent |
| W3 | Panel resize at 60 Hz (and 120 Hz if a monitor has it) | 0 frames with a gap in a 5 s drag, from real screen captures | Agent |
| W4 | DPI: move the window between 100 % and 150 % monitors; change scale while running | Page sharp, clicks land on target (4 of 4), `<select>` and IME candidate placed right | Owner + agent |
| W5 | Video in the page (DirectComposition overlay path) | Video stays inside the page box during scroll and panel moves; no black or detached rectangle | Agent records, owner looks |
| W6 | File drop into a page upload field; drag a link out of the page | Drop delivers the file; drag-out works or is refused the same way as today | Owner |
| W7 | Windows sandbox and integrity | Main window `sandbox: true`, page process sandboxed (Process Explorer shows the page renderer at Untrusted/Low integrity) | Agent |
| W8 | Antivirus and SmartScreen on a clean Windows install with the packaged Erfana | Installs and starts without block; Defender does not quarantine any DLL | Owner |

### 6.5 Re-run triggers

The full A, K and W sets run again (a) on the Electron 46 stable build before the first release, (b) on every move to a new line (48, 50 …, ADR decision 4), and (c) on any change to fix 2, the gate key guard, or the outline patch. A1, A3, A4, A11, K8-K10 and W1-W3 are scriptable and should run on every own-Electron build (as an extension of gate G3).

---

## 7. Effort and order (INFERRED estimates)

| Step | What | Rough effort |
|---|---|---|
| 1 | Fixture page + baseline A/K runs on today's engine (all 3 OSes) | 1 day agent + ~2 h owner per OS |
| 2 | Run probe G3 and W1-W3 on the three existing 46 builds | 1 day agent |
| 3 | Erfana on the Surface Embed path on Windows (spike branch) + A1-A4, A10-A12 scripted | 1-2 days agent |
| 4 | Manual screen-reader and IME sessions (A5-A9, K1-K7) | ~3 h owner per OS, ~9-10 h total |
| 5 | Fix what fails, repeat | unknown |

Order matters: step 1 first, because the "no worse than today" bars need a baseline, and nobody has one.

---

## 8. Questions for the owner

1. **Manual sessions.** About 9-10 hours of your time across the three machines are needed for screen readers and IME. An agent prepares, records and scores; you press keys. Is that acceptable, or should we look for an outside tester?
2. **JAWS.** It needs a licence (or runs in a 40-minute demo mode). In scope, or NVDA + Narrator only on Windows?
3. **Per-OS fallback.** If Windows fails a screen-reader or IME stop row while macOS passes, do we ship macOS on Surface Embed and keep Windows on today's engine (decision 7 switch per OS)? Or hold the release for all?
4. **Bar type.** "No worse than today" or an absolute bar? Today's engine has never been checked with a screen reader, so it may itself be weak.
5. **IME scope.** Japanese, Chinese (Simplified) and Korean only? Add Traditional Chinese (Zhuyin), Vietnamese (Telex) or an Indic IME?
6. **Linux.** Linux is built only for tests (decision 5). Are Orca and Linux IME rows ship-blocking, or record-only?

---

## 9. Limits of this report

- No build was run and no screen reader or IME was used for this report.
- Chromium 160 checks cover only the files cached in `.local/electron-port/chromium-files/160.0.8195.20/` plus the Windows accessibility file downloaded to the scratchpad. Claims about Blink, TSF, ibus and macOS text input paths on 160 are inherited from the 155 reading and are INFERRED.
- Chromium bug pages (crbug 508638062, 493315755, 496266440) need a sign-in; their status upstream is unknown.
- The earlier local Electron source tree is gone, so the earlier report's line numbers could not be re-checked except where the same file is cached.

---

## Challenge review

**Reviewer:** adversarial check, 2026-12-19. Read only. Each of the 17 key claims was re-checked against the repo, the build reports, the cached Chromium files, Chromium source at tag `160.0.8195.20` (fetched from chromium.googlesource.com to a scratch folder), `gh` and the web pages named. Tags: MEASURED (command or file named), SOURCED (URL), INFERRED.

### Verdict per claim

| # | Claim (short) | Verdict | Evidence |
|---|---|---|---|
| 1 | No screen reader, real IME or Surface Embed run on Windows has ever been done | **Refuted in part.** True for screen readers and IME. False for "no Surface Embed run on Windows". In the `erfana/46-x-y` branch every `<webview>` is a Surface Embed: `createInternalElement()` builds an `<embed>` and line 187 sets `type='application/x-chromium-surface-embed'` with no switch back. So the 129 passed `webview.spec.ts` tests on the Windows x64 build *were* Surface Embed runs on Windows (automated, no screen reader, no IME). The report's own row 14 says the same tests ran. Correct wording: "no probe (G3), screen reader or IME run on Windows". | MEASURED: `git -C .local/electron-port/electron show erfana/46-x-y:lib/renderer/web-view/web-view-impl.ts` (lines 47-56, 187); PORT-REPORT row 1 "host `<webview>` guests through Surface Embed"; windows build report line 16 |
| 2 | Own Electron 46 beta.5-erfana.1 built and published for 3 platforms; Windows webview spec 129 passed; G3 not run | Confirmed | MEASURED: `windows-x64-v46.0.0-beta.5-erfana.1.md` lines 9, 16-17 ("G3 probe: not run (manual)", CHROMIUM 160.0.8195.20); `gh release view` → published 2026-12-18T06:41:13Z, 20 assets |
| 3 | Container is `embeddedObject` with `restriction=disabled` on macOS and Linux | Confirmed, with a limit the claim leaves out: both dumps are **Chromium 155** (PR build). Not measured on 160. | MEASURED: line 18 of `x11-e-axtree-native.txt` → `id#=22 embeddedObject … childTreeId … htmlTag='embed' … restriction=disabled`; same attributes in the macOS dump |
| 4 | In 160 every `kEmbeddedObject` gets MSAA `UNAVAILABLE`; UIA `IsEnabled` false when restriction is disabled | Confirmed | MEASURED: `ax_platform_node_win.cc` @160.0.8195.20, lines 5580-5591 and 8186-8212 (9,224 lines; content matches the report) |
| 5 | NVDA 2025.3 + Chrome 143 announces an `<embed>` with content as "Grouping unavailable" | Confirmed as quoted, but **weak as evidence of risk**. The tested embeds are media embeds ("menu button, show more media controls"), not a web page. PowerMapper marks those rows as passing, and NVDA reads the controls inside. So the page shows the word "unavailable" plus content still read – it points to lower risk than section 1 implies. | SOURCED: https://www.powermapper.com/tests/screen-readers/ua/ua-nvda-cr |
| 6 | Inert, screen-rect, a11y-id TODOs and blur no-op still in 160 and 162 | Confirmed | MEASURED: grep of `chromium-files/{160.0.8195.20,160.0.8195.45,162.0.8220.0,162.0.8222.0}`: crbug 493315755 (`.h:270`/`:274`), 496266440 (`.cc:800`), 508638062 (`surface_embed_host.cc:226` in 160, `:275` in 162), `TODO(accessibility)` at `surface_embed_web_plugin.cc:168` |
| 7 | `kSurfaceEmbed` off in 155, on in 160 and 162 | Confirmed, but incomplete: it is **already on in 156.0.8078.157** (Electron 45's Chromium). | MEASURED: `features.cc:13` in all six cached versions |
| 8 | Focus fix compiled on macOS, check 8b passed 4 of 4; real keys, two webviews, app switch untested | Confirmed with two caveats. (a) `results-p-k4.json` records 5 sub-cases, all `"worked": true` (4 code paths + mouse click). (b) That run's `frontmost` was "Erfana pid 20134 / ours 85020" – another app was in front, and it ran on **Chromium 155 / Electron 46.0.0-nightly.20260924**, not on the 160 build. | MEASURED: `fixes/retest/out/results-p-k4.json` |
| 9 | 46 port's `<embed>` has `tabIndex 0`, no role or name | Confirmed | MEASURED: `web-view-impl.ts` lines 47-56 |
| 10 | Electron turns on accessibility on Windows **only** when Narrator/NVDA/JAWS/Window-Eyes/ZoomText is detected, so dump tools need `setAccessibilitySupportEnabled(true)` | **Refuted ("only").** Electron's list is real, but Chromium itself also turns accessibility on when any MSAA or UIA client uses it: `LegacyRenderWidgetHostHWND::OnGetObject` serves `OBJID_CLIENT` and `UiaRootObjectId`, sends a "honey pot" event, and `AXPlatformNodeWin::OnPropertiesUsed` calls `AXPlatform::OnPropertiesUsedInWebContent()`. So Inspect or Accessibility Insights may well switch it on themselves. Calling `setAccessibilitySupportEnabled(true)` in the test is still a sensible safety step, but the stated reason is not proven. | MEASURED: `native_window_views_win.cc` (port) lines 248-335; Chromium 160 `content/browser/renderer_host/legacy_render_widget_host_win.cc` lines 284-320, 365-425; `ui/accessibility/platform/ax_platform.cc` lines 201-260; `ax_platform_node_win.cc` lines 5937, 8945, 9189-9198 |
| 11 | Router sends **every** key to the composition while `isComposing` or `key === 'Process'` | **Weak – overstated.** `routeKey` (`routingState.ts:477`) returns `drop` in Select (pick) mode, `page` in browse mode, `focused` otherwise. It also runs only for key presses – key releases go through `routeOther` first – and `mode === 'out'` returns before the check. Also: the router hangs off the **guest's** `before-input-event`. The 2026-12-17 retest `results-p-k3.json` logged `guestBeforeInput: []` and `hostBeforeInput: ["Cmd+f"]` while the guest had focus. That run is not valid (screen locked, CDP keys on the host), but it means the hook point under Surface Embed is not settled on 160. | MEASURED: `src/shared/browser/routingState.ts:468-485`, `browserKeys.ts:122-124`; `fixes/retest/out/results-p-k3.json` |
| 12 | Upstream 160 tests: 6 accessibility tests at tree level, none for IME | **Refuted (count).** The 47-test file has **8** accessibility tests: `AccessibilityEnabledAfterStitchingDoesNotBreakRelationship`, `CrossDocumentNavigationWithAccessibilityIsConsistent`, `NestedEmbedAccessibilityIsRootFrameIsCorrect` and five `SetParentAccessibilityInfo…`. "None for IME" holds for this file only. The cache holds just this one test file, so tests elsewhere in Chromium (web tests, `content/browser/accessibility`) were not checked. | MEASURED: `grep -nE "^IN_PROC_BROWSER_TEST_[FP]" -A2` on the cached file; `find chromium-files/160.0.8195.20 -path "*surface_embed*" -name "*test*"` (1 file) |
| 13 | Electron 46 stable 2027-01-05 (tentative), M160, EOL 2027-06-22 | Confirmed | SOURCED: https://releases.electronjs.org/schedule ("46.0.0 Oct 23, 2026 Dec 7, 2026 Jan 5, 2027 † Jun 22, 2027 † M160") |
| 14 | PR #54314 draft, last active 2026-09-24, no human reviews, no a11y/IME/Windows mention | Confirmed | SOURCED/MEASURED: `gh pr view 54314 -R electron/electron` → draft, OPEN, updatedAt 2026-09-24T20:55:50Z, 0 reviews; the one comment is `release-clerk` (a bot); grep of body and comments for access/IME/Windows/composition → 0 hits |
| 15 | Today's engine never measured with a screen reader | Confirmed (for the files checked) | MEASURED: grep of `docs/`, `specs/spec-t4-025-built-in-browser`, `.local/browser-tab-direction`, `e2e` – screen-reader hits are about other features (dialogs, context meter) or spec wording, none is a browser-tab result |
| 16 | Windows CI builds backed up as release assets; local downloads folder and old source tree gone | Confirmed | MEASURED: `gh release view pr54314-ci-builds-2026-12-17` lists assets; `ls` of both paths → "No such file or directory" |
| 17 | IME candidate window may open at an old spot after a panel move | **Weak – INFERRED and the mechanism is doubtful.** At `.cc:800` the same function calls `view_->SetBounds(rect_in_parent_view_in_dip_)` right before the TODO. The TODO is about `SendScreenRects` (window-to-screen coordinates the page uses for `screenX` and pop-ups). The IME caret is normally turned into screen coordinates through the view tree, not those screen rects. The real risk is more likely to be `<select>` pop-ups and `screenX`. This needs a measurement (row K2) before it is called a risk to IME. | MEASURED: `surface_embed_connector_impl.cc:795-803` (160); mechanism INFERRED |

### What the report missed

1. **The Windows G1 run already exercised Surface Embed.** See claim 1. The plan (W1) should reuse the Windows box and build that already pass the `<webview>` spec, and the summary should stop saying "no Surface Embed run on Windows".
2. **Chromium has its own on-demand accessibility switch on Windows** (claim 10). Test A3 should record whether the page appears *without* `setAccessibilitySupportEnabled(true)`. That is how a real user with an unlisted tool (Windows Voice Access, Dragon, Accessibility Insights) will meet it.
3. **The Chrome PDF viewer is an existing, shipping `<embed>`-with-children case** that NVDA and JAWS read. Chromium's role-mapping comment (lines 6802-6812 and 7353-7363) exists for exactly that case. It is a better reference than the PowerMapper media test, and a cheap baseline: test NVDA on a PDF in Chrome next to Erfana's page. (INFERRED as a method.)
4. **All accessibility and keyboard data are from Chromium 155.** The report says so once in section 2, but claims 3 and 8 are stated without it. The 160 build also exists in two patch levels in the cache (`160.0.8195.20` and `.45`). Electron 46 stable will likely ship a later 160 patch than the beta's `.20` (INFERRED from Electron's usual roll pattern). Section 6.5's re-run on the stable build covers this; the claims should name the version.
5. **Where Erfana's key router hooks in on 160.** K11 assumes `isComposing` arrives on the guest's `before-input-event`. The newest retest JSON (k3) shows keys on the host's event instead. That run is not valid, but a scripted check of which `webContents` gets `before-input-event` on the 160 build should run before K11. Every key rule, IME included, depends on it.
6. **`kSurfaceEmbed` was already on by default in Chromium 156 (Electron 45).** It does not change the plan, but the history in row 5 is incomplete.
7. **Select mode drops composing keys.** In pick mode the router drops keys while composing instead of passing them on. That is a deliberate rule, but K3/K4 pass bars should cover pick mode as its own case.

### Count

- Confirmed: 11 (claims 2, 3, 4, 6, 7, 8, 9, 13, 14, 15, 16; claim 5 confirmed as quoted but weak as risk evidence – counted under weak).
- Refuted in whole or in part: 3 (claims 1, 10, 12).
- Weak: 3 (claims 5, 11, 17).
