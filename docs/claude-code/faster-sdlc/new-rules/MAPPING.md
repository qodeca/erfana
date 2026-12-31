# Mapping: old rules to new rules

Draft of 31 December 2026, for the proposal based on `develop` at 8205ec5e. Nothing here is live.
One row per current rule. "Same" means moved with the same meaning. "Changed" and **removed** rows give the reason.

Short names: `rules/x` = `.claude/rules/x.md`, "the guard" = `scripts/agent-guard/guard.mjs`, step N = rollout step in the proposal.

"Xezar" marks a rule that came from the earlier Xezar process, according to the rule-origins research.

"Comprehensive" here means one clear rule in one place for each situation. It does not mean more text in each session.

## 1. Size

| Always loaded for Claude | Lines | Words |
|---|---|---|
| Before: `CLAUDE.md` 91 + imported `SDLC.md` 135 | 226 | 4,211 |
| After: `CLAUDE.md` 16 + imported `AGENTS.md` 118 + imported `SDLC.md` 107 | 241 | 2,493 |

An `@import` costs as much as the text itself, so both sides count the imported file. The agent descriptions also load
always: 14 before, 5 after (section 9). Codex and other tools read `AGENTS.md` only, and open the others by its table.

## 2. Text that needs a rollout step first

The rule files describe the end state. Until the step is done, use the interim text, or the rule points at nothing.

| Text | Where | Needs | Interim text |
|---|---|---|---|
| `npm run check:fast` | `AGENTS.md`, `SDLC.md`, `rules/design-system` | needs rollout step 2 | "`npm run typecheck:node` or `typecheck:web`, and `npx vitest --run <path>` for the tests beside the change" |
| `npm run check` checks documents only at docs level, answers at once for unchanged code, and runs speed budgets only when relevant | `SDLC.md` § The checks | needs rollout step 2 | Leave these three statements out |
| `npm run check -- --coverage` | `SDLC.md` § The checks | needs rollout step 2 | Leave out: `npm run check` measures coverage today |
| The guard in the project settings, and everything in its two tables that is new (see section 8) | `.claude/settings.json`, `docs/claude-code/agent-guard.md` | needs rollout step 4 | Keep the old `PreToolUse`-free settings and the old guard page |
| `node scripts/ci/change-level.mjs`, `contract/risk-paths.yml` | `SDLC.md` § Risk levels | needs rollout step 5 | Choose the level by hand from the table. The end-to-end specs of the area come from `docs/testing/e2e-testing.md` § Test files |
| "Reuses the pull request result" in the queue | `SDLC.md` § The checks | needs rollout step 5 | "In full" |
| "merge when green" given in advance | `SDLC.md` § Merge | needs GitHub auto-merge, off today (step 5) | The agent waits for green, then runs `gh pr merge <n>` or the mutation in `docs/ci.md` |
| Fewer checks on a docs-level pull request; Windows checks only on risky ones; the full nightly run | `SDLC.md` § The checks | needs rollout steps 5 and 6 | "All required checks" for every level; Windows runs on every push |
| Weakened-test step in `Lint` | `docs/claude-code/agent-guard.md` | needs rollout step 7 (step 9 at the latest) | The separate Test Integrity workflow |
| `e2e/quarantine.yml` | `SDLC.md` § Tests that fail at random | needs rollout step 8 and owner decision 3 | "Propose an issue to the owner. The test keeps blocking" |
| Lint for complexity, function length, import direction and loops | not cited as enforced in the rule files | rollout step 9 | – |

**Order warning:** the proposal puts the rules in step 3 and the level script in step 5. Either merge steps 3 to 5 close
together or use the interim texts.

## 3. `CLAUDE.md`

