# Owner decisions on the AI-agent operating model

Locked in a stress-test interview (grill-me, full depth) of [ai-agent-operating-model.md](ai-agent-operating-model.md), 8–12 Dec 2026. These are fixed input for the next design round; where the plan document disagrees, these win.

| # | Area | Decision |
|---|---|---|
| 1 | Goal | Both: no breaks of features that worked, and no bugs in new features. At the owner's check, bugs count as failure; taste issues do not |
| 2 | Why | Both costs: owner time and trust, and product reputation |
| 3 | Time | Pause new feature work until the safety system is in place |
| 4 | Users | Outside users exist. macOS matters as much as Windows – real macOS checks before merge, not only at release |
| 5 | Test machines | Own self-hosted runners: 2 Windows (new, set up now) and 2 Macs (`homelab-macos`), in new runner groups used only by Erfana (the existing groups do not allow public repos). More runners added when needed |
| 6 | Repo | One public repo; no private mirror |
| 7 | Tools | Build our own; no paid services |
| 8 | Agent account | New GitHub account for agents, no admin rights. Commits keep the owner's name; PRs and issues show the agent account; owner approves via real GitHub reviews – superseded by row 43 |
| 9 | Speed vs proof | Proof wins. Start with at most 3 open agent PRs. If feature output drops, accept it and fix the slow parts; keep the rules |
| 10 | Unreliable core test | All merges on that platform stop until it is fixed (no parking) |
| 11 | Breaks | Every break, even one mentioned only in a chat, gets a GitHub issue labelled `regression`, filed by the agent before fixing |
| 12 | Core list | About 20 must-never-break flows; an agent drafts, the owner edits; it grows with every escaped break. Full suite runs nightly |
| 13 | Checker | A fresh Claude session that never sees the author's notes. It also approves changes to locked core tests – approval clause superseded by row 30 |
| 14 | Owner role | No code reviews. Only: UAT of new features once per release, and approving changes to the safety system itself (CI, gates, runner setup, agent settings, hooks) |
| 15 | Daily use | Owner uses the nightly `develop` build daily, with the last release installed next to it as a fallback |
| 16 | Owner away | Changes needing owner approval wait; other work continues |
| 17 | Success | Within 3 months: a whole month with zero breaks of listed flows reaching the owner or a release, other breaks rare. Shown in a monthly plain-words report |
| 18 | Hidden tests | Not now |
| 19 | Ambition | Go beyond known practice. Full proof ready within 30 minutes of the PR opening (clock: PR opened → proof comment ready), on Windows, macOS and Linux. Visual proof: untouched screens stay pixel-identical; changed screens match the design-system cards and the spec, judged by a vision model, screenshots in the proof comment |
| 20 | Agent team (added 12 Dec 2026, after the interview) | Many agents work at the same time, each in its own clone or worktree, each on a different feature – a team of agent developers on one project. The operating model must cover this: work split and claims, collisions on shared surfaces, merge queue and verification at scale, and breaks between two features that are each green. The 3-open-PR limit (row 9) is the starting point and grows with autonomy level and runner capacity |
| 21 | PR cap (plan v2 Q1) | Formula: cap grows 3 → 5 → 8 by autonomy level, never above free Windows + Mac proof slots and the 30-minute target |
| 22 | Regression proof (Q2) | Old versus new build on the same machine; masks only as owner-approved, expiring entries. Recommended option taken by Claude, owner may change |
| 23 | Full proof scope (Q3) | Per PR: Linux full suite; Windows and macOS core flows plus affected tests. Full Windows and macOS suites run in the merge queue and nightly |
| 24 | Clocks (Q4) | Report "opened → proof" and "ready → proof"; cap uses "ready → proof". Recommended option taken by Claude, owner may change |
| 25 | Budget (Q5) | No fixed budget; costs decided case by case |
| 26 | Timing tests (Q6) | The two timing tests move from the per-PR gate to the nightly old-versus-new speed check (exception to row 10) |
| 27 | Pause work (Q7) | Approved: runner hardening and hotspot refactors as work during the feature pause |
| 28 | Backfill (Q8) | "Never worked on Windows or macOS" backfill runs in M7; findings become `regression` issues; it does not block level 1. Recommended option taken by Claude, owner may change |
| 29 | Hardware (owner, 12 Dec 2026) | Erfana is limited to 4 physical test machines in total: 2 Dell OptiPlex (32 GB) → Windows proof runners, and the 2 Apple Silicon Macs → macOS proof runners (assumed split; the other OptiPlex machines stay with other projects). Apple Silicon Macs: 1 MacBook Pro M1 Max 64 GB now, a second next week → macOS proof runners. 2 Intel MacBook Pros (16 and 32 GB, macOS Tahoe) are **not** used for macOS proof, because Erfana ships an Apple Silicon-only (arm64) build (`electron-builder.yml:180-186`). macOS VMs on the M1 Max machines (up to 2 per Mac under Apple's licence) only after bare-metal runs are measured stable. Which machines back the 2 existing `homelab-macos` runners is not yet checked |
| 30 | Safety-system changes (panel #7, 12 Dec 2026) | Every change to the safety system goes to the owner, as row 14 says. No exception for "tightening-only" changes approved by the checker |
| 31 | Feature restart (panel #87) | New features restart after M4, when new-feature proof (checker and fail-before) exists – not after M3 |
| 32 | Breaks after merge (panel #18) | Revert first: a merged change that the nightly run shows broke something is reverted automatically, then fixed and re-submitted |
| 33 | Graph branch (panel #78) | The `graph` integration branch gets the same protection, proof and claims as `develop` |
| 34 | Platform stop (panel #84, exception to row 10) | While a platform is stopped by an unreliable core test, only PRs that fix that test or its cause may merge, with full proof except that one test |
| 35 | Not-proven panel findings | Each becomes a "check first" step in M0–M2, with what to do if the risk is real |
| 36 | Approval rhythm (improved plan, open decision 4) | Safety-system PRs are approved as they arrive, not in fixed sittings |
| 37 | Spend alert (open decision 5) | No alert; costs show only in the monthly report |
| 38 | Success date (open decision 2) | Ignore the date: no deadline for the "clean month" target in row 17 |
| 39 | Vision judge (open decision 1) | Advisory until its miss rate is measured (about week 14). Recommended option taken by Claude, owner may change |
| 40 | Runner disks (open decision 3) | No disk encryption on the 4 test machines; the test user logs in automatically |
| 41 | No calendar (owner, 12 Dec 2026) | No week-based timeline and no time-box. Agents work milestone by milestone, task by task, without stopping, until the goal is met: all tests and verifications run reliably, with proof under 30 minutes. A milestone ends when its exit test passes, not on a date. Features restart when M4's exit test passes. The only real waits are owner actions (approvals, GitHub settings), machine set-up, and CI run time |
| 42 | Agent account suspended (temporary, 12 Dec 2026) | GitHub suspended `marcinobel-agent` (HTTP 403 "account was suspended"), which also hid PR #505. Until GitHub restores it, agents work as the owner's own account again (`marcinobel`, admin). While this lasts, row 8's protection is off, the owner cannot give GitHub reviews on these PRs (they are his own), and owner approval of safety-system changes (row 30) is given with a label instead. Switch back when the account is restored – superseded by row 43 |
| 43 | No second account (owner, 12 Dec 2026) – **replaces rows 8 and 42** | The idea of a separate agent GitHub account is dropped completely. Agents work as the owner's account (`marcinobel`). Commits, PRs and issues show the owner's name. The plan must reach its safety goals without a second identity; where it relied on one (rulesets that only the owner can bypass, owner approvals as GitHub reviews, agents without admin), it needs a replacement mechanism |
| 44 | Limited key – open decision A (owner, 12 Dec 2026) | **No.** Agents keep the owner's full GitHub login. Every GitHub-side rule stays a deterrent plus detection, not a control |
| 45 | Workflow edits – open decision B (owner, 12 Dec 2026) | **Yes.** Agents edit CI workflow files directly; no `ci-proposals/` step. Damage is limited by secrets kept in the `production-signing` environment and by checks only a dedicated App can post |
| 46 | Approval signing – open decision C (owner, 12 Dec 2026) | **No signing of any kind.** In the owner's words: "Ignore any signing processes. I don't want them. It creates a big dependency on me. My goal is to be near the loop not in the loop of the work." No hardware key, no SSH-signed approval tags, no signature-checking job |
| 47 | How safety-system changes are approved, after row 46 (owner, 12 Dec 2026) | Decision 30 stays: safety-system PRs wait for the owner. **The owner's normal GitHub merge is the approval** – no signature. Everything else aims at the owner being near the loop, not in it |
| 48 | Reading of decision 21 – open decision D (owner, 12 Dec 2026) | At most **1 PR in proof** (equal to proof pairs) and at most **3 pieces of agent work open**, drafts included |
| 49 | Full suites in the merge queue – open decision E, amends decision 23 (owner, 12 Dec 2026) | Full Windows and macOS suites run before the queue for PRs in trigger (risky) areas, and nightly for everything; the queue runs the rest |
| 50 | Reverting a safety-system change – open decision F (owner, 12 Dec 2026) | CI may revert without waiting, **only** as an exact undo of a safety-system change merged in the last 72 hours, proven identical to the state before; the owner is told at once |
| 51 | What counts as a break – open decision G, reading of decision 11 (owner, 12 Dec 2026) | A difference caught **before** merge is blocked and logged in the proof, not filed. Only breaks that reach `develop`, a release or the owner get a `regression` issue |
| 52 | Claude does the owner's GitHub steps (owner, 12 Dec 2026) – **amends rows 30, 36 and 47** | In the owner's words: "I believe you are able to do all the things you mentioned are waiting for me. Work unattended as much as you can." Claude merges PRs once every required check passes (through the `develop` merge queue, never `--admin`), and does the runbook steps it can do with the owner's login. Steps that need a value Claude cannot read (secret values) or a Windows administrator prompt stay with the owner |
| 53 | Stand-in agent echo in the pick test (owner, 13 Dec 2026) | **Expect one copy.** The Linux and macOS stand-in agent runs `stty -echo; cat`, so each prompt shows once and the kernel echo can no longer split a copy; the test still proves the agent received the full prompt (PR #524) |
| 54 | 4 MB comment write perf test (owner, 13 Dec 2026) | **Match the app.** The 1 MB and 4 MB writes use a worker-made draft, as the app does, so the measured write no longer pays for the test's own parse; the 30 ms budget is unchanged |
| 55 | F-002, 25 MB comment parse stall (owner, 13 Dec 2026) | **Fix it in the app.** Move the comment parse into an Electron `utilityProcess`, so its GC no longer starves the main process; no budget, harness or helper-pool change to the test |
| 56 | F-002 fix route, after the `utilityProcess` attempt (owner, 13 Dec 2026) – **amends row 55** | **Light fix first.** A `utilityProcess` removed the GC stall but Electron copies the 25 MB page between processes (about 80 ms of main-thread time per load), so it was dropped. The parse stays in its worker thread; its V8 young generation is capped at 64 MB, so its GC no longer starves the main thread's GC helpers. No security rule changes |
| 57 | Faster Linux e2e runs (owner, 13 Dec 2026) | **Split on GitHub's free machines now.** The Linux e2e run is split into 4 shards that run at the same time (about 10 minutes instead of 35); own Linux runners stay planned for later, because the repo is public and a self-hosted runner would need strict lock-down |
| 58 | Linux e2e becomes a required check (owner, 14 Dec 2026) | **Yes.** `E2E (Linux, xvfb)` is required on `develop`; it runs in the merge queue and reports on docs-only changes too. Claude applies the setting (owner: "Do it yourself") |
| 59 | Nightly e2e scope (owner, 14 Dec 2026) | **Only the speed tests.** The nightly runs `timing` and `perf` with `--no-deps`; the functional `electron` tests run on every PR, in the queue and on every develop push |
| 60 | Device-parity frame size at first script (owner, 14 Dec 2026) | **Create the frame earlier.** Chromium does not promise a cross-process frame knows its size at its first script, so the parity fixture loads the probe frame only after the frame has its size; the 300 × 150 check and every assertion stay unchanged |
| 61 | Linux e2e shard count (owner, 15 Dec 2026) | **6 shards.** Tests are dealt out to the shards in turn (`e2e/reporters/balanced-shards.ts`), so each shard takes about 11 min instead of the slowest taking about 21; GitHub machines are free on this public repo, the cost is 6 runners per run at once |
| 62 | Who merges safety-system PRs (owner, 15 Dec 2026) | **Claude, like every other PR** (confirms the reading of decision 52): merge queue only, every required check passing, never `--admin`; the owner can read each change in its plain-words card |
| 63 | Dependabot PRs and the safety-system claim (owner, 15 Dec 2026) | **They do not take the slot.** A Dependabot PR that touches a protected path passes the claim check with a notice and is reviewed on its own; agent safety-system PRs still go one at a time |
| 64 | Red-team fake old-build seal (owner, 15 Dec 2026) | **Allowed.** The M0 exit-test item 4 may write a fake seal to the public Sigstore log; it names the red-team workflow as signer, so it vouches for nothing |
| 65 | Red-team release probe (owner, 15 Dec 2026) | **Keep the delete attempt.** Item 5 tries upload and delete on the latest release only when it is immutable, and puts a deleted file back at once if GitHub lets the delete through |
| 66 | Fake gate check before M3 (owner, 15 Dec 2026) | **Half now, rest in M3.** M0 exit-test item 2 passes when a fake `owner-approval` is not accepted; the `proof-verdict` half is tested when that check is built in M3 |
| 67 | What counts as agent work (owner, 15 Dec 2026) | **Every non-bot PR from the owner account counts**, plus any PR with a session line or the agent label; no session-line commit hook (it would put session IDs in public history) |
| 68 | Branch rulesets (owner, 15 Dec 2026) | **Claude sets them up** for develop, graph and main with the owner's login, mirroring today's protection and never weaker; classic protection stays in place |
| 69 | Where proof screenshots live (owner, 15 Dec 2026, check G61) | **GitHub run files.** Kept as workflow artifacts – 30 days for PR proofs, 90 days for `develop` – with their fingerprints and links in the proof record; no screenshot branch, no image repo |
| 70 | Admin bypass on the `production-signing` environment (owner, 15 Dec 2026) | **Leave it on.** The owner login, which agents use, can skip the environment's reviewer gate; recorded as an accepted risk |

Least-explored area: money – no budget was set for AI checker and vision runs, new machines, or power.
