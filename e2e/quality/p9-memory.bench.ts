// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Rows P9 (memory, 10 tabs) and P10 (CPU idle, scroll, resize) – the memory
 * and CPU harness of engine PLAN M5 (`docs/engine/plan/05-quality-a11y-ime.md`
 * § 3.7, task Q5). Records numbers; asserts only that a run was valid.
 *
 * Every second it samples `app.getAppMetrics()` – the source the app's own
 * `processMemorySnapshot.ts` reads – per process: working set and CPU %, and
 * which processes are the browser tabs' pages. At the end it cross-checks the
 * total against the OS (`ps -o rss`; on Windows the processes' working set). Scenarios (one fresh app per run):
 *
 * | Scenario | Row | What runs |
 * |---|---|---|
 * | S1 | P10 | 1 static tab, idle {@link IDLE_SECONDS}.S1 s |
 * | S2 | P9 | 10 tabs – 5 static, 3 news-like heavy, 1 video, 1 animation – idle {@link IDLE_SECONDS}.S2 s, then each tab shown twice in turn |
 * | S3 | P10 | 1 heavy tab, settle, then mouse-wheel scrolling for {@link ACTIVE_SECONDS} s |
 * | S4 | P10 | 1 animation tab, settle, then the window resized back and forth for {@link ACTIVE_SECONDS} s (stands in for the sash drag) |
 *
 * ```sh
 * npm run build:e2e
 * ERFANA_E2E_BENCH=1 ERFANA_QUALITY_SCENARIO=S2 npx playwright test --project=bench e2e/quality/p9-memory.bench.ts
 * node scripts/quality/summarise-metrics.mjs --out docs/performance/engine-memory-macos.raw.json .local/quality/results/<date>/mac-C0-P9-*.json
 * ```
 *
 * `ERFANA_QUALITY_RUNS` (default 3) runs per scenario; `ERFANA_QUALITY_CONFIG`
 * names the configuration (default C0); `ERFANA_QUALITY_IDLE_S` shortens the
 * idle phase for a smoke run (the record then says so).
 */
import { execFileSync } from 'node:child_process'
import * as os from 'node:os'
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from '../fixtures/browserHarness'
import { machine } from '../utils/bench-stats'
import { BrowserTabUiPage } from '../pages/browser-tab-ui.page'
import { BrowserTabPage } from '../pages/browser-tab.page'
import { identityProblems } from '../../scripts/quality/result-schema.mjs'
import { phaseByType, phaseFigures, type MetricsSample } from '../../scripts/quality/metrics-summary.mjs'
import { QUALITY_APP_ENV, collectIdentity, voidVerdict, writeQualityResult } from './qualityRun'

// The page host of the configuration under test (C1 <webview>, C2 native view).
test.use({ appEnv: QUALITY_APP_ENV })

type Scenario = 'S1' | 'S2' | 'S3' | 'S4'

const SCENARIO = parseScenario(process.env.ERFANA_QUALITY_SCENARIO)
const RUNS = Number(process.env.ERFANA_QUALITY_RUNS ?? 3)
/** Plan § 3.7: S1 2 min idle, S2 5 min idle. */
const IDLE_SECONDS: Record<'S1' | 'S2', number> = { S1: 120, S2: 300 }
const IDLE_OVERRIDE = process.env.ERFANA_QUALITY_IDLE_S === undefined ? null : Number(process.env.ERFANA_QUALITY_IDLE_S)
/** Plan § 3.7: S3 and S4 run 60 s. */
const ACTIVE_SECONDS = 60
const SETTLE_SECONDS = 20
/** Idle CPU and memory are read after the idle phase's first minute (the tail of loading). */
const IDLE_SKIP_SECONDS = 60
const SAMPLE_MS = 1_000
/** How long each tab stays shown in the S2 tab cycle. */
const CYCLE_DWELL_MS = 2_000
const CYCLE_ROUNDS = 2

function parseScenario(raw: string | undefined): Scenario {
  const value = raw ?? 'S2'
  if (value === 'S1' || value === 'S2' || value === 'S3' || value === 'S4') return value
  throw new Error(`ERFANA_QUALITY_SCENARIO must be S1–S4, not ${value}`)
}

function delay(ms: number): Promise<void> {
  // KNOWN_WAIT: a memory/CPU scenario is defined by time (plan § 3.7: "5 min
  // idle", "60 s scroll"); the sampler and the phases wait on the clock by design.
  return new Promise((resolve) => setTimeout(resolve, ms))
}

interface PageSpec {
  path: string
  kind: 'static' | 'heavy' | 'video' | 'animation'
}

const PAGES: Record<Scenario, PageSpec[]> = {
  S1: [{ path: '/static.html?n=1', kind: 'static' }],
  S2: [
    ...[1, 2, 3, 4, 5].map((n): PageSpec => ({ path: `/static.html?n=${n}`, kind: 'static' })),
    ...[1, 2, 3].map((seed): PageSpec => ({ path: `/heavy.html?seed=${seed}`, kind: 'heavy' })),
    { path: '/video.html', kind: 'video' },
    { path: '/frames.html', kind: 'animation' }
  ],
  S3: [{ path: '/heavy.html?seed=1', kind: 'heavy' }],
  S4: [{ path: '/frames.html', kind: 'animation' }]
}

const READY: Record<PageSpec['kind'], string> = {
  static: "document.documentElement.dataset.qualityReady === 'true'",
  heavy: 'Number(document.documentElement.dataset.heavyReady) > 0',
  video: "document.documentElement.dataset.videoState === 'playing'",
  animation: 'window.__quality.frames() > 10'
}

/** Samples `app.getAppMetrics()` every {@link SAMPLE_MS} into phase-tagged samples. */
class Sampler {
  readonly samples: MetricsSample[] = []
  phase = 'load'
  private readonly started = Date.now()
  private stopped = false
  private loop: Promise<void> | null = null
  lastProcesses: Array<{ type: string; pid: number; name: string | null; workingSetMb: number; page: boolean }> = []

  constructor(
    private readonly app: ElectronApplication,
    private readonly pageIds: () => number[]
  ) {}

  start(): void {
    this.loop = (async () => {
      while (!this.stopped) {
        const began = Date.now()
        await this.sample()
        await delay(Math.max(0, SAMPLE_MS - (Date.now() - began)))
      }
    })()
  }

  async stop(): Promise<void> {
    this.stopped = true
    await this.loop
  }

  private async sample(): Promise<void> {
    const read = await this.app.evaluate(({ app, webContents }, ids) => ({
      metrics: app.getAppMetrics().map((m) => ({
        type: m.type,
        pid: m.pid,
        name: m.serviceName ?? m.name ?? null,
        workingSetKb: m.memory.workingSetSize,
        cpuPercent: m.cpu.percentCPUUsage
      })),
      pagePids: ids.map((id) => webContents.fromId(id)?.getOSProcessId() ?? -1)
    }), this.pageIds())
    const pagePids = new Set(read.pagePids)
    const byType: MetricsSample['byType'] = {}
    let workingSetKb = 0
    let cpuPercent = 0
    let pagesWorkingSetKb = 0
    for (const m of read.metrics) {
      const entry = (byType[m.type] ??= { workingSetKb: 0, cpuPercent: 0 })
      entry.workingSetKb += m.workingSetKb
      entry.cpuPercent += m.cpuPercent
      workingSetKb += m.workingSetKb
      cpuPercent += m.cpuPercent
      if (pagePids.has(m.pid)) pagesWorkingSetKb += m.workingSetKb
    }
    this.samples.push({ t: Date.now() - this.started, phase: this.phase, workingSetKb, cpuPercent, byType, pagesWorkingSetKb })
    this.lastProcesses = read.metrics.map((m) => ({
      type: m.type,
      pid: m.pid,
      name: m.name,
      workingSetMb: Math.round(m.workingSetKb / 102.4) / 10,
      page: pagePids.has(m.pid)
    }))
  }
}

/**
 * Windows' own figures for `pids`, from one Windows PowerShell `Get-Process`: the working set (what
 * `getAppMetrics` reports as `workingSetSize`) and the CPU time charged so far. Gone processes are skipped.
 */
function windowsProcessTotals(pids: number[]): { workingSetKb: number; cpuSeconds: number } | null {
  try {
    const script = `$w = 0; $c = 0.0; foreach ($p in (Get-Process -Id ${pids.map(Number).join(',')} -ErrorAction SilentlyContinue)) { $w += $p.WorkingSet64; $c += $p.TotalProcessorTime.TotalSeconds }; "$w $c"`
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim()
    const [bytes, seconds] = out.split(/\s+/).map(Number)
    if (!Number.isFinite(bytes) || !Number.isFinite(seconds) || bytes <= 0) return null
    return { workingSetKb: bytes / 1024, cpuSeconds: seconds }
  } catch {
    return null
  }
}

/** The OS's own resident size of the same processes (macOS and Linux `ps`; the working set on Windows). */
function osRssMb(pids: number[]): number | null {
  if (pids.length === 0) return null
  if (process.platform === 'win32') {
    const totals = windowsProcessTotals(pids)
    return totals === null ? null : Math.round(totals.workingSetKb / 102.4) / 10
  }
  try {
    const out = execFileSync('ps', ['-o', 'rss=', '-p', pids.join(',')], { encoding: 'utf8' })
    const kb = out.split('\n').map((line) => Number(line.trim())).filter((n) => Number.isFinite(n) && n > 0)
    return Math.round(kb.reduce((a, b) => a + b, 0) / 102.4) / 10
  } catch {
    return null
  }
}

/**
 * Total CPU seconds the OS has charged to `pids` (`ps -o time=`, which reads
 * `[[dd-]hh:]mm:ss.ss`; on Windows `Get-Process` TotalProcessorTime). The difference over
 * a phase, divided by its wall time, checks `percentCPUUsage`.
 */
function osCpuSeconds(pids: number[]): number | null {
  if (pids.length === 0) return null
  if (process.platform === 'win32') return windowsProcessTotals(pids)?.cpuSeconds ?? null
  try {
    const out = execFileSync('ps', ['-o', 'time=', '-p', pids.join(',')], { encoding: 'utf8' })
    let total = 0
    for (const line of out.split('\n').map((l) => l.trim()).filter(Boolean)) {
      const [days, clock] = line.includes('-') ? [Number(line.split('-')[0]), line.split('-')[1]] : [0, line]
      const parts = clock.split(':').map(Number)
      total += days * 86_400 + parts.reduce((acc, part) => acc * 60 + part, 0)
    }
    return total
  } catch {
    return null
  }
}

/** The OS figure in both units: one core = 100 %, and the share of all cores (Electron's unit). */
function osCpuPercents(before: number | null, after: number | null, wallMs: number): { percentOfOneCore: number | null; percentOfAllCores: number | null } {
  if (before === null || after === null || wallMs <= 0) return { percentOfOneCore: null, percentOfAllCores: null }
  const oneCore = ((after - before) / (wallMs / 1000)) * 100
  return { percentOfOneCore: Math.round(oneCore * 10) / 10, percentOfAllCores: Math.round((oneCore / os.cpus().length) * 10) / 10 }
}

async function openTabs(ui: BrowserTabUiPage, tabs: BrowserTabPage, urlOf: (p: string) => string, specs: PageSpec[]): Promise<string[]> {
  const ids: string[] = []
  for (const spec of specs) {
    const panel = await ui.openWithButton()
    const url = urlOf(spec.path)
    await panel.load(url)
    const tabId = await panel.tabId()
    const page = tabs.page(tabId)
    await page.waitForLoaded(url)
    await page.waitFor(READY[spec.kind], `${spec.kind} page ready`)
    ids.push(tabId)
  }
  return ids
}

/** S2: show each editor tab in turn, {@link CYCLE_ROUNDS} times; returns the tab ids in the order shown. */
async function cycleTabs(ui: BrowserTabUiPage, count: number): Promise<string[]> {
  const shown: string[] = []
  for (let round = 0; round < CYCLE_ROUNDS; round++) {
    for (let i = 0; i < count; i++) {
      await ui.editorTabFor(i).click()
      const panel = ui.visiblePanel()
      await panel.waitForAttached(true)
      shown.push(await panel.tabId())
      await delay(CYCLE_DWELL_MS)
    }
  }
  return shown
}

async function scrollFor(tabs: BrowserTabPage, tabId: string, seconds: number): Promise<number> {
  const page = tabs.page(tabId)
  const until = Date.now() + seconds * 1000
  let wheels = 0
  let direction = 1
  while (Date.now() < until) {
    await page.wheel(300, 300, 120 * direction)
    wheels += 1
    if (wheels % 50 === 0) {
      const atEnd = await page.eval<boolean>(
        direction > 0 ? 'innerHeight + scrollY >= document.documentElement.scrollHeight - 2' : 'scrollY <= 0'
      )
      if (atEnd) direction = -direction
    }
    await delay(20)
  }
  return wheels
}

async function resizeFor(app: ElectronApplication, seconds: number): Promise<number> {
  const until = Date.now() + seconds * 1000
  let steps = 0
  while (Date.now() < until) {
    const delta = steps % 2 === 0 ? -200 : 200
    await app.evaluate(({ BrowserWindow }, d) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible())
      if (win === undefined) throw new Error('no visible window')
      const [w, h] = win.getContentSize()
      win.setContentSize(w + d, h)
    }, delta)
    steps += 1
    await delay(250)
  }
  return steps
}

