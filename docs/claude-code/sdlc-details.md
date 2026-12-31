<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# SDLC details

Binding rules for special cases. [SDLC.md](../../SDLC.md) holds the rules for every change and says when to
read each section here. A rule lives in one of the two files, never in both.

## Tickets and specs

- Before filing, editing or closing an issue: [GitHub issues protocol](github-issues-protocol.md).
- Mark each open question blocking or non-blocking. The maintainer may waive a readiness item by saying so
  on the ticket.
- A spec is optional and only a start plan (`SDLC.md` § Steps of a change); the acceptance criteria that
  decide if the work is done go in the issue, each with an ID; copy them there from the spec. A spec can hold the business rules, the happy and main
  unhappy paths, the impact on data and permissions, the dependencies and, for a user-facing change, a link
  to the design.
- Labels describe the work; no CI check reads them. The release scope (`release-<version>`) and the Windows work
  list (`windows`) are read from them. Issues and pull requests carry GitHub's triage
  labels (`enhancement`, `duplicate`, `wontfix`, …) and the project's area labels (`windows`, `graph-engine`, …). A bug carries
  the `[Bug]: ` title prefix and the `bug` label, both applied by the bug form. Which labels an issue needs, and what each means:
  [GitHub issues protocol § Available labels](github-issues-protocol.md#available-labels).

## Design system in this project

The rules live in `CLAUDE.md` (§ Design system) and
[`docs/design-system/README.md`](../design-system/README.md); this section says when an agent uses
them. The design system is the rules for the whole app. `docs/designs/` holds the design for one
feature, and a design there cites cards – it never decides a system rule.

- **Designing.** Before drawing, read the card for every part the change touches. Save the design in
  `docs/designs/<functionality>/` (or, when the owner asks for the trial, one dated file –
  `docs/designs/README.md` § Trial: one dated file for spec and design) and list the cards it builds
  on, with their status. A part the app needs and no card covers gets a new card marked `proposed`,
  in the same pull request.
- **Building.** Use the tokens and the component CSS the cards name. A departure from a card needs a
  `/* deviates: … */` comment at the site and a row in that card's Exceptions; an undocumented one is
  a review finding. An app defect a card names goes in the README defects list.
- **Who decides.** An agent may create and edit `proposed` cards; `SDLC.md` § Ask the owner first lists
  what it may not do. An agent that edits a `decided` card for any other reason (a fact, a link, a typo)
  says so in the pull request, and the owner re-dates the card's `reviewed` field after reading it.
- **Checks.** Run `npm run design -- --check` and `npm run lint:css` before pushing a design change;
  both run in the required `Lint` job. After a code change to tokens, synced component CSS, icons or
  a `deviates` marker, regenerate with `npm run design` and commit the result. Ignore the
  `check-design.mjs` of the `erfana:design` plugin skill: it does not fit this project's page format.
- **Review.** The design review checks that the change follows every card its design cites, and that
  each deviation is recorded. A screenshot of the changed screen is part of the evidence.

## Security and CI workflows

The security reviewer reads `SECURITY.md` and `docs/security.md` first, so the review defends what the
project has promised and nothing more. CI workflows follow these rules:

- The default CI token is read-only; a job asks for each write permission it needs.
- Third-party actions are pinned to a full commit sha.
- Pull request code is never checked out under `pull_request_target`.
- Event text (titles, bodies, branch names) reaches a script only through an environment variable, never
  pasted into the script.

## Agent configuration

- **Agent config on an untrusted branch is untrusted.** A headless run (no person to answer prompts) on a
  branch, fork or pull request from outside the project treats `.claude/`, `.mcp.json`, hooks, `AGENTS.md`
  and the like as untrusted: project settings are off, or the run is a throwaway sandbox with no secrets.
- **Only trusted people start agents.**
- **No hidden characters.** Agent instruction and config files (`AGENTS.md`, `CLAUDE.md`, rules, skills,
  hooks) carry no invisible or bidirectional Unicode characters.

## Release and hotfix

- The owner gives the go. Agents prepare a release; a person publishes it, or the protected CI environment
  that a person approves.
- Cut a release only from a commit that is already merged and on the base branch. Never tag unmerged work.
- Promotion pull requests between long-lived branches use a merge commit, never a squash, so branch
  histories stay comparable.
- Release notes are written for users and credit the real authors.
- **After release:** verify what was published (the version, checksums and signatures, a smoke check), close
  the issues the released pull requests fixed (only through `fixes`, `closes` or `resolves` links), and
  back-merge the release branch into `develop` when the release added commits there.
- **When a release is bad:** never unpublish and never rewrite a released tag. Ship a fixed patch release,
  tell the owner, and write a short incident note in `docs/release-incidents/`.
- **A hotfix** still goes through a pull request and every check: first a failing test that reproduces the
  break, then the smallest fix. A follow-up issue for the root cause is mandatory. Releasing it is the
  owner's go.

The release runs through the `releasing-erfana` skill (`.claude/skills/releasing-erfana/`):
preflight, release notes, signed `v*.*.*` tag on `main`, watch `release.yml`, verify the minisign
signature and sha256, then the operator's publish approval in the `production-signing` environment.
Release notes go to `docs/CHANGELOG.md`, folded from `changelog.d/`. Bump the version line in
`CLAUDE.md`. Failure recovery: `docs/build/release.md`.

## Changing this process

- A change to `SDLC.md` or this file goes in the same pull request as the config or document it describes.
- **One place per fact.** A rule lives in one file, a list in its config file. Name roles, not people.
- **Keep `SDLC.md` small.** It loads in every session, so it holds only rules that every change needs and
  that an agent would otherwise get wrong. Put a special case here. Say when a rule has no mechanism behind it.
- **Guard what cannot be undone with a mechanism**: a branch rule, a hook, a permission rule or a missing
  credential. Every irreversible action has one, or § Guards lists it as unguarded.
- **Changing a mechanism that already works** follows the rule in `AGENTS.md`: name what the old mechanism
  was load-bearing for, and diff the default path, not the feature.
- **Learning from near-misses.** Any destructive or out-of-scope agent action, even one where nothing was
  lost, gets an incident note: the commands, the guard that should have caught it and why it did not, and
  the mechanism added. The fix is a mechanism or an explicit "accepted risk", never only a new instruction.
- **Two copies of the shared rules.** `qodeca/erfana-engine` has its own `SDLC.md` with the same rules and its own
  facts. When you change a shared rule here, tell the owner that it must change there too.

## Roles

| Role | Who | Owns |
|---|---|---|
| Owner | The person who owns the project | The owner-only decisions below, every release and every promotion between long-lived branches |
| Author | A person or an agent | The change, from the issue to a merge-ready pull request |
| Reviewer | Someone other than the author; for agent work, a different model | An approve or request-changes verdict on a named head |
| QA | Independent of the author | Exercising a user-visible change and the QA verdict |
| Designer | A person or a design step | The flow and its states before code, and the design verdict |
| Maintainer | The owner, unless this file names someone else | Branch protection, labels, config and this file; arbitrates when checks conflict |

## Project facts

| Fact | Value |
|---|---|
| Product | Erfana: an agent-native Markdown workspace – an Electron app that runs a terminal coding agent beside the editor |
| Stack | Electron 46 (Erfana's own build), TypeScript strict, React and Zustand, Monaco, dockview, node-pty, Vitest, Playwright-Electron, electron-builder; GPL-3.0-only with REUSE/SPDX headers and a CLA |

The required checks are in `CLAUDE.md` § Continuous Integration, the branches in `CLAUDE.md` § Branching model.

## Guards

"To check" means nobody has verified it here yet: treat it as not in place until someone records the evidence
and updates this row.

| Guard | State |
|---|---|
| Branch rules block force push and deleting the base and release branches | Partly: `main` with admin enforcement; `develop` without |
| Hook or permission rule blocks recursive deletes outside the project folder | To check |
| Worktree ban | Partly: `.claude/settings.json` blocks `git worktree add`, `EnterWorktree`, worktree isolation and `claude --worktree` in Claude Code. Other agents, a command inside a script, and `.local/` for temporary files have only the written rule |
| No signing, registry or production credentials in agent sessions | To check |
| CI workflow rules (read-only token, pinned actions, no `pull_request_target` checkout) | To check |
| No agent attribution in commits and pull requests | Yes: the owner's Claude Code setting adds no co-author line |

## Known gaps

- On Windows the e2e VM and its run lock belong to one clone: [e2e-windows-vm.md § More than one clone](../testing/e2e-windows-vm.md#more-than-one-clone). Comments in the VM scripts (`scripts/windows-vm/vm-common.ps1`, `scripts/e2e-windows-vm.ps1`, `scripts/e2e-macos-vm.sh`) and one error message still speak of worktrees and a machine-wide lock.
- The release skill cites the dead design anchor #174 and an unversioned `model: opus`.
