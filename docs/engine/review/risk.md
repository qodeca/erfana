# Review – risk lens (engine-switch plan, 2026-12-19)

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). In particular: no in-app security-update notice, an agent may publish an all-green security release after 48 h without an owner answer, no person-days, no kill probes and no go/no-go stops, no lawyer and no legal gates, no separate stock-Electron releases, and the first release goes out on erfana-engine 46. This review is a record from 2026-12-19 and is kept as written, apart from redactions for the public repo (local paths and where signing keys are kept). Signing keys: kept as today (owner decision D-08).

**Scope.** `plan/01`–`plan/07`, with `decisions.md` and `research/*.md` as background. Lens: risk. Which risks are under-rated or missing (security, upstream drift, build breakage, legal, user-facing regressions), and is the safety net real and rehearsed?

**Tags.** MEASURED = I ran the command or read the file (named). SOURCED = public URL. INFERRED = my reasoning. Severity is my judgement (INFERRED).

**Re-checks run today.**
- PR #54314: `gh pr view 54314 -R electron/electron` → `isDraft: true`, `mergeable: CONFLICTING`, `reviewDecision: REVIEW_REQUIRED`, `updatedAt: 2026-09-24` (MEASURED). This matches the plan.
- Electron releases: `releases.json` newest 46 tag is `46.0.0-beta.6` (2026-12-17). No `46.0.0` stable yet (MEASURED). This matches the plan.
- EU Cyber Resilience Act (CRA): manufacturers must report actively exploited vulnerabilities from 2026-09-11. The deadlines are an early warning within 24 h, a notification within 72 h and a final report within 14 days after a fix. Open-source stewards report from 2027-12-11 (SOURCED https://digital-strategy.ec.europa.eu/en/policies/cra-reporting).
- GitHub fine-grained tokens: creating and editing a release both need `Contents: write`. No permission splits "create pre-release" from "clear the pre-release flag" (SOURCED https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens).

---

## Bottom line

- **The safety net is not real yet, and none of it has been rehearsed.** No engine switch, no lock file, no stock-46 app, no two-engine CI and no drill exist. Every plan section says so honestly. Beyond that, the net is built against the wrong failure. It guards against "our build breaks". The failure measured in this project's history is different: "the owner cannot release this week" (42 days since the last release; about 5 months on end-of-life Electron 39). Every rollback level beyond the first needs the owner to publish, and with no update notice, users only get a fix if they download it themselves.
- **Five risks are rated too low, or are missing:**
  1. Supply chain on unattended agent machines.
  2. The security fast path breaks whenever the patch series changes.
  3. The total effort is about 2–3× what sets the ship date.
  4. Surface Embed has no consumer in Chrome.
  5. The first release bundles an Electron major hop with the engine switch.
- **Sections contradict each other** on how engine identity is proved and on how often the drill runs. Each contradiction leaves a hole that falls between two sections.

---

## Findings

### HIGH

#### H1 – The safety net covers "build broke", not "owner unavailable", and it stops at "published"

- **Files:** `plan/02-update-and-security-sla.md` § 4.2, § 4.4, § 7 risks 1 and 13; `plan/06-test-and-rollout.md` § 4.12.
- **Quoted:**
  - 02 § 4.2: "This limit is about publishing, not exposure".
  - 02 § 7: "| 13 | No auto-update: users stay exposed after "published" | High / medium | Out of this plan's scope; open item O6 |".
  - 02 § 7: "| 1 | Owner cannot keep a weekly train … | High / high | Fixed weekday; train skipped when no clock is open …".
  - 06 § 4.12: "Every level beyond L-0 reaches a user only when they download."
- **Why under-rated:**
  - Each rung of the ladder needs the owner: L-1 and L-2 are releases, the day-5 go/no-go is an owner call, and promotion is owner-only. So an owner absence defeats the fallback exactly as it defeats the main path.
  - The measured history (MEASURED in `decisions.md` § 6) is owner-side lag, not build failure.
  - The new engine renders arbitrary web pages inside signed-in sessions, so lag now costs more than it did for a Markdown editor (INFERRED).
  - "Fixed weekday" is a habit, not a control.
  - Leaving "no update notice" out of scope makes the 7-day limit a paper limit: it can be met while no user is patched.
- **Fix:**
  - (a) Move "in-app update notice" into scope as a **release gate for the first new-engine release**. It needs no auto-update: read a signed manifest or the GitHub releases API, and show "a security update is available, N days old". Make it an owner question now.
  - (b) Add a **delegated publish** path, or a pre-approved rule ("a green fallback release may be published by the coordinator if the owner has not answered in 48 h"). Without that, write in the ADR that the clock assumes owner presence.
  - (c) Add a drill row: "owner absent 10 days" (run a tabletop of what happens).
  - (d) Measure exposure, not only publication: log the share of launches running a build older than 14 days, if the owner accepts the privacy cost.

#### H2 – The security fast path has no rule for a series change under the clock, which happens often

- **Files:** `plan/06-test-and-rollout.md` § 4.11; `plan/05-quality-a11y-ime.md` Q15 and § 4.7; `plan/02-update-and-security-sla.md` § 4.4–4.5; `plan/01-engine-and-build.md` R2.
- **Quoted:**
  - 06: "RG-5, RG-8, RG-9 are skipped unless the series changed."
  - 01 R2: "PR commit 1 conflicts again on an Electron update (happened twice in 2 days, MEASURED) | High".
  - 06 § 4.7: "Manual rows re-run on … (c) any change to fix 2, the key guard or the outline patch."
- **Why under-rated:**
  - A resolver change, or dropping fix 4 (degrade level 1), changes the series.
  - Read literally, that forces the full three-OS security suite (RG-5, including Wayland) and possibly about 10 owner-hours of manual A/K rows (screen-reader and IME checks) inside 7 days. That cannot be done.
  - The practical outcome is that the stock fallback ships whenever upstream conflicts. With conflicts rated "High", users may flip between engines from week to week: menus, Select and focus would behave differently from one release to the next. No section treats engine flapping as a user-facing regression (INFERRED).
  - The degrade ladder's drops (fix 4, 5, 6) "has been built or tested" for none of them (02 § 4.5).
- **Fix:**
  - Define three classes of series change, each with its own gate set:
    - **Mechanical resolver:** tree diff confined to context lines. Scripted gates only, including the full Linux attack e2e.
    - **Optional-patch drop:** pre-built and pre-tested drop variants, so no new evidence is needed.
    - **Semantic change:** full gates, or ship the fallback.
  - Build and test each "minus fix N" variant **once before first ship**, and keep them in the weekly compile canary.
  - Add a "no flapping" rule. Once the fallback ships for an OS, it stays at least N weeks, or until a full gate pass. Write the release-note text for the switch now.

#### H3 – Supply chain: unattended LLM agents on the build machines; hash pinning is a rubber stamp

- **Files:** `plan/01-engine-and-build.md` § 3.4, R6; `plan/02-update-and-security-sla.md` § 4.1, § 4.11; `plan/04-security.md` § 4.8; `plan/07-packaging-legal.md` § 4.1, § 4.6.
- **Quoted:**
  - 02 § 4.11: "Each machine's `gh` credential limited to writing pre-releases … (fine-grained token; INFERRED feasible)".
  - 01 R6: "Low / forged binaries".
- **Signing keys:** kept as today (owner decision D-08).
- **Why under-rated:**
  - **The pre-release-only token is not possible.** Creating and editing releases both need `Contents: write`, and nothing restricts the pre-release flag (SOURCED, GitHub docs above).
  - **The "reviewed" lock-file pull request reviews a hash, not the content.** The hashes come from assets that the same machine built and signed. A compromised build machine therefore produces a validly signed, validly pinned bad binary. The only independent control is a rebuild-and-compare, which 04 plans **once**, "reproducibility not measured".
  - **New attack path, not listed anywhere.** Build and coordinator agents read untrusted upstream text (Electron commits, conflict hunks, issue text, release notes) while able to write releases. That is a prompt-injection path into the engine binary (INFERRED). The X4 threat row in 04 does not list it.
- **Fix:**
  - Split duties. The step that resolves conflicts (LLM, reads upstream text) holds **no** release-write token, and its output is a series pull request. The build-and-publish step is script-only, with no LLM, and builds only owner-merged series commits.
  - Owner review of the **series diff** is the real gate. The hash pin follows from it.
  - Make the rebuild-and-compare per release for one platform (Linux is cheapest), or record that it is not done. If builds are not reproducible, say so and accept the residual risk explicitly.
  - Remove the "pre-release-only token" claim.

#### H4 – Total effort is about 2–3× what sets the ship date, and there is no pre-ship stop rule

- **Files:** `plan/03-app-migration.md` § 1 and Totals; all sections' totals; `plan/02-update-and-security-sla.md` § 4.12 (stop rule).
- **Quoted:**
  - 03 § 1: "About 72–126 person-days of app work … At one developer that puts the first release in mid-April to late June 2027 … so on Electron 48".
  - 03 R14: "Estimate too low … Med / Med | Milestones M0–M4 with re-estimate at M1 and M2".
- **Section totals as stated (INFERRED sum):**
  - 01: 18–28 pd
  - 02: 23–40 pd
  - 03: 72–126 pd
  - 04: 34–57 pd
  - 05: about 31 agent-days
  - 06: 40–65 pd
  - 07: 29–45 pd
  - **Raw sum: about 247–392 pd.**
- **Overlaps the sections name, about 37–55 pd:**
  - 06's 12–18 pd already in package 10.
  - 04's S3–S7 versus 03's P2.
  - 05's Q9–Q11.
  - Provenance, key and lock work duplicated between 01, 02 and 07.
- **Net: about 190–340 pd** before the preview move (INFERRED). That excludes T03 (5–10 pd), owner hours (about 26 + 16 h + weekly trains) and the 14-day dogfood.
- **Why under-rated:**
  - The ship date and the "likely 48" line come from the 03 total alone.
  - If the real first ship slips to line 50 (stable ~2027-08-17, INFERRED), several things move: the G-29 / token-filter work, the hop rehearsal (R5) target, the 46 rehearsal value and the exit review date.
  - The only stop rule (patch stack size, conflict hours, fallback-only clocks) applies **after** ship. Nothing says when to stop investing before ship.
- **Fix:**
  - Publish one rolled-up schedule with overlaps removed and owner hours as their own line.
  - Make the ship line a function of M2 (plus the remaining estimate), not a guess.
  - Add a **pre-ship kill rule** at M1 and M2. For example: "if the re-estimate exceeds X pd, or K0 shows the guest gets no keys and A6/A7 fail on Windows, stop and decide between the native-only and stock-`<webview>` options". Let the owner set X.

#### H5 – Surface Embed has no consumer in Chrome; the new attack surface may get less upstream security attention

- **Files:** `plan/04-security.md` § 3 (threat model), § 4.11; `plan/02-update-and-security-sla.md` § 4.12 ("Exit in the other direction").
- **Quoted:**
  - Background, `research/upstream-surface-embed.md`: "Surface Embed is shipped, on-by-default Chromium code, still maturing, with no default consumer in Chrome. MEASURED (flags)".
  - 04 § 3.4 T8: "accept on 160".
  - No plan section mentions this. `grep -i consumer plan/*.md` gives no hit on it (MEASURED).
- **Why under-rated:**
  - Boundary ④ (Mojo `SurfaceEmbedHost`) and the plugin path are new attack surface that no shipping Chrome exercises.
  - Chrome's security triage, fuzzing priority and Extended-Stable backports follow Chrome's own exposure. Bugs in a component Chrome does not use may be rated lower, fixed later, or not backported to the line Erfana ships (INFERRED).
  - The plan's severity source ("Chrome Extended Stable posts") would then **under-report** exactly the bugs that matter to Erfana.
  - Chromium can also reshape or remove the component without the deprecation care it gives shipped features (INFERRED). The "abandon Surface Embed" exit is described but never drilled.
- **Fix:**
  - Add a threat row: "upstream security coverage of Surface Embed".
  - Make the 0w watch track Chromium commits and security-labelled bugs under `components/surface_embed/`, not only flags.
  - Add an Erfana-run fuzz lane for the attach/IPC surface. G-29 and G-31 are a start; run them on every compile canary.
  - State in the ADR that the "abandon" exit is the same mechanism as L-2 for all OSes, and drill it once as such.

### MEDIUM

#### M1 – The first release bundles an Electron major hop with the engine switch, and the hop runbook bundles again

- **Files:** `plan/02-update-and-security-sla.md` § 4.8; `plan/03-app-migration.md` P0, milestones; `plan/06-test-and-rollout.md` RG-1.
- **Quoted:** 02 § 4.8: "Erfana moves its app, native modules (node-pty ABI), the **stock fallback** and the own build to the new line in one release".
- **Why:**
  - P0 covers only the 45/46 breaking changes. Shipping on 48 also brings 47 and 48 for the whole app (terminal, Monaco, preview, node-pty).
  - A regression in the first engine release then cannot be told apart from a line regression. The L-2 fallback is on the same line, so it does not undo the line change.
  - Users would see an Electron major change and an engine change at once (INFERRED).
- **Fix:**
  - Rule: "an engine release never changes the Electron major". Ship stock on line N first (native view). One train later, ship the own build on line N.
  - Apply the same rule to every hop: stock-line release first, own build next train.

#### M2 – Four different engine-identity designs; no production runtime check

- **Files:** `plan/03-app-migration.md` § 3.2; `plan/04-security.md` § 4.10, O7; `plan/06-test-and-rollout.md` § 4.3; `plan/07-packaging-legal.md` § 4.3.
- **The four designs:**
  - **03:** "The packaged app carries `resources/erfana-engine.json`", plus a renderer self-check.
  - **04:** "build-info constant inside `app.asar` … A run-time self-test … is an open item".
  - **06:** "packaged smoke uses I2 + I3".
  - **07:** an install-, test- and package-time hash check.
- **Why:**
  - A marker in `resources/` lies outside ASAR integrity on Windows (INFERRED).
  - The 04 constant asserts "own" but cannot detect a swapped framework at run time.
  - T15 (stock running with `webviewTag` on) is "High if it happens", and its control is split across four sections with no owner.
- **Fix:**
  - One design in one section: the constant inside `app.asar`, plus a fail-closed runtime probe before the first attach. If the shadow root has no Surface Embed `<embed>`, set the window to `view` for its lifetime. Never fail open.
  - Pick the owning section. Delete the `resources/` marker idea.

#### M3 – The fallback can rot between drills; drill cadence differs across sections; the drill never publishes

- **Files:** `plan/06-test-and-rollout.md` § 4.5, § 4.12, RG-12; `plan/02-update-and-security-sla.md` § 4.9 "When".
- **Quoted:**
  - 06: "every PR on R-L **until** C1 becomes the shipped default; then nightly", and non-browser e2e on C3 "weekly".
  - RG-12: "within the last 8 weeks".
  - 02: "at every line hop (~every 16 weeks) … and in any quarter with no hop".
- **Why:**
  - Three different cadences mean no cadence.
  - The drill is a dry run, so it never exercises publish, notarization queue time, Azure signing outages or the download page.
  - The profile round-trip checks one cookie only: no local storage, IndexedDB, permissions or saved site settings (INFERRED gap).
- **Fix:**
  - Keep C3 browser e2e on **every PR** for as long as C3 is a security fallback. It is the net, so it must stay required.
  - One cadence: every hop plus at most 8 weeks apart.
  - Once a year, run the drill to a real published release (a security train shipped on the fallback on purpose).
  - Widen the round-trip data set.

#### M4 – Windows ships with the least evidence, and its per-OS fallback choice is open

- **Files:** `plan/06-test-and-rollout.md` § 4.7, § 4.10 R1; `plan/05-quality-a11y-ime.md` § 8.
- **Quoted:**
  - 06: "keep Windows on C2 (or C3)".
  - R1 dogfood is the owner's "daily work".
  - The Windows runner is "**Not ready** (PR #583)".
- **Why:**
  - The owner's daily machine is the Mac, so Windows gets no dogfood.
  - Windows e2e is nightly at best, and the `Windows checks` job is advisory.
  - If Windows stays on C2 (own binary, native view), Windows users carry the own build's security clock and supply-chain risk with none of its benefit (INFERRED).
- **Fix:**
  - Decide now: a Windows OS that fails its stop rows ships **C3** (stock), not C2.
  - Require N days of Windows dogfood on the physical x64 box before Windows switches.

#### M5 – CRA reporting clocks are already live and not mapped

- **Files:** `plan/07-packaging-legal.md` § 4.11, P-18; `plan/02-update-and-security-sla.md` § 4.2 "Exploited fix".
- **Quoted:** 07: "write a short vulnerability-handling note … no tooling until the lawyer answers"; Lawyer "Not booked".
- **Why:**
  - If Qodeca is a manufacturer, a 24 h early warning and a 72 h notification already apply (SOURCED above).
  - Owning a Chromium build makes Qodeca the patching party for the engine. The plan's "publish within 2 days" is a release rule, not a reporting rule.
  - RG-14 makes the lawyer a hard gate, but no booking date exists, which is also a schedule risk.
- **Fix:**
  - Book the lawyer now, with the CRA status question first.
  - Draft the 24/72 h reporting step into the clock runbook as a conditional step, so it can be switched on.
  - Put the lawyer date on the critical path.

#### M6 – Gate security depends on Electron internals, but the fast path skips the attack suite

- **Files:** `plan/04-security.md` § 4.3 (L3 "Mutate the passed object in place", L7 `eventNames()`); `plan/06-test-and-rollout.md` § 4.11.
- **Why:**
  - L3 and L7 rely on non-public Electron behaviour: that `will-attach-webview` prefs are read after the event, and the forwarder listener names.
  - A minor Electron update can change either. G-01 is a **unit** test on "fake prefs", so it would keep passing (INFERRED).
  - The fast path runs RG-6 (`browser-isolation`) but skips RG-5.
- **Fix:**
  - Put the e2e attack subset that proves L3/L7 on the real binary (G-01 e2e form, G-06, G-09, G-10) into **every** Electron bump, fast path included, on Linux at least.

#### M7 – The source-duty upload is not in the clock timeline

- **Files:** `plan/07-packaging-legal.md` § 4.8, P-5; `plan/02-update-and-security-sla.md` § 4.3, § 6.
- **Quoted:**
  - 07: "~4–5 GB per Chromium version".
  - 02 § 6: "Every promoted build must also publish its source tag (adds a step to § 4.3)". The step was never added.
- **Why:**
  - At about 1.6–2.4 Chromium-carrying releases a week, this is several GB uploaded from the owner's machines inside the 3-day window.
  - 07's `prepare` refuses to release without it, so a slow upload blocks a security release (INFERRED).
- **Fix:**
  - Add the archive step and its measured time to the § 4.3 cycle.
  - Create the archive on the Linux machine right after sync, in parallel with the compile.

### LOW

- **L1 – Machine contention.** The same three machines run release builds, compile canaries, the Tart and Hyper-V e2e VMs and the owner's daily work. Two lines at once need about 300–360 GB per machine (`plan/01` § 3.4, `plan/06` § 4.5). Fix: one calendar per machine; VMs nightly only when no build is queued.
- **L2 – Scheduled-workflow disable.** The 60-day disable is handled (`plan/02` § 4.6). The liveness check runs from the Linux timer, which is itself unattended and unmonitored. Fix: have the weekly digest issue state "watcher alive".
- **L3 – The 01 Phase A version text** may read `46.0.0-beta.6` for a newer tree ("INFERRED"). This is harmless at rev 0, but the identity block in 05/06 would then mislabel rehearsal evidence. Fix: pass `--version` explicitly.
- **L4 – Profile downgrade on L-3** (a user reinstalls an older Erfana) is a soft data-loss risk with only a release-note warning (`plan/06` § 4.12). Fix: a startup check that refuses to open a profile written by a newer Chromium and offers a copy.

---

## Is the safety net real and rehearsed?

| Level | What it needs | Built? | Rehearsed? | Reaches users without the owner? |
|---|---|---|---|---|
| L-0 setting flip | Engine switch, seam | No | No | n/a (owner only) |
| L-1 default-flip release | Seam + per-OS lock | No | No | No – needs a release |
| L-2 stock fallback release | App on stock 46+, lock `stock`, C3 CI lane, drill | No (MEASURED in every section) | No | No – owner go/no-go + publish; users must download |
| L-3 older Erfana | Nothing | Yes | n/a | Manual, with profile-loss risk |

**Verdict.** The net is a design. None of it is built (MEASURED across 02, 03 and 06), none of it is rehearsed, and its success measure ("artifacts ≤ 24 h") ends before users are reached. It becomes real only with:
1. stock 46 in the app before 2027-03-02;
2. C3 kept on every PR;
3. a drill on one cadence that sometimes publishes for real;
4. an update notice;
5. a rule for who may publish when the owner is away.
