# Engine notes

Records from the work on Erfana's own build of Electron, `erfana-engine`, for the browser tab.

- **What is left to do** is in [spec 027](../../specs/spec-t3-027-erfana-engine-ship-ready/requirements/01-overview.md) and, per machine, in the [list of remaining work](https://github.com/qodeca/erfana-engine/blob/main/docs/plans/2026-12-22-erfana-engine-remaining-work.md) in `qodeca/erfana-engine`. Where they differ, the list counts; ask the owner when it is not clear. That work starts only when the owner says so.
- **The switch is made.** Since 2026-12-24 Erfana installs, tests and packages only this build ([owner-decisions.md](owner-decisions.md) § 2026-12-24; install: [dependencies.md](../build/dependencies.md#erfanas-own-electron-build-engine-lock)). No release carries it yet.
- **The engine switch plan is not in force.** The owner abandoned it on 2026-12-22, and its files were deleted: the master plan, the seven detailed plan files and the release evidence checklist.
- **Old references:** other docs, tests and code comments still name `PLAN.md`, `plan/…` and task IDs such as "engine plan S4". They say where a piece of code came from. The deleted files are in git history: `git show 3f5c0b71:docs/engine/PLAN.md`.

## Files

| File | What it holds |
|---|---|
| [owner-decisions.md](owner-decisions.md) | Every owner decision and the routine defaults the plan made itself |
| [decisions.md](decisions.md) | Re-check of ADR 0014, decision by decision, with the corrected facts |
| [a0-design-notes.md](a0-design-notes.md) | What the A0 early measurements decide for the page host (A3) and focus and keys (A4); results in [docs/testing/engine-switch/probes/](../testing/engine-switch/probes/README.md) |
| [a11-notes.md](a11-notes.md) | A11: the per-OS default table (removed on 2026-12-24, when the old engine was dropped), the two `proposed` design cards and the one-UI-convention check |
| [e12-rebuild-feasibility.md](e12-rebuild-feasibility.md) | E12: where the Linux rebuild-and-compare can run on the Windows box (a Hyper-V Linux guest, not WSL2) |
| [identity.md](identity.md) | What is built: how the app knows its engine (stock or own), the fail-closed build rules and their limits |
| [research/](research/) | Twelve research reports the plan rested on (findings as of 2026-12-19) |
| [review/](review/) | Completeness, feasibility and risk reviews of the first plan version |

The research and review files are kept as written. Each starts with a note that names the deleted plan.
