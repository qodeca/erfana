# Engine switch plan

Erfana's browser tab moves from a separate native layer into Erfana's own screen, using Chromium's Surface Embed. Stock Electron cannot do that yet, so Erfana ships on its own build of Electron, `erfana-engine` (Electron 46 plus the upstream Surface Embed change and Erfana's fixes). This folder is the plan for that switch.

- **Date:** 2026-12-19, with owner decisions of 2026-12-19 and 2026-12-20 applied
- **Status:** accepted plan, in progress
- **Which file wins:** [PLAN.md](PLAN.md). Where any other file in this folder differs from it, PLAN.md is right.

## Files

| File | What it holds |
|---|---|
| [PLAN.md](PLAN.md) | Master plan: seven work streams, critical path, release evidence checklist, risks |
| [release-evidence.md](release-evidence.md) | Proof links per release checklist row (RG-1…RG-23); `node scripts/check-release-evidence.mjs` lists each row with its link or "missing" (T11) |
| [owner-decisions.md](owner-decisions.md) | Every owner decision and the routine defaults the plan makes itself |
| [decisions.md](decisions.md) | Re-check of ADR 0014, decision by decision, with the corrected facts |
| [plan/01-engine-and-build.md](plan/01-engine-and-build.md) | Engine build pipeline: version scheme, patch series, per-OS builds, publishing |
| [plan/02-update-and-security-sla.md](plan/02-update-and-security-sla.md) | Update, rebase and security-release process |
| [plan/03-app-migration.md](plan/03-app-migration.md) | Changes inside Erfana: the `BrowserSurface` seam, page host, IPC, tasks |
| [plan/04-security.md](plan/04-security.md) | Threat model, attach gate, attack test register G-01…G-32 |
| [plan/05-quality-a11y-ime.md](plan/05-quality-a11y-ime.md) | Keyboard, focus, IME, Windows and performance measurements and pass bars |
| [plan/06-test-and-rollout.md](plan/06-test-and-rollout.md) | Test set-ups, runners, release evidence and rollback |
| [plan/07-packaging-legal.md](plan/07-packaging-legal.md) | Lock file, install script, packaging, notices and naming |
| [a0-design-notes.md](a0-design-notes.md) | What the A0 early measurements decide for the page host (A3) and focus and keys (A4); results in [docs/testing/engine-switch/probes/](../testing/engine-switch/probes/README.md) |
| [a11-notes.md](a11-notes.md) | A11: the per-OS default table (all `view` until the K/W rows), the two `proposed` design cards and the one-UI-convention check |
| [e12-rebuild-feasibility.md](e12-rebuild-feasibility.md) | E12: where the Linux rebuild-and-compare can run on the Windows box (a Hyper-V Linux guest, not WSL2) |
| [identity.md](identity.md) | What is built: how the app knows its engine (stock or own), the fail-closed build rules and their limits |
| [research/](research/) | Twelve research reports the plan rests on (findings as of 2026-12-19) |
| [review/](review/) | Completeness, feasibility and risk reviews of the first plan version |

The research and review files are kept as written. Each starts with a note that it is superseded where it differs from PLAN.md.
