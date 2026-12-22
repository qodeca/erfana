<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
-->

# Engine switch: memory and CPU (P9, P10) – macOS C0 baseline, Windows C1 vs C0

- **What:** rows P9 (memory, 10 browser tabs) and P10 (CPU idle, scroll, resize) of [05-quality-a11y-ime.md § 4.4](../engine/plan/05-quality-a11y-ime.md#44-performance-p--all-oses-physical-screens-only), measured as § 3.7 describes – engine PLAN step M5.
- **Bar:** none for P9 – memory is recorded; more than **+10 %** over C0 becomes a fix task, not a stop (D-31, PLAN M5). P10: idle CPU of C1 at most C0 + 20 % (relative).
- **Result, Windows (2026-12-22): C1 vs C0 recorded in the Hyper-V VM** – [§ Windows x64](#windows-x64--c1-vs-c0-in-the-hyper-v-vm). P9 (S2) memory +9.4 %, under the +10 % line; S4 memory +13.3 % (a fix task under D-31); CPU over the P10 bar in S2 and S3. VM numbers are relative only.
- **Result, macOS: C0 recorded; C1 not measured.** C0 is today's stock Electron 44.9.3 with the native page view. C1 (Erfana's own engine 46 with Surface Embed) cannot run on this Mac yet, so the C1 slot below is empty and no comparison exists. C2 is not measured either.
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

## Windows x64 – C1 vs C0 in the Hyper-V VM

- **Date:** 2026-12-22. **Code:** `develop` at `96e57036`, built in the VM with `npm run build:e2e`. Each record's `app.commit` is `null`: the VM gets the files without the `.git` folder ([e2e-windows-vm.md § How a run works](../testing/e2e-windows-vm.md#how-a-run-works)).
- **Set-ups:** C1 = Erfana's own engine `v46.0.0-beta.6-erfana.1` (Electron 46.0.0-beta.6, Chromium 160.0.8195.45; sha256 `732c486c…` – the identity block in every record) with the `<webview>` page host, `surfaceEmbedPresent: true`. C0 = stock Electron 44.9.3 (Chromium 152.0.7977.167) with the native page view. C1 and C0 differ in the Electron line as well as the page engine; C2 (the own engine on the native view) is not measured.
- **Where:** the Hyper-V VM (`npm run test:e2e:windows-vm`), Windows 11 Enterprise Evaluation 10.0.26300, 32 virtual CPUs and 40 GB of the host's Intel Xeon W-2295. The guest draws in software, so plan § 4.4's "physical screens only" is not met: these numbers compare C1 with C0 on the same VM and day, not absolute figures.
- **Run:** per scenario, `ERFANA_E2E_BENCH=1 ERFANA_QUALITY_CONFIG=<C1|C0> ERFANA_QUALITY_SCENARIO=<S> ERFANA_QUALITY_OUT='test-results\quality' npm run test:e2e:windows-vm -- --project=bench e2e/quality/p9-memory.bench.ts`, with `ERFANA_ENGINE=own ERFANA_BROWSER_ENGINE=webview` for C1; then `node scripts/quality/summarise-metrics.mjs --out docs/performance/engine-memory-windows.raw.json <the 24 files>`. All 24 files pass `validate-results.mjs`. **Raw data:** [`engine-memory-windows.raw.json`](engine-memory-windows.raw.json).
- **CPU unit:** on Windows too, Electron's `percentCPUUsage` is a share of all cores: the OS cross-check (`Get-Process` `TotalProcessorTime` of the same processes over the idle window) gave the same figure in all 12 idle runs, for example 18.3 % of one core = 0.6 % of 32.

Median of 3 runs, each a fresh app launch. Working set: the sum over every Erfana process (`app.getAppMetrics()`); "pages": the browser tabs' page processes only.

| Scenario | Row | Working set C0 / C1 (MB) | Δ memory | Pages C0 / C1 (MB) | CPU C0 / C1 (% of all cores) | Δ CPU | Verdict (`summarise-metrics.mjs`) |
|---|---|---|---|---|---|---|---|
| S1 – 1 static tab, idle | P10 | 423.4 / 440.2 | +4.0 % | 40.8 / 42.1 | 0.1 / 0.1 | 0 % | none |
| **S2 – 10 tabs, idle** | **P9** | **834.8 / 913.3** | **+9.4 %** | 470.8 / 517 | 0.6 / 1.1 | +83 % | memory under +10 %; **P10 CPU bar failed** |
| S3 – heavy page, wheel scrolling 60 s | P10 | 661.8 / 688.7 | +4.1 % | 129.8 / 124.4 | 1.1 / 1.7 | +55 % | **P10 CPU bar failed** |
| S4 – animation page, window resized 60 s | P10 | 646.4 / 732.4 | **+13.3 %** | 76.3 / 80.8 | 4.2 / 5.0 | +19 % | **memory over +10 %: fix task (D-31)** |

Per run (steady phase: S1 and S2 idle without the first minute; S3 scroll; S4 resize; OS check = `Get-Process` working set of the same processes at the end vs the app metrics at that moment):

| Run | Working set median (MB) | Max (MB) | Pages (MB) | CPU mean (%) | CPU max (%) | OS check: CPU (% of all cores) | OS check: working set at end vs app metrics (MB) |
|---|---|---|---|---|---|---|---|
| S1 C0 r1 | 407.1 | 526.5 | 40.8 | 0.1 | 0.3 | 0.1 | 317.3 / 320.5 |
| S1 C0 r2 | 423.4 | 540.3 | 40.3 | 0.1 | 0.4 | 0.1 | 333.6 / 335.6 |
| S1 C0 r3 | 424.8 | 544.3 | 41.4 | 0.1 | 1.3 | 0.1 | 327.7 / 329.9 |
| S1 C1 r1 | 440.2 | 565 | 41.2 | 0.1 | 0.3 | 0.1 | 336.6 / 340.6 |
| S1 C1 r2 | 421 | 540.6 | 43.1 | 0.1 | 0.4 | 0.1 | 327.7 / 332.9 |
| S1 C1 r3 | 440.9 | 565.1 | 42.1 | 0.1 | 0.3 | 0.1 | 346.4 / 349 |
| S2 C0 r1 | 580.1 | 1246.4 | 289.5 | 0.6 | 0.9 | 0.6 | 439.5 / 438.2 |
| S2 C0 r2 | 852.1 | 1601.5 | 484.8 | 0.6 | 0.9 | 0.6 | 459.8 / 458.8 |
| S2 C0 r3 | 834.8 | 1582.5 | 470.8 | 0.6 | 0.9 | 0.6 | 462 / 461.4 |
| S2 C1 r1 | 731.8 | 1562.4 | 425 | 1.1 | 1.4 | 1.1 | 500.6 / 502 |
| S2 C1 r2 | 913.3 | 1651.8 | 517 | 1.1 | 1.7 | 1.1 | 534.2 / 536 |
| S2 C1 r3 | 921.7 | 1680 | 519.2 | 1.1 | 1.5 | 1.1 | 533.4 / 535.9 |
| S3 C0 r1 | 682.7 | 788.4 | 129.8 | 1.1 | 1.4 | – | 551.9 / 556.7 |
| S3 C0 r2 | 661.8 | 793.8 | 132.6 | 1.1 | 1.6 | – | 539.8 / 544 |
| S3 C0 r3 | 658.1 | 788.1 | 129.5 | 1.1 | 1.6 | – | 536.3 / 542.2 |
| S3 C1 r1 | 713.4 | 855 | 125.2 | 1.7 | 2.2 | – | 541.7 / 547.6 |
| S3 C1 r2 | 688.7 | 832.1 | 124.2 | 1.7 | 2.3 | – | 572.9 / 576.8 |
| S3 C1 r3 | 678.6 | 846.4 | 124.4 | 1.7 | 2.5 | – | 553.4 / 559.4 |
| S4 C0 r1 | 643.1 | 784 | 75.9 | 4.1 | 4.8 | – | 505.8 / 510.2 |
| S4 C0 r2 | 646.4 | 783.7 | 76.3 | 4.2 | 5.1 | – | 519.7 / 526.8 |
| S4 C0 r3 | 653.1 | 784.8 | 76.7 | 4.2 | 4.6 | – | 527.1 / 541.1 |
| S4 C1 r1 | 703 | 846.6 | 81.7 | 5 | 5.5 | – | 579.3 / 589.6 |
| S4 C1 r2 | 750 | 886.4 | 80.8 | 5.1 | 5.6 | – | 625.5 / 629.2 |
| S4 C1 r3 | 732.4 | 887.1 | 79.3 | 5 | 5.5 | – | 626.7 / 630.5 |

S2 by process type (idle, median of the three runs' medians, MB): C0 Browser 125, GPU 99, Tab 756, Utility 75; C1 Browser 121, GPU 137, Tab 782, Utility 84. The GPU process is the largest relative difference (+39 %).

Read with care:

- **The working set moves.** Windows trims working sets: in every S2 run the idle median sits far under the loading phase (for example 1914 MB while loading, 580 MB idle in S2 C0 r1), and the first S2 run of each set-up is lower than the other two (C0 580 vs 852 and 835; C1 732 vs 913 and 922). The medians above take the middle run, so one low first run does not decide them, but the spread is large. Electron's `privateBytes` (Windows only) would be steadier; the harness does not record it yet.
- **An earlier run disagrees on S2.** The PR #637 smoke run (one S2 set, same VM, 2026-12-21) recorded C0 853 MB vs C1 591 MB. Today C1 is higher in all three runs. Treat the S2 sign as not settled until a physical-screen run (PLAN M6) or `privateBytes` decides it.
- **CPU.** The idle CPU of C1 is higher in every S2 run (1.1 % vs 0.6 % of all cores, the OS check agrees) – the first Windows P10 finding to follow up, with S3's scroll (1.7 % vs 1.1 %).

## Re-run, and the C1 comparison

```sh
npm run build:e2e
ERFANA_E2E_BENCH=1 ERFANA_QUALITY_SCENARIO=S2 npx playwright test --project=bench e2e/quality/p9-memory.bench.ts   # also S1, S3, S4
node scripts/quality/summarise-metrics.mjs --out docs/performance/engine-memory-macos.raw.json .local/quality/results/<date>/mac-*-P9-*.json .local/quality/results/<date>/mac-*-P10-*.json
```

Set `ERFANA_QUALITY_CONFIG=C1` (or `C2`) on a machine that runs the own engine; the identity block makes a run on the wrong engine `void`. With C0 and C1 runs from the same machine and day in one record, `summarise-metrics.mjs` fills `comparisons` and marks memory over +10 % as `fix task (D-31)`.

## Not measured

- **C1 on macOS and Linux; C2 on any OS.** The own engine did not run on the Mac when the macOS baseline was recorded; Windows C1 is above.
- **Linux**, and **Windows on a physical screen.** On Windows the OS cross-check is `Get-Process` (working set and CPU time of the same processes), not plan § 3.7's Process Explorer private bytes. Linux's `smem` check is not built.
- `privateBytes`: Electron gives it only on Windows; not in these records.
