# 05 – Quality: keyboard, focus, IME, Windows, performance

> **Note (2026-12-20):** [PLAN.md](../PLAN.md) wins where this section differs from it. Rows that contradicted the owner decisions of 2026-12-19/20 are fixed in place and marked "(changed 2026-12-20: …)". **Screen-reader support is dropped from Erfana** (owner, 2026-12-20: "Completely drop the screen reader support from Erfana. We don't need it for our audience / users"): every VoiceOver, NVDA, Narrator, Orca and JAWS row, and every accessibility-tree row that served them, is removed below. Keyboard, focus and IME rows stay. Tasks Q1–Q15 map to PLAN stream M.

**Date:** 2026-12-19 · **Part of:** engine-switch plan (Surface Embed on an Erfana-built Electron) · **Status:** accepted plan, in progress.

**Tags.** MEASURED = checked in a file or by a command (source named). SOURCED = from a web page (URL named). INFERRED = my proposal or reasoning, not proven. Every estimate is an estimate (INFERRED). (changed 2026-12-20: person-day, agent-day and owner-hour estimates removed – no person-days, owner decision D-04.)

**Inputs.** `research/a11y-ime-windows.md` and `research/testing.md` (both with their challenge reviews – refuted claims are not used here), `decisions.md`, the corrected-facts list of this run, spec 025 NFR table, `docs/performance/browser-025-highlight.md`, `src/main/services/menuLayer/menuLayerSupport.ts`, `.local/browser-tab-direction/surface-embed-{macos,linux,erfana}-test.md`.

---

## 0. Review fixes applied (2026-12-19, binding over older text below)

From `review/completeness.md` (C), `review/feasibility.md` (F), `review/risk.md` (R). Overview: `../PLAN.md`.