for (let run = 1; run <= RUNS; run++) {
  test(`${SCENARIO === 'S2' ? 'P9' : 'P10'} – memory and CPU, scenario ${SCENARIO}, run ${run}`, async ({ appWithTestProject: app, windowWithTestProject: window, browserServers }) => {
    test.setTimeout(20 * 60_000)
    const startedAt = new Date().toISOString()
    const ui = new BrowserTabUiPage(app, window)
    const tabs = new BrowserTabPage(app, window)
    let guestIds: number[] = []
    const sampler = new Sampler(app, () => guestIds)
    sampler.start()
    const extra: Record<string, unknown> = {}
    let identity
    try {
      const specs = PAGES[SCENARIO]
      const tabIds = await openTabs(ui, tabs, (p) => browserServers.sites.quality.url(p), specs)
      const hookTabs = await tabs.tabs()
      guestIds = tabIds.map((id) => {
        const hook = hookTabs.find((t) => t.tabId === id)
        if (hook === undefined) throw new Error(`main holds no ${id}`)
        return hook.webContentsId
      })
      identity = await collectIdentity(app, window)

      if (SCENARIO === 'S1' || SCENARIO === 'S2') {
        sampler.phase = 'idle'
        // The OS cross-check covers the same window as the idle figures: after the skipped first minute.
        const idleMs = (IDLE_OVERRIDE ?? IDLE_SECONDS[SCENARIO]) * 1000
        const skipMs = idleMs > IDLE_SKIP_SECONDS * 1000 ? IDLE_SKIP_SECONDS * 1000 : 0
        await delay(skipMs)
        const pids = sampler.lastProcesses.map((p) => p.pid)
        const cpuBefore = osCpuSeconds(pids)
        const wallBefore = Date.now()
        await delay(idleMs - skipMs)
        const cpuAfter = osCpuSeconds(pids)
        extra.osCpuCrossCheck = {
          method: process.platform === 'win32'
            ? 'Get-Process TotalProcessorTime (cumulative CPU) of the idle-start pids, over the measured idle window'
            : 'ps -o time (cumulative CPU) of the idle-start pids, over the measured idle window',
          pids: pids.length,
          ...osCpuPercents(cpuBefore, cpuAfter, Date.now() - wallBefore)
        }
      } else {
        sampler.phase = 'settle'
        await delay(SETTLE_SECONDS * 1000)
      }
      if (SCENARIO === 'S2') {
        sampler.phase = 'cycle'
        const shown = await cycleTabs(ui, tabIds.length)
        extra.cycleShown = shown
        expect(new Set(shown).size, 'the cycle showed every tab').toBe(tabIds.length)
      } else if (SCENARIO === 'S3') {
        sampler.phase = 'scroll'
        extra.wheelEvents = await scrollFor(tabs, tabIds[0], ACTIVE_SECONDS)
      } else if (SCENARIO === 'S4') {
        sampler.phase = 'resize'
        extra.resizeSteps = await resizeFor(app, ACTIVE_SECONDS)
      }
      if (SCENARIO === 'S2') {
        const videoTab = tabIds[specs.findIndex((s) => s.kind === 'video')]
        extra.videoStateAtEnd = await tabs.page(videoTab).eval<string>('document.documentElement.dataset.videoState')
      }
      extra.tabs = specs.map((s, i) => ({ ...s, tabId: tabIds[i] }))
    } finally {
      await sampler.stop()
    }

    const samples = sampler.samples
    const idleSeconds = SCENARIO === 'S1' || SCENARIO === 'S2' ? IDLE_OVERRIDE ?? IDLE_SECONDS[SCENARIO] : null
    const phases = {
      load: phaseFigures(samples, 'load'),
      idle: phaseFigures(samples, 'idle', { skipSeconds: idleSeconds !== null && idleSeconds > IDLE_SKIP_SECONDS ? IDLE_SKIP_SECONDS : 0 }),
      settle: phaseFigures(samples, 'settle'),
      cycle: phaseFigures(samples, 'cycle'),
      scroll: phaseFigures(samples, 'scroll'),
      resize: phaseFigures(samples, 'resize')
    }
    const steadyPhase = { S1: 'idle', S2: 'idle', S3: 'scroll', S4: 'resize' }[SCENARIO]
    const data = {
      idleSeconds,
      idleShortened: IDLE_OVERRIDE !== null,
      sampleMs: SAMPLE_MS,
      /**
       * Electron's `percentCPUUsage` as sampled: measured on macOS to be a share of the whole machine
       * (a few % here where `ps` showed tens of % of one core), so 100 % = every core busy.
       */
      cpuUnit: 'percent of all cores (Electron percentCPUUsage)',
      cores: os.cpus().length,
      phases,
      byTypeMb: { [steadyPhase]: phaseByType(samples, steadyPhase) },
      processesAtEnd: sampler.lastProcesses,
      osCrossCheck: {
        method: process.platform === 'win32' ? 'Get-Process WorkingSet64 (working set) of the same pids, at the end' : 'ps -o rss (resident set) of the same pids, at the end',
        rssMb: osRssMb(sampler.lastProcesses.map((p) => p.pid)),
        appMetricsWorkingSetMb: Math.round(sampler.lastProcesses.reduce((a, p) => a + p.workingSetMb, 0) * 10) / 10
      },
      ...extra,
      samples
    }
    if (identity === undefined) throw new Error('identity was not collected')
    const steady = phases[steadyPhase as keyof typeof phases]
    await writeQualityResult({
      row: SCENARIO === 'S2' ? 'P9' : 'P10',
      scenario: SCENARIO,
      identity,
      machine: machine(),
      startedAt,
      data,
      suffix: `${SCENARIO.toLowerCase()}-r${run}`,
      verdict: voidVerdict(identityProblems(identity)) ?? {
        status: 'recorded',
        notes: [
          `${steadyPhase}: working set median ${steady?.workingSetMedianMb} MB (pages ${steady?.pagesWorkingSetMedianMb} MB), CPU mean ${steady?.cpuMeanPercent} %`,
          ...(IDLE_OVERRIDE !== null ? [`idle shortened to ${IDLE_OVERRIDE} s – a smoke run, not the plan's scenario`] : [])
        ]
      }
    })
    expect(steady, `the ${steadyPhase} phase has samples`).not.toBeNull()
  })
}