| Current rule | Old place | New place | Reason |
|---|---|---|---|
| `SDLC.md` is imported and binding from the first step | Top | **Removed**; `AGENTS.md` says when to read it | It loaded 135 lines in each session; most matter only before a push |
| Worktrees banned; owner makes the clones | Working rules | `AGENTS.md` § One folder…; `.claude/settings.json` | Same |
| One open branch and one pull request per folder; unrelated tasks too | Working rules | `AGENTS.md` § One folder… | Changed: merge when a task is accepted (owner decision 2, option A). An earlier task still joins the open branch |
| Push once, push fixes together | Working rules | `AGENTS.md` § How a change moves; `SDLC.md` § Pull request | Same |
| Temporary files in `.local/` | Working rules | `AGENTS.md` § One folder… | Same |
| Erfana hosts agents; never claim built-in AI; the meter reads Claude Code only | Project overview | `AGENTS.md` § What is easy to get wrong; `rules/docs` (the check) | Same |
| Repository name and public | Project overview | `AGENTS.md` | Same |
| GPL, SPDX headers, `private: true` is a publish guard | Project overview | `AGENTS.md` | Same |
| `REUSE.toml`, `TRADEMARKS.md` (forks rebrand), `CLA.md` pointers | Project overview | **Removed**, except the CLA link | Findable in the repository; not needed for a change |
| Node 24+, Electron 46, bundled Node version | Project overview | **Removed**; `.nvmrc`, `package.json`, `CONTRIBUTING.md` hold them | A copy that goes stale. Needs the script change in section 10 |
| Electron is Erfana's own build | Project overview | `AGENTS.md` | Same |
| Current version line | Project overview | **Removed**; `package.json` holds it | A third copy, with its own check and release step |
| node-pty fails on Python 3.13 | Project overview | **Removed**; `CONTRIBUTING.md` § Prerequisites and `npm run doctor` have it | Duplicate |
| `main` = released code; push `develop` first (`GH006`) | Branching model | `AGENTS.md`; `rules/ci-and-scripts`; release skill § 1.5 | Same |
| `develop` = base for work | Branching model | `AGENTS.md` | Same |
| Protection details, `enforce_admins`, seven checks | Branching model | `rules/ci-and-scripts` (names); `docs/ci.md` and `contract/expected-settings.yml` (details) | Already written there |
| Delete a branch only after `MERGED` | Branching model | `SDLC.md` § Merge | Same |
| `graph`: branch from it, merge back into it, `graph` to `develop` only when ready to ship | Branching model | `AGENTS.md`; `ROADMAP.md` | Shorter. Promotion is on the "ask first" list |
| Merge `develop` into `graph` from time to time, never the reverse | Branching model | `SDLC.md` § Pull request (new base first); `ROADMAP.md` | The "never the reverse" part is covered by "ask first" |
| Commit as Qodeca noreply | Branching model | `AGENTS.md` | Same |
| `feature/<name>`, Conventional Commits | Branching model | `AGENTS.md` | Same |
| Documents by subject under `docs/` | Documentation | `rules/docs` | Same |
| Read the issues protocol first; form prefix and fields by hand; vulnerabilities private | Documentation | `AGENTS.md` table; the protocol | Same |
| Windows roadmap pointers | Documentation | `rules/docs` | Same |
| A spec is only a start plan; `registry.json` lists them | Feature specifications | `rules/docs`; `SDLC.md` § Steps of a change | Same |
| Plain CSS beside the component | Code style | `rules/design-system` | Same |
| Redact user values in logs | Code style | `rules/ipc-and-security` | Same |
| Renderer rules live in `src/renderer/CLAUDE.md` | Code style | `AGENTS.md` table | Same |
| Read the card before a UI change; decided and proposed | Design system | `rules/design-system` | Same, without "MANDATORY" |
| Tokens; square corners; what lint checks and does not | Design system | `rules/design-system` | Same |
| Design pages: tokens only, retired tokens, 13px text, no JavaScript, CSP meta | Design system | `rules/design-system` | Same; the list of retired tokens is **removed** because lint names them |
| Baked numbers and the ledger | Design system | `rules/design-system` | Same |
| Folder of a card sets its group; `deviates` marker | Design system | `rules/design-system` | Same |
| Text selection and dark-only: Theme card; nothing new in `ui-style-guide.md` | Design system | `rules/design-system` | Same |
| Condition-based waits only; page objects | Testing | `rules/testing` | Same |
| Manual cases; new feature gets a case in the same pull request | Testing | `rules/testing` | Changed: only for features that users see |
| Windows flakes; test-file split policy | Testing | `rules/testing` | Same |
| Required checks by name; `Windows checks` advisory | Continuous Integration | `rules/ci-and-scripts`; stages in `SDLC.md` | Windows on risky pull requests and nightly (owner decision 5) |
| Add a check as a step in `Lint` | Continuous Integration | `rules/ci-and-scripts` | Same |
| Design-sync also runs in Windows checks | Continuous Integration | **Removed**; `docs/ci.md` has it | A fact about a workflow, readable there |
| Run the end-to-end suite locally before an Electron change | Continuous Integration | `SDLC.md` § The checks | Changed: only the specs of the area, for risky changes. Its first reason (no E2E on CI) is gone |
| Headless by default; `--show`; macOS timing gate on the Mac | Continuous Integration | `rules/testing` | Same |
| Linux E2E job, triggers, nightly projects | Continuous Integration | **Removed**; `docs/ci.md` § Linux e2e | Duplicate |
| `visual` project never on CI | Continuous Integration | `rules/testing` | Same |
| `Secret scan` reads every ref; `.gitleaksignore` on every branch | Continuous Integration | `rules/ci-and-scripts` | Same |
| Title Case for workflow names | Continuous Integration | `rules/ci-and-scripts` | Same |
| All nine IPC entries (terminal creation, prompt send, menu layer, clipboard, outside files, Claude status, image export, page message boxes, system actions, and their gates) | IPC Contracts | `rules/ipc-and-security` | Same invariants, shorter. Kept out: which test watches the engine event, and why the find-bar view is interim (both in ADR 0011) |
| Pointers to process files | Process | `AGENTS.md` | Same |