| Fix | Finding | Change |
|---|---|---|
| Q-X1 | C-M2, F-M6 | **This section owns every pass bar**; `03` and `06` cite it. P1 reads: "frames off (> 1 device px) ≤ C0 on the same machine and day, at ≥ 60 Hz, and no single frame more than 2 device px off (D-15); valid capture ≥ 95 %". An absolute "0 frames" bar is withdrawn (today's native view itself is 13 of 329 off on X11 – MEASURED). (changed 2026-12-20: C0 baseline – PLAN stream M) |
| Q-X2 | C-M2, O7 | Linux: all Linux K rows (incl. K1, K5) are record-only (D-13). STOP rows apply to macOS and Windows. (changed 2026-12-20: A9 Orca removed – screen-reader support dropped) |
| Q-X3 | C-H7, F-H4 | Q8 (probe-app K0, fix 2 on 160) is part of the **early measurements** (PLAN A0) before any app work; it feeds the design and stops nothing. (changed 2026-12-20: D-04 no go/no-go; NVDA spot check and A3 removed) |
| Q-X4 | F-H3 | Owner time cut: the baseline on C0 and C2 (Q6/Q7) runs **once**; the release pass (Q13) re-runs only C1 manual rows plus baseline rows whose C1 result is worse. K1 per pass is sampled at 10 compositions × 3 fields × 3 IMEs on macOS and Windows (180, not 540). Q13 and `06` T20 are the **same** session (owner: this section). (changed 2026-12-20: C0/C2 baseline instead of C3) |
| Q-X5 | F-M10 | Q2: where full-rate capture fails, that OS uses the 240 fps phone method for P1–P4 automatically (PLAN M2). (changed 2026-12-20: no time-box go/no-go – D-04) |
| Q-X6 | C-L8 | One evidence tree: `docs/testing/engine-switch/<release-tag>/` (IME, Windows, security runs, perf raw JSON links). `docs/performance/` keeps the perf records it holds today. |
| Q-X7 | C-M4, R-M4 | Windows failing its STOP rows ships the same binary with the old engine as default (**C2**, internal switch), while E13 patches the cause (D-14). The **Windows soak** (PLAN M12, agent-driven daily-use script on the physical Windows box) replaces 7 days of owner use. (changed 2026-12-20: D-14, PLAN M12) |
| Q-X8 | C-H8 | Evidence must come from this candidate's series (§ 8.1) and the owner signs the per-OS result table (§ 8.7) – release evidence rows RG-8 and RG-19 in PLAN § 6. (changed 2026-12-20: PLAN RG-19 replaces the 8-week rule) |
| Q-X9 | F-M2 | R-W (Windows VM lane) gates only an OS that ships C1. |

---

## 1. Goal

Before the new engine ships on any OS, prove with measurements – on the exact binary that will ship, on physical machines – that the browser tab is **no worse than today** for:

1. (Removed: screen-reader users – support dropped 2026-12-20.)
2. people typing Japanese, Chinese and Korean (IME – input method editor, the tool that turns key presses into Asian characters),
3. Windows users (drawing, focus, DPI, menus over the page),
4. everyone, on smoothness (panel resize and drag), overlay lag (outline and menus over the page), memory and CPU.

The result is a **per-OS default**: each OS uses Surface Embed by default when its stop rows pass; an OS that fails ships the same binary on the old engine (C2) while the cause is patched – the release is not held (D-14, PLAN stream M). (changed 2026-12-20: no go/no-go – D-04)

---

## 2. Where we stand (re-checked)

| Topic | Fact | Tag |
|---|---|---|
| Real screen reader on the browser tab (removed from scope 2026-12-20: screen-reader support dropped) | Never run, on any engine, any OS. Today's engine has no screen-reader baseline either | MEASURED – a11y report claim 15 (grep of `docs/`, `specs/`, `.local/browser-tab-direction`, `e2e`) |
| Real IME on Surface Embed | Never run. Only a scripted composition on Linux arm64 Docker (Chromium 155) | MEASURED – `surface-embed-linux-test.md` check 12; macOS check 12 "NOT TESTED" |
| Surface Embed on Windows | Electron's own `webview.spec.ts` ran on our build on Windows x64: 129 passed, only with `ALLOW_TEST_FAILURES=1`. Those were Surface Embed runs (every `<webview>` in our build is Surface Embed). The G3 probe, gate attacks, Erfana itself and IME never ran on Windows | MEASURED – windows-x64 build report; a11y challenge claim 1 |
| Chromium version of all keyboard data so far | Chromium 155 (PR build). Our build is 160.0.8195.20; beta.6 is 160.0.8195.45 | MEASURED – result JSONs, build reports; SOURCED releases.electronjs.org |
| Windows "unavailable" container (removed from scope 2026-12-20: screen-reader support dropped) | The page container is `embeddedObject … restriction=disabled` (dumps on 155). Chromium 160's Windows code gives every embedded object MSAA `STATE_SYSTEM_UNAVAILABLE`, and UIA `IsEnabled=false` when `restriction=disabled`. Effect on screen readers no longer measured | MEASURED (dumps; `ax_platform_node_win.cc` @160.0.8195.20 lines 5580-5591, 8186-8212) |
| Upstream gaps still in 160 and 162 | `inert` not passed to the page; screen rects not re-sent after the element moves; focus hand-back (blur no-op) | MEASURED – cached Chromium files |
| Focus fix (fix 2) | Compiled and passed a scripted check on **Chromium 155 / Electron 46 nightly**, another app in front. Not measured on 160, not with real keys | MEASURED – `results-p-k4.json` |
| Key router hook point on 160 | Erfana's router hangs off the **guest's** `before-input-event`. The newest (invalid, locked-screen) retest logged keys on the host, none on the guest. Unsettled | MEASURED – `results-p-k3.json`; `routingState.ts:468-485` |
| Router during composition | Not "every key to the composition": pick mode returns `drop`, browse mode `page`, else `focused`; key releases and `mode === 'out'` skip the check | MEASURED – `routingState.ts:468-485` |
| Menu layer on Windows | Off by default (`menuLayerSupported` true only for darwin and linux). Under Surface Embed, Erfana menus are plain DOM over the page, so on Windows this is new behaviour | MEASURED – `menuLayerSupport.ts` |
| Resize smoothness evidence | Probe app: 0 of 38 (macOS, **30 Hz** monitor), 0 of 355 (X11), 0 of 566 (Wayland) – Linux was arm64 Docker, software drawing, Weston. Erfana's own spike: 3 of 24 resize steps 8 px off (placement went through main) | MEASURED – test reports; app-migration challenge row 10 |
| Today's baseline (stock 44.9.3) | Native view: 13 of 329 frames off (X11), 0 of 41 (macOS). Stock `<webview>`: 0 of 464 (X11), 17 of 39 (macOS). No stock Wayland run. The ADR's "today's native view" numbers came from the Surface Embed test build | MEASURED – corrected facts 11 |
| Screen-capture method used so far | `screencapture` samples about 8 frames a second; in-app `capturePage()` shows the app's own picture, not the screen | MEASURED – `surface-embed-macos-test.md` lines 71, 86 |
| Host-drawn overlay lag | Host DOM outlines trail 1-2 frames, up to 53 px on scroll; Erfana's Select band max 51 px – all on a 30 Hz virtual display | MEASURED – app-migration challenge row 8 |
| Select-outline patch (fix 4) | 0 of 1,103 frames off – Chromium 155, in-app captures, 30 Hz. Hover outline and bubble never measured. Fix 4 tests never run | MEASURED – decisions § 8 |
| Highlight latency (025-NFR-004) | p95 25.2-25.6 ms, Linux arm64 Docker, Electron 44.9.3, today's band. macOS not taken with the band | MEASURED – `docs/performance/browser-025-highlight.md` |
| Memory / CPU | No budget and no measurement for the browser tab on either engine. `app.getAppMetrics()` is already wrapped in `src/main/utils/processMemorySnapshot.ts` | MEASURED – grep |

(changed 2026-12-20: rows on Chrome's PDF viewer as a screen-reader reference, accessibility switch-on and the page container's accessible name are removed – screen-reader support dropped.)

**Wrong or stale in older material (do not reuse):** "no Surface Embed run on Windows" (wrong – see row 3); "IME candidate window will sit at the old spot after a move" (the TODO is about `SendScreenRects`; the IME path is likely not affected – needs K2 to settle); the ADR's "today's native view" resize numbers (they were from the test build).

---

## 3. Design

### 3.1 What runs where

| Config | Electron | Tab engine | Role in this section |
|---|---|---|---|
| **C1** – target | erfana-engine 46 | `webview` (Surface Embed) | Under test |
| **C0** – today | Stock 44 (what users have) | `view` (native) | "Today" for every "no worse than today" bar (changed 2026-12-20: C0 replaces C3 as baseline – PLAN stream M) |
| **C2** – same binary, old engine | erfana-engine 46 | `view` | Second baseline: splits "engine effect" (C1 vs C2) from "Electron 44 → 46 effect" (C2 vs C0); the Windows default if its rows fail (changed 2026-12-20: PLAN § 5) |

Dependency: C1 inside Erfana needs the `BrowserSurface` engine switch and the new page host (app-migration section). Until those land, only the probe app and the key-hook probe can run. There is no C3 baseline release any more (D-02). (changed 2026-12-20: D-02)

**Ship line.** The first release ships on erfana-engine 46 (D-01). The full pass runs as a **rehearsal** on the 46 series builds (beta.5 now, then the E2b test pre-releases) and as the **release pass** on the release candidate (PLAN E9). Beta evidence does not carry over (INFERRED; decisions § 4 "no beta Electron in a published release"). (changed 2026-12-20: D-01)

### 3.2 Machines (physical only for pass bars)

| ID | Machine | Used for | Known gaps |
|---|---|---|---|
| M-mac | Owner's Mac (Apple Silicon, macOS 27.2 – MEASURED in the highlight record) with the built-in Retina panel (120 Hz ProMotion – INFERRED, to record) and an external monitor | All macOS rows | The earlier test monitor ran at 30 Hz (on another Mac). A 60 Hz+ external screen must be confirmed (open item O3) |
| M-win | Windows x64 workstation (Intel Xeon), Windows 11 | All Windows rows | GPU not recorded; a second monitor at 150 % scaling not confirmed (open item O4) |
| M-lin | Owner's Linux x64 box (Fedora, Intel Core i7) | Linux rows, GNOME Wayland and X11 sessions, OS sandbox on | GPU not recorded |
| VMs / Docker / xvfb | Tart macOS VM, Hyper-V Windows VM, GitHub `ubuntu-latest` | **Relative checks only** (CI smoke). Never a pass bar for IME, frames or latency | – |

(changed 2026-12-20: machine detail beyond OS and CPU class removed for the public repo.)

Parallels Windows on the Mac is arm64; Erfana ships Windows x64. It does not count (INFERRED from decision 5).

### 3.3 Common rules for every run

1. **Engine identity first.** Every result file starts with an identity block: `process.versions`, the lock-file tag and zip SHA-256 of the binary, tab engine (`webview`/`view`), "Surface Embed `<embed>` present" (DOM probe of the `<webview>` shadow root), outline CDP command present (yes/no). A run whose identity does not match the expected config is void. Reason: our build's version text equals stock (MEASURED – G7). Depends on the engine-identity check owned by the testing/distribution section.
2. **Screen unlocked, Erfana in front.** Recorded in the result (`screenLocked`, `frontApp`). Earlier runs were void because of a locked screen or another app in front (MEASURED – `results-p-k3.json`, `results-p-k4.json`).
3. **Same day, same machine, all configs.** C1, C2 and C0 back to back.
4. **One fixture page** (new, `e2e/fixtures/quality/ime-keys.html`, served locally): a text field, a `<textarea>`, a `contenteditable` box, a `<select>`, a button, a link, a text field at the right edge, a video. A second fixture for frames: a page that paints a frame-counter strip and an edge marker every frame (§ 3.6). (changed 2026-12-20: screen-reader fixture elements – headings, landmark, table, alt-text image, counted list – removed)
5. **Evidence files.** Each run writes `results/<YYYY-MM-DD>/<os>-<config>-<row>.json` (raw data) plus one short Markdown note per session, under `docs/testing/engine-switch/` (IME, Windows) and `docs/performance/` (perf) for the release pass, as the highlight record does today. Manual rows add a screen recording (macOS: QuickTime; Windows: Xbox Game Bar or OBS; Linux: GNOME recorder or OBS).
6. **Agent prepares, records and scores; the owner presses keys** only where a real IME is needed (PLAN M9). (changed 2026-12-20: screen-reader sessions removed)

### 3.4 Screen readers – how measured

(changed 2026-12-20: removed – screen-reader support dropped from Erfana. VoiceOver, NVDA, Narrator, Orca, JAWS and the UIA/IAccessible2 tree dumps are no longer measured.)

### 3.5 IME – how measured

Fixed input, so no native speaker is needed: Japanese romaji `nihongo` + Space + Enter → 日本語; Pinyin `zhongwen` + `1` → 中文; Korean 2-set `gksrmf` → 한글. Ten compositions per target field (text field, `<textarea>`, `contenteditable`), per IME, per OS.

- IMEs: macOS Japanese (Romaji), Pinyin – Simplified, Korean 2-Set; Windows Microsoft IME (Japanese), Microsoft Pinyin, Microsoft Korean IME; Linux GNOME Wayland ibus (mozc, libpinyin, hangul) and X11 fcitx5 (mozc).
- The page fixture logs every `compositionstart/update/end`, `input` and `keydown` (with `isComposing`) to a JSON the agent collects through CDP. Erfana's main logs `before-input-event` per webContents during the session (debug flag), to settle the router hook point.
- Candidate-window place: screenshot at each composition; the agent reads the caret rect from the page (`getSelection().getRangeAt(0).getBoundingClientRect()`), turns it into screen pixels with the window bounds and scale, and measures the distance to the candidate window's top-left on the screenshot.

### 3.6 Smoothness and overlay lag – how measured (new tool)

The old method (8 screenshots a second, or in-app captures) cannot prove 60 Hz. New tool (INFERRED design, to build in task Q5):

1. **Markers.** Erfana's host paints a 1-px coloured edge line and a binary frame-counter strip in the panel's corner every animation frame. The frames fixture page paints its own counter strip and a coloured line along its right and bottom edges. The outline under test is a known colour.
2. **Full-rate screen capture** at the display's refresh rate: macOS `ffmpeg -f avfoundation` (ScreenCaptureKit), Windows `ffmpeg` with the `ddagrab` (Desktop Duplication) source, Linux X11 `ffmpeg -f x11grab`, GNOME Wayland via PipeWire (`gpu-screen-recorder` or OBS). Tool choice per OS is INFERRED and gets validated first.
3. **Capture validity check.** A run counts only if the host counter shows ≥ 95 % of display frames present in the capture (no capture-side drops). Otherwise the run is void, not a pass.
4. **Analyzer** (`scripts/quality/frame-gap.mjs`, new): per captured frame, finds the panel edge line and the page edge line; "off" = more than 1 device pixel apart. For the outline, "off" = outline more than 1 device pixel from the element's edge (element marked with a known colour line by the fixture). Output: frames off, max offset, frames behind (from the counters).
5. **Cross-check once per OS**: a 240 fps phone slow-motion video of the same drag (owner holds the phone), scored by eye on 20 sampled frames. This guards against the capture tool itself hiding a lag.
6. **Driving the drag**: real OS pointer moves (CGEvent on macOS, `SendInput` on Windows, `ydotool`/`xdotool` on Linux) over the dockview sash, 300-900 px over 5 s; plus a scripted dockview group move and a tab drag between groups.

### 3.7 Memory and CPU – how measured

- `app.getAppMetrics()` (already wrapped in `processMemorySnapshot.ts`) every second: per process type, `workingSetSize`, `privateBytes` where the OS gives it, `percentCPUUsage`. SOURCED: https://www.electronjs.org/docs/latest/api/app#appgetappmetrics.
- Cross-check with the OS: Activity Monitor "Memory" column export on macOS (via `footprint`/`vmmap --summary` for the main and GPU processes – INFERRED), Process Explorer private bytes on Windows, `smem` on Linux.
- Scenarios (each 3 runs, median reported): S1 one tab, static fixture, 2 min idle; S2 10 tabs (5 static, 3 news-like heavy pages from a local mirror, 1 video, 1 animation), 5 min idle, then tab-cycle each tab twice; S3 scroll a long page for 60 s; S4 panel resize loop 60 s. (changed 2026-12-20: S5 "accessibility on" removed – screen-reader support dropped)
- Same scenarios on C1, C2 and C0. C1 vs C2 isolates the engine; C2 vs C0 isolates the Electron line. (changed 2026-12-20: C0 replaces C3)

---

## 4. Measurement rows and pass bars

**Bar type.** **"No worse than C0 on the same machine and day"**, plus a small absolute floor where one exists in the spec (025-NFR-004/005/010/011). A row marked **STOP** blocks that OS from using Surface Embed by default (it ships C2 instead – D-14); it does not hold the release. Rows not marked STOP are recorded and triaged. (changed 2026-12-20: C0 baseline; STOP means per-OS default, not a release stop – D-04, D-14)

### 4.1 Keyboard, focus and visual accessibility (A)

(changed 2026-12-20: rows A1–A11, A14 and A15 are removed – they measured screen readers, accessibility trees, the page-region name, the live region and the cost of accessibility on, and screen-reader support is dropped. The keyboard, focus and forced-colours rows stay.)

| # | Measurement | OS | Tool / script | Evidence file | Pass bar | Who | Stop |
|---|---|---|---|---|---|---|---|
| A12 | Focus follows | all 3 | OS focused-element reader (AX / UIA / AT-SPI) while Tab walks host → page → host and after Erfana focuses its find bar by script | `<os>-<cfg>-A12.json` | OS focus on the expected element at every step, 20 of 20 | Agent | **STOP** |
| A13 | Forced colours / high contrast | Windows | Contrast theme on, Select mode on, screenshot | `win-<cfg>-A13.png` | Outline uses the system highlight colour, no fill (as today, `pickAppSetup.ts:117`) | Agent | – |
| A16 | Toolbar keyboard reach (025-NFR-008) | all 3 | Existing e2e on C1 | Playwright report | 100 % of toolbar controls by Tab, focus visible | Agent (CI) | – |

### 4.2 IME and keyboard (K)

Pick mode is a separate case for K3 and K4 (the router drops composing keys there – MEASURED `routingState.ts`).

| # | Measurement | OS | Tool / script | Evidence file | Pass bar | Who | Stop |
|---|---|---|---|---|---|---|---|
| K0 | Key hook point on the ship build | all 3 | `scripts/quality/key-hook-probe.mjs` (new): log `before-input-event` on host and guest webContents for real OS keys | `<os>-K0.json` | Recorded fact: which webContents sees page keys, and whether `isComposing` arrives. If the guest sees no keys, the router design must change **before** K1-K11 run | Agent (owner unlocks) | Design input for K-rows |
| K1 | Commit text | all 3, all IMEs of § 3.5 | Fixture JSON log | `<os>-<cfg>-K1-<ime>.json` | 30 of 30 commits exact per IME; 0 characters in any Erfana field; 0 stray Latin letters | Owner types, agent scores | **STOP** (JA, ZH-Hans, KO) |
| K2 | Candidate-window place | all 3 | Screenshot + caret rect (§ 3.5) at rest, after a panel drag, after a split move, at 150 % (Windows), at Phone scale | `<os>-<cfg>-K2.json` + shots | Top-left within 1 line height (≈ 24 px at 100 %) of the caret in every case; ≥ C0 (changed 2026-12-20: C0 baseline) | Owner + agent | **STOP** |
| K3 | Esc / Enter during composition (browse and pick mode) | all 3 | Fixture log + Erfana action log | `<os>-<cfg>-K3.json` | Esc cancels the composition only (no find-bar close, no Select exit, no fullscreen exit) 10 of 10; Enter commits and submits nothing 10 of 10 | Owner | – |
| K4 | Browser keys mid-composition | all 3 | Same | `<os>-<cfg>-K4.json` | Ctrl/Cmd+F, L, E mid-composition: 0 Erfana actions (025-FR-014) | Owner | – |
| K5 | Focus hand-back with an IME | all 3 | Same | `<os>-<cfg>-K5.json` | After a commit in the page, Ctrl/Cmd+F then IME typing lands in the find field; page gets 0 characters – 10 of 10 | Owner | **STOP** |
| K6 | Polish (Programmers), AltGr, dead keys | all 3 | Same | `<os>-<cfg>-K6.json` | ą ć ę ł ń ó ś ź ż and `´`+`e` → é correct 100 % in page and address bar; 0 browser keys fired by AltGr on Windows | Owner | – |
| K7 | Windows emoji panel (Win+.) and clipboard history (Win+V) | Windows | Same | `win-<cfg>-K7.md` | Both insert into the page field | Owner | – |
| K8 | Real-key focus walk | all 3 | OS key injection (CGEvent / `SendInput` / `ydotool`) | `<os>-<cfg>-K8.json` | Click into page, type, Tab 10 each way, Cmd/Ctrl+F: find bar gets the next text, page 0 | Agent | – |
| K9 | Modal key guard (`inert` gap) | all 3 | Same injection with an Erfana dialog open | `<os>-<cfg>-K9.json` | 0 characters reach the page | Agent | **STOP** |
| K10 | Scripted composition smoke | all 3 + Linux CI | CDP `Input.imeSetComposition` + `insertText` | Playwright report | Reaches the page field | Agent (CI) | – |
| K11 | `isComposing` seen by the router | all 3 | Debug log during K1 | `<os>-<cfg>-K11.json` | Every keydown during composition carries `isComposing: true` or `key: 'Process'` at the hook point found by K0 | Agent records | – |

### 4.3 Windows platform (W)

| # | Measurement | Tool / script | Evidence file | Pass bar | Who | Stop |
|---|---|---|---|---|---|---|
| W1 | G3 probe (12 checks) + fix 2 check (8b) + gate attack suite on Windows x64 | Probe app; gate suite rebuilt in the Erfana repo (security section) | `win-W1.json` | Same results as macOS and Linux; any difference named and explained | Agent | **STOP** |
| W2 | Erfana menu, toast, find bar over a live animating page (new on Windows – menu layer off there) | e2e + full-rate capture (§ 3.6) | `win-W2.json` + capture | Drawn over the live page, no still picture; 0 frames where the menu is missing or behind the page; clicks land on the menu, 0 reach the page | Agent | **STOP** |
| W3 | Focus: Alt+Tab away and back, minimise/restore, two Erfana windows, two `<webview>`s | OS key injection + focus reader | `win-W3.json` | Focus returns to the element that had it, 10 of 10 per case; page gets 0 keys meant for the host | Agent | **STOP** |
| W4 | DPI: window moved 100 % ↔ 150 %; scale changed while running | Owner moves; agent screenshots and clicks 4 targets | `win-W4.json` + shots | Page sharp (no upscale blur, judged on a 4× crop), clicks land 4 of 4, `<select>` pop-up and IME candidate placed right (K2 bar) | Owner + agent | **STOP** |
| W5 | Video in page (DirectComposition overlay path) | Full-rate capture during scroll and panel moves | `win-W5.json` | Video stays inside the page box in every frame; no black or detached rectangle | Agent records, owner reviews | – |
| W6 | File drop into a page upload field; drag a link out | Owner | `win-W6.md` | Drop delivers the file; drag-out matches C0 (changed 2026-12-20: C0 baseline) | Owner | – |
| W7 | Sandbox and integrity | Process Explorer | `win-W7.png` | Page renderer at Untrusted/Low integrity, sandboxed; main window sandboxed (Electron default – MEASURED) | Agent | – |
| W8 | Defender and SmartScreen on a clean install of the packaged Erfana | Owner | `win-W8.md` | Installs and starts; no DLL quarantined | Owner | – |
| W9 | GPU loss / driver reset | `dxcap -forcetdr` or device disable/enable (INFERRED tool) | `win-W9.md` | Page redraws within 5 s; no white or frozen page area; no crash | Agent | – |

### 4.4 Performance (P) – all OSes, physical screens only

| # | Measurement | Tool / script | Evidence file | Pass bar | Stop |
|---|---|---|---|---|---|
| P1 | Panel resize (sash drag 5 s) | § 3.6 tool | `docs/performance/engine-resize-<os>.raw.json` | Frames off (> 1 device px) ≤ C0 on the same machine and day at ≥ 60 Hz, and no frame more than 2 device px off (D-15); valid capture ≥ 95 % (§ 0 Q-X1) (changed 2026-12-20: C0 baseline) | **STOP** |
| P2 | Dockview group move and tab drag between groups | § 3.6 tool | `engine-drag-<os>.raw.json` | Page visible again at its new place within 2 frames of the drop; no blank or stale frame beyond that; page state kept (no reload, scroll kept) | **STOP** |
| P3 | Tab switch (hide/show via ancestor `display:none`) | Fixture counter + timing | `engine-tabswitch-<os>.raw.json` | First page frame within 100 ms of the switch (p95); page state kept 10 of 10 | **STOP** |
| P4 | Select outline lag (patch, G5) on idle and busy page, four scroll kinds (wheel, keyboard, scrollbar drag, page-script scroll) | § 3.6 tool | `engine-outline-<os>.raw.json` | ≥ 99 % of moving frames within 1 px. If fix 4 is absent (fallback in-page mark), same bar on the fallback | **STOP** (whichever drawing ships) |
| P5 | Hover outline lag | Same | `engine-hover-<os>.raw.json` | Recorded (never measured before); the first release keeps the bubble host-drawn (secondary default) | – |
| P6 | Host-drawn overlays over the page (menu, bubble, find bar) during scroll | Same | `engine-overlay-<os>.raw.json` | ≤ C0's lag; no frame where a menu is drawn under the page (changed 2026-12-20: C0 baseline) | – |
| P7 | 025-NFR-004 highlight latency | existing `e2e/browser-pick-highlight.bench.ts` adapted to C1 | `docs/performance/browser-025-highlight-<os>-<engine>.raw.json` | p95 ≤ 50 ms (absolute) | **STOP** |
| P8 | 025-NFR-005 confirm → menu, Explain → terminal | existing `browser-pick-send.bench.ts` | `browser-025-send-<os>-<engine>.raw.json` | Menu ≤ 500 ms, Explain ≤ 2 s (p95) | **STOP** |
| P9 | Memory, 10 tabs (S2) | § 3.7 | `engine-memory-<os>.raw.json` | Recorded: C1 vs C2 and C0 (median of 3); over +10 % becomes a fix task, not a stop (D-31, PLAN M5) (changed 2026-12-20) | – |
| P10 | CPU idle and scroll (S1-S3) | § 3.7 | `engine-cpu-<os>.raw.json` | Idle: C1 ≤ C0 + 20 % relative; scroll: same (changed 2026-12-20: C0 baseline) | – |
| P11 | Cold start, packaged | 025-NFR-010 method | `engine-coldstart-<os>.raw.json` | ≤ 150 ms growth vs previous release (median of 10) | – |

---

## 5. Tasks

(changed 2026-12-20: the estimate column – agent-days and owner-hours – is removed; no person-days, owner decision D-04. Task IDs map to PLAN stream M.)

| ID | Task | Depends on |
|---|---|---|
| Q1 | Build the two fixture pages (IME/keys and frames) and the result-file schema with the identity block (PLAN M1) | – |
| Q2 | Validate the full-rate capture per OS: one 60 s capture with the counter strip, count dropped frames; pick the tool per OS (§ 3.6 step 2); phone method where it fails (PLAN M2) | Q1; owner confirms monitors (O3, O4) |
| Q3 | Write the frame analyzer `scripts/quality/frame-gap.mjs` with unit tests on recorded sample captures (PLAN M3) | Q2 |
| Q4 | Write the focus scripts and OS key/pointer injection helpers (PLAN M4) (changed 2026-12-20: accessibility-tree walkers removed) | Q1 |
| Q5 | Memory/CPU harness on `processMemorySnapshot.ts` + scenario runner (S1-S4) (PLAN M5) | Q1 |
| Q6 | **Baseline on C0 and C2**, all three machines: A12, K8-K10, P1-P3, P6-P11 scripted (PLAN M6) (changed 2026-12-20: C0/C2 baseline, screen-reader rows removed) | Q2-Q5; E2 |
| Q7 | **Baseline manual session on C0/C2**: K1-K7, once (PLAN M6) (changed 2026-12-20: screen-reader rows removed) | Q6 |
| Q8 | **Early measurement on the probe app, our 46 build** (no Erfana needed): K0, W1 (needs the rebuilt gate suite), W5, W9 – part of PLAN A0 (changed 2026-12-20: accessibility-tree rows removed) | Q4; security section's gate suite for W1 |
| Q9 | **Rehearsal in Erfana on C1 (46 build)**: all scripted rows (A12, A13, A16, K8-K11, W2-W3, W7, P1-P11) (PLAN M8) (changed 2026-12-20) | Engine switch + new page host (app-migration); engine-identity check + fetch script (testing/distribution); Q6 |
| Q10 | **Rehearsal manual session on C1** (K1-K7, W4, W6, W8) (PLAN M9) (changed 2026-12-20) | Q9 |
| Q11 | Triage and fix loop: Erfana bugs go to stream A, Chromium/Electron bugs to PLAN E13; re-run only the failed rows after each fix | Q9, Q10 |
| Q12 | Put the scriptable subset into the gates: A16, K10 on Linux CI every PR; K0, K8-K9, W1-W3 and P1-P4 as an extension of build gate G3 on every own build (PLAN M10) (changed 2026-12-20) | Q9; build-pipeline section's gate layout |
| Q13 | **Release pass on the release candidate** (erfana-engine 46, PLAN E9): all rows of § 4 on C1, with C0/C2 baseline rows re-run only where C1 is worse (PLAN M11) (changed 2026-12-20: D-01, C0/C2) | Release candidate (build section); Q12 |
| Q14 | Per-OS result table: one table per OS, every STOP row with its evidence file, signed off by the owner; decides the per-OS default (C1 or C2) (changed 2026-12-20: no go/no-go – D-04) | Q13 |
| Q15 | Re-run triggers wired: full set on every line hop and on any change to fix 2, the key guard, the outline patch or the page host; scripted subset on every own build | Q12 |
| Q16 | **Windows soak** (PLAN M12): agent-driven daily-use script on the physical Windows box (changed 2026-12-20: replaces 7 days of owner use) | Release candidate |

(changed 2026-12-20: totals removed – D-04.)

**Order.** Q1 → Q2-Q5 in parallel → Q6/Q7 (baseline first: no "no worse than today" bar works without it) → Q8 (can start as soon as Q4 is done, before Erfana runs on Surface Embed) → Q9/Q10 → Q11 → Q12 → Q13/Q14 → Q16. Q8 is the cheapest early signal on the key hook point; run it first among the C1 work.

---

## 6. Dependencies

| Needed from | What | Blocks |
|---|---|---|
| App-migration section | `BrowserSurface` engine switch; new page host sized in the renderer (not through main) | Q9-Q13 |
| Testing / distribution section | Fetch script with pinned hash; engine-identity check; `ELECTRON_OVERRIDE_DIST_PATH` or `executablePath` launch path; Playwright smoke on Electron 46 | Q9, Q12, Q13 |
| Security section | Gate and attack suite rebuilt in the Erfana repo; main-side key guard (L10) | W1, K9 |
| Build section | Release candidate on erfana-engine 46 (stable tag), all three platforms | Q13 |
| Owner question 1 (ship line) | Answered: erfana-engine 46 (changed 2026-12-20: D-01) | Q13 |
| Owner question 2 (move to newest 44.x now) | Answered: no; the C0 baseline is today's stock 44.9.3 (changed 2026-12-20: D-02) | Q6, Q7 |
| Owner question 12 (per-OS switch) | Answered: a Windows-only failure ships Windows on C2 (D-14) (changed 2026-12-20) | Q14 decision rule |
| Owner time | Short IME confirmation sessions at unlocked desktops (PLAN § 8) (changed 2026-12-20: owner-hour estimate removed) | Q2, Q7, Q10, Q13 |

---

## 7. Risks and mitigations

| Risk | Tag | Mitigation |
|---|---|---|
| Removed: Windows screen readers hear the page area as "unavailable" (changed 2026-12-20: screen-reader support dropped) | – | – |
| Guest `before-input-event` gets no keys on 160, breaking the router and all IME/Esc rules | MEASURED hint (invalid run) | K0 gates every K-row; if confirmed, the router moves to the host-side hook before K-rows run |
| Capture tool drops frames and hides lag (or invents it) | INFERRED | Capture validity check (≥ 95 % frames), 240 fps phone cross-check once per OS |
| No 60 Hz+ external monitor or no 150 % Windows monitor available | INFERRED (not recorded) | Use the Mac's built-in panel (record its rate); Windows: set one monitor to 150 % and the other to 100 %, or change scale while running |
| Beta-line evidence treated as release evidence | INFERRED | Identity block makes the build explicit; Q13 re-runs everything on the release candidate |
| Removed: today's engine weak for screen readers (changed 2026-12-20: screen-reader support dropped) | – | – |
| Tab switch or group move detaches the plugin and the page loses state | MEASURED (dockview `display:none` and detach); effect in Erfana unmeasured | P2/P3 cover it; the page host design choice (`visibility` vs re-arm) is driven by these rows (changed 2026-12-20: accessibility-tree part removed) |
| Fixes 1, 2, 4, 5 behave differently on 160 than on 155 | MEASURED gap | Q8/Q9 run on 160; the fix-2 rows (K5, A12) and outline row (P4) are STOP rows |
| Owner time is the bottleneck | INFERRED | Agent pre-stages everything, sessions are scripted and short; manual rows run only on the baseline, the rehearsal and the release pass, scripted rows on every build (changed 2026-12-20: owner-hour estimate removed) |
| An agent at the desktop can be refused OS permissions (Accessibility, Screen Recording) | MEASURED (earlier `osascript` refusal) | Owner grants permissions once at Q2; recorded in the session note |
| Fix 4 dropped on a security release changes P4 | INFERRED (decisions § 8: fix 4 droppable) | P4 bar applies to whichever drawing ships; both paths measured in Q13 |

---

## 8. Acceptance criteria (measurable)

An OS uses Surface Embed by default when **all** of these hold for that OS, on the release candidate, with identity verified; otherwise it ships C2 (D-14) (changed 2026-12-20: per-OS default, no go/no-go):

1. Every STOP row of § 4 for that OS passes its bar, with an evidence file at the named path, from this candidate's series (PLAN RG-19). (changed 2026-12-20: replaces "within the last 8 weeks")
2. Every evidence file carries an identity block that matches the release's lock file (tag and SHA-256) and says `screenLocked: false` and Erfana in front.
3. Every "no worse than C0" row has a C0 (and C2) result from the same machine and the same or previous day. (changed 2026-12-20: C0 baseline)
4. Each frame measurement has capture validity ≥ 95 % and, once per OS, a phone cross-check that agrees (0 frames off in the phone sample when the tool says 0).
5. Rows A16 and K10 are green in Linux CI on every PR, and the G3-extension rows (Q12) are green on the own build of the release. (changed 2026-12-20: A11 removed)
6. Non-STOP rows have a result recorded; each failure has an issue with an owner task (fix, accept, or defer).
7. The owner signs the per-OS result table (Q14).

Windows-specific: W1-W4 pass, and the Windows soak (Q16) has 0 crashes and 0 open stop-row failures. If they fail while macOS passes, macOS ships on Surface Embed and Windows ships the same binary on the old engine (C2) while E13 patches the cause (D-14). (changed 2026-12-20: A6/A7 removed; D-14 decided)

---

## 9. Open items

| # | Open item | Default used in this plan |
|---|---|---|
| O1 | Bar type: "no worse than today" or absolute? | Decided: no worse than C0, plus spec absolute floors (changed 2026-12-20: PLAN stream M) |
| O2 | Removed: JAWS (changed 2026-12-20: screen-reader support dropped) | – |
| O3 | Which Mac screen is the reference for frame and latency budgets; is a 60 Hz+ external monitor available? | Mac built-in panel, refresh rate recorded |
| O4 | Does the Windows box have a second monitor that can run at 150 %? Which GPU? | Change scaling at run time if not |
| O5 | Memory: closed – recorded; over +10 % becomes a fix task (D-31) (changed 2026-12-20) | – |
| O6 | IME scope: closed – Japanese, Chinese (Simplified), Korean (D-33) (changed 2026-12-20) | – |
| O7 | Linux IME rows: closed – record-only (D-13); Linux Orca removed (changed 2026-12-20) | – |
| O8 | Owner time: closed – short confirmation sessions; agents automate the rest (D-34) (changed 2026-12-20) | – |
| O9 | Per-OS switch if Windows fails: closed – Windows ships C2 (D-14) (changed 2026-12-20) | – |
| O10 | Ship line: closed – erfana-engine 46 (D-01) (changed 2026-12-20) | – |
| O11 | Capture tool per OS not yet validated (ffmpeg avfoundation / ddagrab / PipeWire) | Validate in Q2 |
| O12 | Bubble drawn host-side or by the patch in the first release | Host-drawn (secondary default) – P5 record-only |
