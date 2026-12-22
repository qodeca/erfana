<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
-->

# Engine switch: memory and CPU (P9, P10) on macOS

- **What:** rows P9 (memory, 10 browser tabs) and P10 (CPU idle, scroll, resize) of [05-quality-a11y-ime.md § 4.4](../engine/plan/05-quality-a11y-ime.md#44-performance-p--all-oses-physical-screens-only), measured as § 3.7 describes – engine PLAN step M5.
- **Bar:** none for P9 – memory is recorded; more than **+10 %** over C0 becomes a fix task, not a stop (D-31, PLAN M5). P10: idle CPU of C1 at most C0 + 20 % (relative).
- **Result (2026-12-22, macOS VM): C1 memory is within +2 % of C0 in all four scenarios (P9, 10 tabs: −1.4 %), so no memory fix task. Idle CPU (P10) passes. Scroll CPU (S3) is +63 % – over the +20 % bar, recorded as a P10 fix task – with a wide C0 spread (2.1–4.3 %).** See [C1 vs C0 in the macOS VM](#2026-12-22--c1-vs-c0-in-the-macos-vm). C2 is not measured.
- **2026-12-20 (the Mac's own screen):** C0 only; the table under [Results](#results). C1 did not run on the Mac then.
- **Date:** 2026-12-20. **Code:** `feature/m1-m4-m5` on `53147e6d` (develop) plus this branch's harness, before it was committed; built with `npm run build:e2e`.
- **Harness:** [`e2e/quality/p9-memory.bench.ts`](../../e2e/quality/p9-memory.bench.ts) (scenarios, sampler), [`scripts/quality/metrics-summary.mjs`](../../scripts/quality/metrics-summary.mjs) (medians, the +10 % comparison), pages in [`e2e/fixtures/quality/`](../../e2e/fixtures/quality/README.md). **Raw data:** [`engine-memory-macos.raw.json`](engine-memory-macos.raw.json) – every run whole, with every one-second sample.

## Results

Median of 3 runs, each a fresh app launch. Working set is the sum over every Erfana process (`app.getAppMetrics()`); "pages" is the browser tabs' page processes only. CPU is in Electron's unit, **percent of all 18 cores** (100 % = every core busy); one fully busy core would read 5.6 %.

| Scenario | Row | Working set, C0 (MB) | Pages, C0 (MB) | CPU mean, C0 (% of all cores) | C1 | C1 vs C0 |
|---|---|---|---|---|---|---|
| S1 – 1 static tab, idle | P10 | 801 | 96.5 | 0.2 | not measured | – |
| **S2 – 10 tabs, idle** | **P9** | **1886** | **1121.2** | **1.6** | not measured | – |
| S3 – heavy page, wheel scrolling 60 s | P10 | 873 | 148.9 | 1.3 | not measured | – |
| S4 – animation page, window resized 60 s | P10 | 846.6 | 101.2 | 1.4 | not measured | – |

Per run (steady phase: S1 and S2 idle without its first minute; S3 scroll; S4 resize):

| Run | Working set median (MB) | Max (MB) | Pages (MB) | CPU mean (%) | CPU max (%) | OS check: CPU (% of all cores) | OS check: RSS at end vs app metrics (MB) | Load avg 1 min |
|---|---|---|---|---|---|---|---|---|
| S2 r1 | 1816.3 | 1822.1 | 1051.5 | 1.9 | 2.4 | 1.9 | 1827.4 / 1827.6 | 2 |
| S2 r2 | 1938.8 | 1980.9 | 1123.3 | 1.6 | 4.1 | 1.6 | 1958.2 / 1959.3 | 4.4 |
| S2 r3 | 1886 | 1900.8 | 1121.2 | 0.9 | 1.9 | 0.9 | 1903.9 / 1904.2 | 8 |
| S1 r1 | 813.4 | 818 | 98.2 | 0.1 | 0.5 | 0.1 | 813.8 / 813.7 | 7 |
| S1 r2 | 799.9 | 800.3 | 96.5 | 0.2 | 0.4 | 0.2 | 800.3 / 800.3 | 6.2 |
| S1 r3 | 801 | 801.7 | 96.4 | 0.2 | 0.5 | 0.2 | 801.2 / 801.5 | 3.8 |
| S3 r1 | 881.5 | 915.3 | 149 | 1.4 | 2.1 | – | 877.3 / 877.4 | 3.4 |
| S3 r2 | 873 | 909 | 148.9 | 1.3 | 2 | – | 869 / 868.7 | 3.4 |
| S3 r3 | 871.2 | 907.5 | 148.7 | 1 | 1.9 | – | 867.3 / 866.9 | 5 |
| S4 r1 | 857.3 | 869.6 | 101.2 | 1.5 | 1.9 | – | 847.4 / 847.2 | 3 |
| S4 r2 | 846.6 | 860.4 | 101.2 | 1.4 | 1.8 | – | 837.4 / 837.1 | 4.5 |
| S4 r3 | 845.7 | 861.8 | 101.1 | 1.4 | 2 | – | 841.7 / 841.6 | 3.2 |

S2 by process type (idle, median, MB): Browser 231–235, GPU 114–122, renderers ("Tab": Erfana's own window plus the 10 pages) 1327–1435, Utility 145–146. In S2 the video tab still played at the end of every run (`data-video-state` `playing`), and the tab cycle showed all 10 tabs twice. Cycling tabs did not raise memory: the cycle-phase median stayed within 1 % of the idle median in every run.

## 2026-12-22 – C1 vs C0 in the macOS VM

C0 (stock Electron 44.9.3, native page view) and C1 (own engine `v46.0.0-beta.6-erfana.2`, Electron 46.0.0-beta.6 / Chromium 160.0.8195.45, `<webview>` page host with Surface Embed present) measured the same day, one after the other, in the Tart VM (`npm run test:e2e:macos-vm`): Apple M5 Pro (Virtual), **6 cores**, 16 GB, macOS 26.6.2 guest. Median of 3 runs each, every run a fresh app launch; same harness and phases as below. CPU is percent of all **6** cores (one busy core = 16.7 %), so VM CPU figures are not comparable with the 18-core host table below – compare C1 with C0 inside this table only. **Raw data:** [`engine-memory-macos-vm.raw.json`](engine-memory-macos-vm.raw.json) (24 runs, every sample; `comparisons` filled by `summarise-metrics.mjs`).

| Scenario | Row | Working set C0 → C1 (MB) | Δ | Pages C0 → C1 (MB) | CPU mean C0 → C1 (% of 6 cores) | Δ CPU | Verdict |
|---|---|---|---|---|---|---|---|
| S1 – 1 static tab, idle | P10 | 789.1 → 803.9 | +1.9 % | 95.9 → 93.9 | 0.8 → 0.8 | 0 % | pass |
| **S2 – 10 tabs, idle** | **P9** | **1860.9 → 1834.6** | **−1.4 %** | **1107.8 → 1068** | **6 → 5.5** | **−8.3 %** | **recorded, under +10 %** |
| S3 – heavy page, wheel scrolling 60 s | P10 | 850.1 → 863.7 | +1.6 % | 143.9 → 134.9 | 2.7 → 4.4 | **+63 %** | **over the +20 % bar – fix task** |
| S4 – animation page, window resized 60 s | P10 | 837 → 849.8 | +1.5 % | 101.2 → 95.7 | 5.1 → 5 | −2 % | pass |

Per run (steady phase; CPU mean / max in % of 6 cores):

| Run | C0 working set (MB) | C0 CPU | C1 working set (MB) | C1 CPU |
|---|---|---|---|---|
| S1 r1 / r2 / r3 | 789.5 / 789.1 / 784.4 | 0.8 / 0.8 / 0.7 | 813.6 / 803.9 / 800.8 | 0.8 / 0.8 / 0.7 |
| S2 r1 / r2 / r3 | 1860.9 / 1857.7 / 1869.2 | 5.7 / 6.1 / 6 | 1837.6 / 1832.8 / 1834.6 | 4.9 / 5.5 / 5.8 |
| S3 r1 / r2 / r3 | 866.5 / 848.7 / 850.1 | 2.1 / 2.7 / 4.3 | 873 / 863.7 / 863 | 4.4 / 4.3 / 4.4 |
| S4 r1 / r2 / r3 | 850.4 / 832.2 / 837 | 5 / 5.1 / 5.1 | 854.9 / 849.8 / 848.5 | 5 / 5 / 5 |

- S2 by process type (idle median, MB), C0 → C1: Browser 222–226 → 236, GPU 109–122 → 109–114, renderers ("Tab") 1378–1387 → 1342–1344, Utility 141–143 → 146.
- OS cross-checks held in every run: `ps -o rss` at the end within 1 MB of the app metrics; idle CPU from `ps -o time` equal to Electron's figure within 0.1 % (S1, S2).
- **S3 scroll CPU.** C1 is steady at 4.3–4.4 %; C0 spread from 2.1 % to 4.3 %, and C0's third run alone equals C1. The VM's 1-minute load was 1.2–7.1 during the runs (other agents shared the host). A re-run on the Mac's own screen (M6) should confirm or clear it before a fix is designed.
- **Not counted:** the first C0 S1 batch – its run 3 timed out waiting for the static page ("static page ready", 15 s) and its run 1 file did not come back from the VM; C0 S1 was run again (3 of 3 recorded), and only that batch is in the raw file.
- **Re-run:** `ERFANA_ENGINE=own ERFANA_E2E_BENCH=1 ERFANA_QUALITY_CONFIG=C1 ERFANA_QUALITY_SCENARIO=S2 npm run test:e2e:macos-vm -- --project=bench e2e/quality/p9-memory.bench.ts` (C0: leave out `ERFANA_ENGINE` and set `ERFANA_QUALITY_CONFIG=C0`); the files come back in `.local/e2e-macos-vm/.local/quality/results/<date>/`.

## Machine

| | |
|---|---|
| Host | Apple M5 Pro, 18 cores, 64 GB, macOS 27.2 |
| Electron | 44.9.3 (Chromium 152.0.7977.167), stock – identity block in every run |
| Page engine | native view (`view`), as C0 requires |
| Display | the Mac's own screen; Erfana in front, screen unlocked at the start of every run (recorded) |
| Load | other agents shared the machine: 1-minute load average 2–8 at the end of the runs (per run above). Not an idle machine – compare C1 against C0 measured on the same day under similar load |

## Method

1. A fresh app launch (`appWithTestProject` and the browser fixture servers, the `quality.test` site) opens each tab with **New browser tab** and types the page address into the address bar, waiting until each page reports ready: S2's ten pages are 5 × `static.html`, 3 × `heavy.html` (news-like: 400 cards, vector thumbnails, a 20 000-row script model, a ticker that changes the page every second), `video.html` (a decoded WebM video made in the page, looping) and `frames.html` (painting every frame).
2. A sampler calls `app.getAppMetrics()` in main once a second – the same source as the app's own `processMemorySnapshot.ts` – and keeps, per sample, the total working set, the total CPU, both per process type, and the working set of the tabs' page processes (`webContents.getOSProcessId()` of each tab).
3. Phases: **S1, S2** idle 120 s and 300 s; the idle figures leave out the first 60 s (the tail of loading). **S2** then shows each editor tab in turn, twice, 2 s each. **S3** settles 20 s, then sends a mouse-wheel step (main-side `sendInputEvent`) every 20 ms for 60 s, turning at the page's ends. **S4** settles 20 s, then makes the window 200 px narrower and wider every 250 ms for 60 s – it stands in for the plan's sash drag, which needs the real-pointer drag of M4 on a dockview sash.
4. **OS cross-checks.** CPU: over the measured idle window, the change in `ps -o time` (CPU seconds the OS charged to the same processes) divided by the wall time; it agreed with Electron's figure to 0.1 % in all 6 idle runs once both are in the same unit. Memory: `ps -o rss` of the same processes at the end, within 1.1 MB of the app metrics in every run.
5. **CPU unit, measured.** Electron's `percentCPUUsage` is a share of the whole machine on macOS, not of one core: in S2 run 1, `ps` showed 33.4 % of one core where Electron reported 1.9 %, and 33.4 / 18 cores = 1.9. A short 20 s smoke run before the record did not agree as closely (1.7 % against 24.2 % / 18 = 1.3 %); the full 240 s windows agree.

## Re-run, and the C1 comparison

```sh
npm run build:e2e
ERFANA_E2E_BENCH=1 ERFANA_QUALITY_SCENARIO=S2 npx playwright test --project=bench e2e/quality/p9-memory.bench.ts   # also S1, S3, S4
node scripts/quality/summarise-metrics.mjs --out docs/performance/engine-memory-macos.raw.json .local/quality/results/<date>/mac-*-P9-*.json .local/quality/results/<date>/mac-*-P10-*.json
```

Set `ERFANA_QUALITY_CONFIG=C1` (or `C2`) on a machine that runs the own engine; the identity block makes a run on the wrong engine `void`. With C0 and C1 runs from the same machine and day in one record, `summarise-metrics.mjs` fills `comparisons` and marks memory over +10 % as `fix task (D-31)`.

## Not measured

- **C2** on any OS; **C1** on the Mac's own screen (the 2026-12-22 C1 record is in the VM).
- **Windows and Linux.** Plan § 3.7's OS cross-check on Windows (Process Explorer private bytes) and Linux (`smem`) is not built; the harness reads `ps` on macOS and Linux only. Not run on Linux.
- `privateBytes`: Electron gives it only on Windows; not in these records.