## 4. `SDLC.md`

| Current rule | Old place | New place | Reason |
|---|---|---|---|
| The rules override skills and tools | Intro | `AGENTS.md` intro | Same |
| The stricter rule wins in a conflict | Intro | `AGENTS.md` intro | Changed: only for security. Otherwise the file closest to the code wins. The old text kept outdated heavy rules alive (Xezar) |
| No worktree | Never | `AGENTS.md`; settings | Same |
| No force-push, no history rewrite, no unasked deletion, no recursive delete outside | Never | `AGENTS.md` § Never and § Ask the owner first; the guard | Same |
| Never retry with a stronger flag; on a rejection stop, inspect, report | Never | `AGENTS.md` § Never | Same |
| Never invent a result | Never | `AGENTS.md` § Never | Same |
| Never weaken a test without saying why; invert, not delete | Never | `AGENTS.md` § Never; `SDLC.md` § Pull request; `rules/testing` | Same |
| Never special-case a test input; conflict: stop | Never | `AGENTS.md` § Never | Same |
| No lint override, no raised limit | Never | `rules/architecture` | Same |
| Never `pkill -f` | Never | `AGENTS.md` § Never; the guard | Same |
| No keys or credentials in a session | Never | `AGENTS.md` § Never | Same |
| No more access than the task needs | Never | **Removed** | Too vague to check; permissions and "ask first" cover it |
| Never publish; no direct push to a protected branch | Never | `AGENTS.md` § Ask the owner first; the guard asks | A plain ban would block the release skill |
| No agent marks, no `Signed-off-by` | Never | `AGENTS.md` § Never; `attribution` in settings | Same, now also a mechanism |
| Owner decides: release, promotion | Ask | `AGENTS.md` § Ask the owner first | Same |
| Owner decides: scope trim | Ask | `AGENTS.md` | Same |
| Owner decides: deleting a record | Ask | `AGENTS.md` | Same |
| Owner decides: account or provider | Ask | `AGENTS.md` | Same |
| Owner decides: design authority | Ask | `AGENTS.md`; `rules/design-system` | Same |
| Owner decides: MCP server or tool; pinned; two reviews | Ask | `AGENTS.md`; `rules/agent-files` | Same |
| Consent is the owner's own words | Ask | `AGENTS.md` | Shorter |
| How to ask: recommendation, risk, undo | Ask | `AGENTS.md` | Same; "flag untrusted inputs" is covered by the data rule |
| The owner manages the clones and coordinates; no lead agent | One folder | `AGENTS.md` (clones) | "No lead agent" is **removed**: step 7 removes the machinery it answers |
| A tool that needs a worktree is not used | One folder | `AGENTS.md` ("with any tool") | Same |
| A worktree you find is reported, not deleted | One folder | **Removed** | The settings stop new ones. Deleting anything outside this folder stays forbidden |
| Commit locally as you go | One folder | `AGENTS.md` § Do this without asking | Same |
| Exception for a script's throw-away clone | One folder | **Removed** | The script itself documents it (`scripts/planted-bugs/run.mjs`) |
| Work for another machine goes back to the owner | One folder | **Removed** | Follows from separate folders; no failure found |
| Do not split or stack pull requests | One folder | `AGENTS.md` (one pull request per folder) | Follows from it |
| Compare staged files with the planned scope | One folder | **Removed** | Normal behaviour; `CODE_REVIEW.md` looks at the whole diff |
| Full check before the push, from the root, in the foreground | The checks | `SDLC.md` § The checks | "Foreground" **removed**: Claude Code reports background runs |
| What `check` runs | The checks | **Removed**; `scripts/check-all.mjs` | Readable in the script |
| `test:ci` only repeats the suite | The checks | **Removed** | No rule asks for it any more |
| A check that could not run counts as failed | The checks | `SDLC.md` § The checks | Same |
| A quick partial check is not a check result | The checks | `SDLC.md` § The checks | Changed: "name the check you ran". The fast check is now the right one while working (Xezar text) |
| CI also runs `reuse lint` and gitleaks | The checks | **Removed**; `docs/ci.md` | Duplicate |
| Change script, workflow and documents together | The checks | `SDLC.md`; `rules/ci-and-scripts` | Same |
| Flaky: a rerun pass is not a pass; one rerun; no retries, skips, longer timeouts | The checks | `SDLC.md` § Tests that fail at random | Same |
| Only the owner quarantines | The checks | `SDLC.md` § Tests that fail at random | Changed: the owner says yes, the entry ends within 14 days (owner decision 3) |
| Ready: criteria with IDs, scope, no open question, confirmed assumptions | Steps | `SDLC.md` § Steps of a change; issues protocol | Changed: features only (Xezar form for handed-out tickets) |
| Ready: a bug is reproducible on the base branch | Steps | `AGENTS.md` § How a change moves, step 1 | Same |
| Plan: a way to prove each criterion; files named | Steps | `SDLC.md` § Steps of a change | "Files named" **removed** for all changes |
| Acceptance on `develop` | Steps | `SDLC.md` § Definition of done | Changed: only if the merged code differs. It did not in 17 of 17 merges |
| A spec is a start plan; no spec in tests | Steps | `SDLC.md`; `rules/docs`; `rules/testing` | Same |
| Search for existing code | Steps | `AGENTS.md`; `rules/architecture` | Same |
| Copy the project's pattern for a new setup | Steps | `rules/architecture` (reuse) | Partly; `rules/ci-and-scripts` covers scripts |
| Check a new package | Steps | `SDLC.md` § Steps of a change | Same |
| `npm ci`, never `npm install` | Steps | `AGENTS.md` § Commands; the guard | Changed: only the bare form is refused. Adding a package and the release skill need `npm install` |
| Expected values from the issue or a rule | Steps | `rules/testing` | Same |
| A recorded failing run for every behaviour test, with the regression named | Steps, Done | `rules/architecture` § Test-first; `SDLC.md` § Definition of done | Changed: bug fixes, clear rules, message contracts, data loss. For small tests it was paperwork (Xezar) |
| State the rollback when one revert is not enough | Steps | `SDLC.md` § Pull request | Same |
| Pull request names every changed test, script, workflow | Done | `SDLC.md` § Pull request | Changed: only removed or weakened tests. GitHub shows the rest (Xezar) |
| Issue linked, or why not | Done | `SDLC.md` § Pull request | "Or why not" **removed** |
| Criteria shown by ID; unverified is reported | Done | `SDLC.md` § Definition of done | Once, not twice |
| Local checks and required CI checks are green on the head | Done | `SDLC.md` § Definition of done | Same |
| Security findings are closed | Done | `SDLC.md` § Definition of done | Same |
| Changelog only at release | Done | `SDLC.md`; `rules/docs` | Same |
| Correct documents the change made wrong | Done | `SDLC.md`; `AGENTS.md` | Same |
| Self-review | Reviews | `CODE_REVIEW.md` | Changed: one review by a fresh `reviewer`, none for documents |
| Security review at a trust boundary, or when remote content is fetched at build time | Reviews | `SDLC.md`; `CODE_REVIEW.md` § Trust boundaries | Narrower for CI files. "Fetches remote content" is covered by the engine lock and trust chains |
| Architecture review and decision record | Reviews | `SDLC.md` § Steps of a change | Same |
| Passed, refused or unavailable | Merging | `SDLC.md` ("a check that did not run has not passed") | One sentence; GitHub enforces it |
| No admin merge | Merging | `AGENTS.md` § Never; the guard | Same |
| Title is a Conventional Commit | Merging | `AGENTS.md` | Same |
| Update every other open pull request after each merge | Merging | **Removed**; kept for `graph` in `SDLC.md` § Pull request | The queue tests the combined result (Xezar) |
| Delete the branch after the merge | Merging | `SDLC.md` § Merge | Same, after `MERGED` |
| Outside text is data | Untrusted input | `AGENTS.md` § Never | Same |
| No session holds all three; outside text only quoted | Untrusted input | `SDLC.md` § Work from outside the project | Same |
| Table "Read when" | End | `AGENTS.md` § Read before you touch | Rebuilt |

