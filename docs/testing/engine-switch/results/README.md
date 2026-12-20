<!-- SPDX-License-Identifier: GPL-3.0-only -->
<!-- SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o. -->

# Engine-switch quality results

Result files of the measurement rows in [05-quality-a11y-ime.md § 4](../../../engine/plan/05-quality-a11y-ime.md#4-measurement-rows-and-pass-bars), one folder per day (`<YYYY-MM-DD>/<os>-<config>-<row>.json`, plan § 3.3 rule 5). Memory and CPU rows are in [`docs/performance/engine-memory.md`](../../../performance/engine-memory.md). Every file follows [`scripts/quality/result-schema.mjs`](../../../../scripts/quality/result-schema.mjs) and starts with an identity block; check a folder with `node scripts/quality/validate-results.mjs <files>`.

## Tools (engine PLAN M1, M4, M5)

| Part | Path |
|---|---|
| Fixture pages | [`e2e/fixtures/quality/`](../../../../e2e/fixtures/quality/README.md) |
| Result schema and its check | `scripts/quality/result-schema.mjs`, `scripts/quality/validate-results.mjs` |
| Real OS keys, clicks and the OS focus reader (macOS) | `scripts/quality/inject/` – `macos-input.swift` (CGEvent, Accessibility API) behind `index.mjs` |
| Rows K0, K8, K9 | `e2e/quality/k0-key-hook.bench.ts`, `k8-focus-walk.bench.ts`, `k9-modal-guard.bench.ts` |
| Memory and CPU (P9, P10) | `e2e/quality/p9-memory.bench.ts`, `scripts/quality/metrics-summary.mjs`, `scripts/quality/summarise-metrics.mjs` |

Run a real-input row on an unlocked Mac, with the Accessibility permission granted to the terminal that runs it:

```sh
npm run build:e2e
ERFANA_E2E_BENCH=1 ERFANA_QUALITY_INPUT=1 ERFANA_QUALITY_OUT=docs/testing/engine-switch/results/<date> \
  npx playwright test --project=bench e2e/quality/k0-key-hook.bench.ts e2e/quality/k8-focus-walk.bench.ts e2e/quality/k9-modal-guard.bench.ts
```

Keys go only to Erfana's own process (`CGEventPostToPid`). A click moves the real pointer – macOS drops mouse events posted to one process (measured) – so the helper refuses it unless Erfana is the frontmost app and owns the topmost window at that point, and it puts the pointer back afterwards. On a locked screen the runs stop at the start (`needsOsFocus`).

## 2026-12-20 – macOS, C0 (tool check)

The first run of the tools, on today's engine (stock Electron 44.9.3, native page view), Apple M5 Pro, macOS 27.2, Erfana in front, screen unlocked. It checks that the scripts produce K0, K8 and K9 unattended; it is **not** the M6 baseline, which also needs C2 and a short confirmation by the owner. The code was this branch before it was committed, so each file's `app.commit` names its base, `53147e6d`.

| Row | File | Result |
|---|---|---|
| K0 – key hook point | [`mac-K0.json`](2026-12-20/mac-K0.json) | Recorded: with the page field focused by a real click, 20 real keys → `before-input-event` on the page's `webContents` 20/20, on Erfana's window 0/20; page keydowns 20/20 (all trusted); Erfana DOM keydowns 0 |
| K8 – real-key focus walk | [`mac-C0-K8.json`](2026-12-20/mac-C0-K8.json) | **Pass**: Cmd+F opened the find bar, which got `xyz`; the page got 0 input events. Tab 10 times each way stayed inside the page (it wraps from the last control to the first), and the OS's focused element matched the page's on 20 of 20 steps |
| K9 – modal key guard | [`mac-C0-K9.json`](2026-12-20/mac-C0-K9.json) | **Pass**: with Settings open, 0 of 6 typed characters reached the page – both right after it opened and after a real click on the page field's spot |

Found while building the tools, each measured:

- **Key press timing.** With key-down and key-up posted back to back, 4 of 60 keys never reached the page (3 runs of K0: 1, 0 and 3 lost; in the run that lost 3, main's `before-input-event` saw only 17 of 20). With a 20 ms hold between them, 0 of 60 were lost (3 runs).
- **Clicks posted to one process are dropped.** A click sent with `CGEventPostToPid` did not focus the page field in 3 of 3 runs; where pointer-downs were counted it reached neither the page (2 runs) nor Erfana's window (1 run, with the window number set on the event) – hence the guarded real-pointer click above. With it, the click focused the page field every time (K0 3 runs, K8 3 runs with 2 clicks each, K9 1 run).
- **The OS focus reader needs Chromium's accessibility tree on.** Asking from outside (`AXManualAccessibility`) left Erfana with no focused element (`AXError` −25212 on 20 of 20 reads); `app.setAccessibilitySupportEnabled(true)` in the run made all 20 readable. K8 records `accessibilityOn: true`. Screen-reader support stays dropped – this turns the tree on only inside the test run.

Not run: C1 and C2 (the own engine does not run on this Mac yet); Windows (its input helper and runs are built on the Windows host); Linux (K rows are record-only and have no helper); rows W1–W3 (Windows only).