## 5. `AGENTS.md`

| Current rule | New place | Reason |
|---|---|---|
| Read `CLAUDE.md` and `SDLC.md` in full at the start | **Removed** | 5,068 words for Codex. `AGENTS.md` is now complete for the start |
| The checks, and what `check` runs | `SDLC.md`; the script | Duplicate |
| `lint:check` against `lint` with `--fix` | **Removed** | Readable in `package.json`; the fast check replaces both by hand |
| Type-check only the changed part; design and claims only when relevant | `npm run check:fast` | A command replaces three rules |
| `check:claims -- --update` after moved lines | `rules/docs` | Same |
| Build once, then run the specs together; Git Bash on Windows | `rules/testing` | Same |
| Ask independent questions together, up to four | `CLAUDE.md`; `AGENTS.md` | Same |
| Where things live | **Removed**, except the reading table | Claude finds folders by itself (Anthropic guide) |
| Changing a mechanism that already works | `rules/architecture` § Change the design in small steps | Same idea in two sentences |

## 6. `CODE_REVIEW.md` and `docs/claude-code/sdlc-details.md`

| Current rule | Old place | New place | Reason |
|---|---|---|---|
| Name file and line; separate question from defect | Review, intro | `CODE_REVIEW.md`; `reviewer` | Same |
| Tokens, `deviates`, card promotion | Always check | `CODE_REVIEW.md` § What lint does not catch; `rules/design-system` | Same |
| Panel ids, paths, gates, boundary, autosave | Always check | `CODE_REVIEW.md`; `src/renderer/CLAUDE.md` | Same |
| Redaction, schema, sender | Always check | `CODE_REVIEW.md`; `rules/ipc-and-security` | Same |
| SPDX header | Always check | **Removed** from the review | `npm run check:headers` finds it |
| Trust boundaries | Review | `CODE_REVIEW.md` § Trust boundaries | Changed: every workflow and check script was listed; now only permissions, triggers, required checks, signing and skip decisions. Browser, menu layer and stored keys added. `.claude/settings.local.json` is **removed**: Git ignores it, so no pull request can change it |
| Architecture, test-first, smells and who fixes them | – | `rules/architecture`; `CODE_REVIEW.md` | **New** (owner's third addition) |
| Blocking and non-blocking questions; criteria in the issue | Tickets and specs | Issues protocol § What a feature issue holds | Same |
| The owner may waive a readiness item | Tickets and specs | **Removed** | The list applies to features only |
| A spec is optional, and what it may hold | Tickets and specs | `rules/docs` (start plan only) | The list of contents is **removed**: the acceptance criteria in the issue decide |
| Labels describe the work | Tickets and specs | Issues protocol § Available labels | Same |
| Designing, building, who decides, checks, ignore the plugin check | Design system | `rules/design-system` | Same |
| Security reviewer reads `SECURITY.md` first | Security and CI | `CODE_REVIEW.md`; `security-auditor` | Same |
| Four workflow rules | Security and CI | `rules/ci-and-scripts` | Same |
| Agent config on an outside branch is untrusted | Agent configuration | `SDLC.md` § Work from outside the project | Same |
| Only trusted people start agents | Agent configuration | **Removed** | No agent can act on it |
| No hidden characters | Agent configuration | `rules/agent-files` | Same |
| Release rules, after release, bad release, hotfix | Release and hotfix | Release skill § Release rules; hotfix also in `SDLC.md` | Same |
| Version line in `CLAUDE.md` at release | Release and hotfix | **Removed** | The line is gone |
| Process change with its config; one place per fact; "the owner" | Changing this process | `rules/agent-files` | Same |
| Keep `SDLC.md` small; it always loads | Changing this process | `rules/agent-files` (limit on the always-loaded pair) | `SDLC.md` no longer loads always |
| A mechanism for what cannot be undone | Changing this process | `rules/agent-files`; guard page § What only the text protects | Same |
| Near miss: note and mechanism | Changing this process | `rules/agent-files` | Same; the note goes in the pull request |
| `erfana-engine` has a copy | Changing this process | `rules/agent-files` | Same |
| Project facts (product, stack) | Project facts | **Removed** | Duplicate of `package.json`. Needs the script change in section 10 |
| Guards table | Guards | Guard page | Corrected: `develop`, `graph` and `main` each have a rule against force push and deletion without bypass (`contract/expected-settings.yml`) |
| Known gaps: worktree wording in the Windows VM scripts | Known gaps | **Removed**; fix the comments in step 7 | A defect list, not a rule |
| Known gaps: dead design anchor in the release skill | Known gaps | Fixed in the draft skill | – |

`docs/claude-code/sdlc-details.md` is deleted.

## 7. Nested files and other documents

| Current rule | New place | Reason |
|---|---|---|
| `src/renderer/CLAUDE.md`: all eight topics | Same file, 903 to 541 words | Same rules in short bullets. The numbers for shortened ids, the outer error layers and the lint rule's exempt files are left to the code and `docs/ui-components.md` |
| HTML preview panel file: 5,849 words | Same file with rules only (1,288 words), plus the new `docs/html-preview/panel-internals.md` with the old text word for word, except the first paragraph and corrected links | Anthropic: long files are followed less well. Nothing is lost |
| Dialog file | Same; two headings lose "MUST" and "mandatory" | No emphasis |
| `src/main/services/CLAUDE.md`, `Transcription/CLAUDE.md` | **Unchanged**, no draft | Specific to their folder and short |
| Issues protocol, 251 lines | 134 lines: labels, forms and the command example word for word | The four "DO / DO NOT" patterns became five bullets. Changed: an approved plan that includes an issue is enough (owner's earlier feedback) |
| Pull request template: 10 checkboxes | One checkbox for `npm run check` and optional lines | The old list named commands that `check` runs. "No secrets" and "Conventional Commits" are checked or written elsewhere |

## 8. Settings, guard and release skill

| Current | New | Reason |
|---|---|---|
| Worktree refusals | Same | – |
| No `attribution` entry | `attribution` switched off for commits, pull requests and session links | Makes "no agent marks" automatic for every Claude session here, not only the owner's |
| Guard installed on Windows by hand (`install.ps1`, managed settings) | `PreToolUse` hook in the project settings | Works on every machine. Remove the old install, or it refuses the release commands that should ask. **Cost:** agents can edit the project settings, while a standard Windows user cannot edit the managed ones. A change to them is therefore on the trust-boundary list |
| Guard refuses pushes to `develop`, `main`, `graph`, release tags and `gh release` changes | Asks the owner | The release skill needs them. Anthropic's hook page says that a hook's "ask" goes to the permission prompt in auto mode, and that an unattended `-p` run without anyone to answer denies it. Not tried here |
| Guard refuses approval labels and `approve/*` tags | **Removed** | Those labels no longer exist in the label list; the tags belong to the retired operating model |
| Guard refuses secrets, rulesets, settings, workflow on/off, admin merges | Same | – |
| – | New refusals: push without a green check, `pkill -f`, bare `npm install`, every force-push spelling | Proposal § 8.3 |
| "Put it in the Owner queue in `.local/autopilot.md`" | **Removed**: report it to the owner | Part of the retired operating model |
| Release skill starts from phrases such as "release Erfana" | `disable-model-invocation: true`: only the typed command | Owner-only releases become automatic. **Side effect:** saying "cut a release" no longer starts it |
| Skill bumps and commits the `CLAUDE.md` version line | **Removed** from the skill and its pre-flight guide | The line is gone |
| – | Release gate: green nightly, full E2E in both virtual machines, timing on a real Mac, visual and manual tests | Proposal § 3.2; replaces the per-change full suite |

## 9. Agents in `.claude/agents/`

| Agent | Verdict | Reason |
|---|---|---|
| `code-reviewer`, `refactoring-advisor` | Merged into `reviewer` | Two reviewers with generic lists. Limits such as "50 lines" and "300 lines" move to lint (step 9) |
| `security-auditor` | Rewritten | It listed general web risks (SQL, XML). Now: attacker, path, harm, and the project's own promises |
| `code-implementer` | **Removed** | The main agent does this. It forbade "while I'm here" improvements, against the new smell rule |
| `solution-architect` | **Removed** | Plan mode does this. It also assigned work to other agents |
| `test-writer` | **Removed** | Separates tests from code, against test-first, and set a coverage target of its own |
| `bug-investigator`, `codebase-explorer` | **Removed** | The built-in `Explore` agent and the main agent do this |
| `diff-summarizer`, `docs-updater`, `project-documenter` | **Removed** | Small jobs with rules that are now in `AGENTS.md` and `rules/docs` |
| Three release agents | Kept; shorter descriptions; the version-line text corrected in `release-quality-runner` | Descriptions load in every session |

## 10. Changes outside the rule files that step 3 must include

| File | Change |
|---|---|
| `scripts/check-version-drift.mjs` and its test | Remove the two `CLAUDE.md` rows and the `sdlc-details.md` row from `CLAIMS`. Keep `app` out or point it at a user page: no document would state the app version any more |
| `scripts/design-authority.test.mjs` | The test "CLAUDE.md sends UI work to docs/design-system/ first" must read `AGENTS.md` |
| `docs/user-guide/claims.json` | Entries `claude/t01`, `t03`, `t04`, `t05`: the quoted sentences are gone. Mark them `removed`; `docs-ci/t03`, `t04`, `t08` and `t10` prove the same facts. `t02` is already `removed` |
| `scripts/check-links.mjs` | `SCOPE_FILES`: add `AGENTS.md`, `SDLC.md`, `CODE_REVIEW.md` and `.claude/rules/` |
| `scripts/redteam/items/guard-items.test.mjs`, `scripts/redteam/items/merge-guard.mjs`, `scripts/redteam/lib/guard-probe.mjs` and its test, `docs/testing/redteam-suite.md` | They name the guard. Check them when it learns to ask (step 4) or when the suite goes (step 7) |
| `contract/protected-paths.yml`, `scripts/safety/protected-paths.test.mjs` | Listed names still exist. Step 7 decides about the scripts |
| Citations of `SDLC.md` § One folder, one branch, one pull request | Now in `AGENTS.md`: `docs/windows/contributing.md:20`, `docs/testing/e2e-windows-vm.md:129` (with anchor), `docs/testing/e2e-testing.md:135`, `docs/testing/agent-supervisor.md:3`, `docs/testing/ai-agent-operating-model.md:3`, `scripts/planted-bugs/run.mjs:8` |
| Citation of `SDLC.md` § Never | Now in `AGENTS.md`: `docs/features/138-user-guide.md:499` |
| Citations of `CLAUDE.md` § Branching model | `contract/expected-settings.yml:111`, `docs/testing/m1-check-first.md:30` |
| Citations of `CLAUDE.md` § Design system | `src/renderer/src/components/Comments/overlay/CommentOverlayLayer.css:8`, `docs/design-system/README.md:12` |
| Citations of the HTML preview `CLAUDE.md` | `Toast/toastPlacement.ts:17` cites "§ Toasts stay put", now a section of `panel-internals.md`. Check the other code comments that name `CLAUDE.md` |
| Citations of § The checks and § Steps of a change | Still valid: both headings stay in `SDLC.md`. Exceptions: `docs/ci.md:172` and `docs/testing/e2e-troubleshooting.md:22` mean the rerun and time-out rule, now § Tests that fail at random |
| `docs/README.md:128` and `:190` | Describe the old guard and name `sdlc-details.md`; also add `panel-internals.md` to the index |
| `CONTRIBUTING.md` § Quality gates and the checklist | Replace the command list with `npm run check`. Two claims (`contributing/t01`, `t02`) quote this file |
| `docs/ci.md`, `docs/testing/flake-ledger.md` | Quarantine text, and decision 10 "no parking" for a core test, contradict the new quarantine rule |

## 11. Lines that depend on an open owner decision

| Decision | Written as | If the owner chooses the other option |
|---|---|---|
| 1. Full suite on the pull request, reuse in the queue | A | Change the last two table rows in `SDLC.md` § The checks |
| 2. Merge each finished task | A | `AGENTS.md` § One folder…: "Collect all current tasks, then push once" |
| 3. Quarantine for 14 days | A | `SDLC.md` § Tests that fail at random: keep only the first three bullets and "propose an issue" |
| 4. Retire the agent-team machinery | A | Nothing in the rule files |
| 5. Windows checks on risky pull requests and nightly | A | One cell in `SDLC.md` § The checks |
| New: the owner says yes to each merge | Yes, also in advance | Operating-model decisions 52 and 62 let the agent merge every green pull request alone. To keep that, move "A merge" from "ask first" to "without asking" |

## 12. Corrections after the critique

These rows win over the sections above.

| Text | Now |
|---|---|
| Owner's yes for each merge | Not required (decisions 52 and 62 stay), except when the owner asked to try the change |
| Merge queue wording in `SDLC.md` and `AGENTS.md` | Written for "queue off". If the queue stays on, `SDLC.md` § Merge must say that `gh pr merge <n>` queues the pull request |
| Docs level | No longer includes the rule files, skills or agents |
| Risk level | Always for the whole branch, never the last push |
| Clipboard, prompt and id rules | Also in `src/renderer/CLAUDE.md`, because the IPC rule file does not load there |
| Review record | Required in the pull request |
| Reuse of a pull request result in the queue | Dropped from the plan |
| `SDLC.md` at the session start | `CLAUDE.md` imports it, so it also loads again after compacting (owner's comment, 31 December). Rows in sections 3, 4 and 5 that say "no longer loads" are out of date |
| Size limit | `rules/agent-files`: 260 lines and 2,700 words for the three files together |
| Reviewer models | `reviewer` and `security-auditor` run on Fable (owner's comment, 31 December) |
| Code smells | Every smell the review finds is fixed in the same pull request. Only a fix that changes a public contract goes to the owner |
| Risk level | Chosen by hand from the table until the script exists (wave 3) |
| Weakened tests | The `reviewer` reports them; the Test Integrity workflow goes away. The row in section 2 is out of date |
| Decision numbers in section 11 | They follow the old proposal. The numbers in `docs/claude-code/faster-sdlc-plan.md` count |
