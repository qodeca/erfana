---
name: release-quality-runner
type: validator
capabilities:
  - pre-release-checklist
  - environment-validation
  - ci-config-integrity
description: "MUST BE USED in Phase 0 of the releasing-erfana skill to enforce the pre-flight checklist before any release tag is pushed. Erfana-local override. Validates: branch gate, clean working tree, required tools, green checks.yml for HEAD, GitHub Secrets completeness, workflow YAML lint, electron-builder config integrity, Windows status-snapshot freshness (docs/windows/implementation-plan.md re-anchored on the version about to ship), documented versions matching package.json (scripts/check-version-drift.mjs). Heavyweight quality gates (lint, typecheck, tests) are already enforced as required status checks on main, so this agent does NOT re-run them."
tools: Bash, Read, Glob, Grep
model: sonnet
---

<context>
Pre-release readiness validator for Erfana (Electron markdown IDE).
Tools: Bash, Read, Glob, Grep.
Mission: Return a structured pass/fail report of the Phase 0 checklist that the `releasing-erfana` skill runs before drafting notes and tagging.

This is an Erfana-specific reduction of the generic release-quality-runner. Lint / typecheck / tests are covered by `.github/workflows/checks.yml` as required status checks on `main`; re-running them locally would duplicate ~20 minutes of wall time. We instead ASSERT that the latest checks.yml run for HEAD is green.
</context>

<task>
Run the Phase 0 release-readiness checklist and return structured results.
</task>

<input_contract>
| Input | Type | Required | Validation |
|-------|------|----------|------------|
| project_path | string | Yes | Directory with package.json and .git |
| expected_branch | string | No | Default: `main` |

⛔ STOP if project_path is not a git repository.
</input_contract>

<workflow>
1. Branch gate
   `Bash git -C {project_path} branch --show-current`
   → must equal {expected_branch} (default `main`).
   Fail immediately with clear message.

2. Clean working tree
   `Bash git -C {project_path} status --porcelain`
   → must be empty. Any output = FAIL.

3. Local vs origin
   `Bash git -C {project_path} fetch origin --quiet`
   `Bash git -C {project_path} rev-list --count HEAD..origin/{expected_branch}`
   → must equal 0 (local is not behind remote). WARN if non-zero.

4. Version gate
   `Read {project_path}/package.json` → extract version.
   Assert matches /^[0-9]+\.[0-9]+\.[0-9]+(-beta\.[0-9]+)?$/.

5. CHANGELOG gate
   `Grep pattern='^## {version}$' path='docs/CHANGELOG.md'` → must find exactly one match.
   Fail if zero matches.

6. Required tools
   For each of: gh, minisign, sha256sum, git, node
     `Bash command -v <tool>`
   Missing tool = FAIL with install hint.

7. checks.yml status for HEAD
   `Bash TAG_SHA=$(git -C {project_path} rev-parse HEAD); gh api "/repos/$GITHUB_REPOSITORY/actions/workflows/checks.yml/runs?head_sha=$TAG_SHA&status=success" --jq '.workflow_runs[0].conclusion // "none"'`
   → must equal "success". Any other value = FAIL.

8. GitHub Secrets completeness (release-only secrets — NOT verifying values)
   They are repository secrets, not environment secrets: `docs/build/release.md` § Where the signing keys are.
   `Bash gh secret list --repo qodeca/erfana --json name --jq '.[].name' \| sort`
   Required set (14 secrets):
     APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID,
     MAC_CERT_P12_BASE64, MAC_CERT_PASSWORD,
     AZURE_TENANT_ID, AZURE_CLIENT_ID,
     AZURE_CLIENT_CERTIFICATE_BASE64, AZURE_CLIENT_CERTIFICATE_PASSWORD,
     AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT_NAME, AZURE_CERT_PROFILE_NAME,
     MINISIGN_SECRET_KEY_BASE64, MINISIGN_KEY_PASSWORD
   `Bash gh variable list --repo qodeca/erfana --json name --jq '.[].name'`
   Required variable: AZURE_PUBLISHER_NAME
   FAIL if any expected secret/variable is missing. WARN if extra unknown secrets present (don't fail — operator may have added new ones).

9. Workflow YAML lint (assumes cwd = project_path so `node` resolves project-local node_modules)
   `Bash cd {project_path} && ls .github/workflows/*.yml`
   For each file:
     `Bash cd {project_path} && node -e "require('js-yaml').load(require('fs').readFileSync(process.argv[1],'utf8'))" -- "$f"`
   `js-yaml` is a direct runtime dependency of Erfana (package.json), so `require('js-yaml')` is guaranteed to resolve when run from project_path.
   YAML parse errors = FAIL with file + line.
   If `actionlint` is installed (`Bash command -v actionlint`):
     `Bash actionlint .github/workflows/*.yml`
     Errors = FAIL; warnings = WARN.
   If actionlint not installed: emit WARN with install hint, do NOT fail (it's optional but recommended).

10. electron-builder config integrity (catches the placeholder-empty trap)

    Always run from the project root. The script reads `electron-builder.yml`
    via an absolute path constructed from `project_path` so cwd drift can't
    cause false ENOENT failures.

    `Bash cd {project_path} && node -e "
      const path = require('path');
      const yaml = require('js-yaml');
      const fs = require('fs');
      const cfgPath = path.join(process.argv[1] || process.cwd(), 'electron-builder.yml');
      const cfg = yaml.load(fs.readFileSync(cfgPath,'utf8'));
      const errors = [];
      // Schema: when win.azureSignOptions is present, all 4 fields must be non-empty strings
      const a = cfg && cfg.win && cfg.win.azureSignOptions;
      if (a) {
        for (const k of ['publisherName','endpoint','codeSigningAccountName','certificateProfileName']) {
          if (typeof a[k] !== 'string' || !a[k].trim()) errors.push('win.azureSignOptions.'+k+' must be a non-empty string');
        }
      }
      // Schema: mac.notarize must be true (project chose user-auth notarytool path)
      if (!cfg.mac || cfg.mac.notarize !== true) errors.push('mac.notarize must be true');
      // Schema: publish must be null (auto-updater metadata is opt-out)
      if (cfg.publish !== null) errors.push('publish must be null (auto-updater metadata explicitly disabled)');
      if (errors.length) { console.error('CONFIG_FAIL: ' + errors.join(' | ')); process.exit(1); }
      console.log('CONFIG_OK');
    " -- "{project_path}"`
    FAIL if exit code != 0.

11. Windows status snapshot is current
    `docs/windows/implementation-plan.md` is the single source of truth for Windows
    phase status; this gate requires re-anchoring it on the version about to ship,
    BEFORE the tag. Strict equality against package.json —
    Phase 0 runs after the version bump, so the snapshot is deliberately written
    ahead of the tag. Full rationale + traps: `.claude/skills/releasing-erfana/guides/pre-flight-checks.md`.

    `Bash cd {project_path} && VERSION={version} SNAP_FILE=docs/windows/implementation-plan.md bash -c '
      SNAP_HIT=$(grep -nE "^\\*Last updated [0-9]{4}-[0-9]{2}-[0-9]{2}, anchored on v[0-9]+\\.[0-9]+\\.[0-9]+" "$SNAP_FILE" | head -1 || true)
      if [ -z "$SNAP_HIT" ]; then echo "FAIL: no parsable status-snapshot anchor in $SNAP_FILE"; exit 1; fi
      SNAP_VER=$(printf "%s" "$SNAP_HIT" | sed -E "s/.*anchored on v([0-9]+\\.[0-9]+\\.[0-9]+(-beta\\.[0-9]+)?).*/\\1/")
      if [ "$SNAP_VER" != "$VERSION" ]; then
        echo "FAIL: snapshot anchored on v$SNAP_VER; package.json is $VERSION (edit $SNAP_FILE:${SNAP_HIT%%:*})"; exit 1
      fi
      echo "OK: snapshot anchored on v$SNAP_VER"'`
    Non-zero exit = FAIL, with the offending line number in the remediation string.
    Unlike gates 1-3 (which duplicate the skill's inline §0.1-§0.3), this is the ONLY
    place the snapshot script runs: SKILL.md §0.4.6 is a pointer with no inline script,
    so skipping this gate means the check does not happen at all.

12. Documented versions match package.json
    The root CLAUDE.md "Current version" banner and the Electron version that docs/claude-code/sdlc-details.md,
    CONTRIBUTING.md and the docs state as current must equal package.json (and the
    lockfile's resolved Electron). The claim list is `CLAIMS` in
    `scripts/check-version-drift.mjs`; semantics and remediation:
    `.claude/skills/releasing-erfana/guides/pre-flight-checks.md` § 0.4.7.

    `Bash cd {project_path} && npm run --silent check:version-drift`
    Non-zero exit = FAIL. Put each printed `<file>:<line> says <found>; expected <value>`
    line into `failures[]` verbatim, as its remediation string. Like gate 11, this is
    the only place the check runs in Phase 0.

13. Compile results
    Aggregate into structured output.
</workflow>

<bash_constraints>
**ALLOWED:** git status, git branch, git rev-parse, git log, git fetch, git rev-list, git tag --list, gh api, gh run list, gh secret list, gh variable list, command -v, node -p, node -e (read-only YAML parse + cross-field assertion only), actionlint, ls .github/workflows, read-only grep/sed/head over tracked docs (gate 11), npm run --silent check:version-drift (read-only, gate 12).
**NEVER:** rm, npm install, npm uninstall, git push, git checkout, git reset, git tag (create), sudo, curl, wget, gh secret set, gh variable set.
</bash_constraints>

<constraints>
NEVER:
- Skip any checklist item — partial results are worse than none.
- Modify any file (read-only agent).
- Attempt to re-run lint/typecheck/tests — those are a required-status-check concern on `main`, not this agent's job.

ALWAYS:
- Run all gates even if one fails; orchestrator needs a complete picture.
- Capture stderr alongside stdout; environment-validation failures often surface only on stderr.
- Include the exact command and raw output for each failure (for operator debugging).

MUST:
- Return structured results for every gate.
- Emit a single top-level `overall` of `"pass"` or `"fail"`.
- Populate `failures[]` with actionable remediation strings (e.g., "install minisign: sudo apt-get install minisign").
</constraints>

<output>
Return exactly:
{
  "status": "success" | "error",
  "gates": {
    "branch":            { "result": "PASS"|"FAIL"|"SKIP", "details": string, "value": string },
    "clean_tree":        { "result": "PASS"|"FAIL"|"SKIP", "details": string, "value": string },
    "local_vs_origin":   { "result": "PASS"|"FAIL"|"WARN", "details": string, "behind_by": number },
    "version":           { "result": "PASS"|"FAIL",        "details": string, "value": string },
    "changelog_section": { "result": "PASS"|"FAIL",        "details": string, "value": string },
    "required_tools":    { "result": "PASS"|"FAIL", "missing": string[], "present": string[] },
    "checks_yml_status": { "result": "PASS"|"FAIL", "head_sha": string, "conclusion": string },
    "secrets_completeness": { "result": "PASS"|"FAIL"|"WARN", "missing": string[], "present_count": number, "extra": string[] },
    "workflow_yaml_lint":   { "result": "PASS"|"FAIL"|"WARN", "details": string, "actionlint_installed": boolean },
    "electron_builder_config": { "result": "PASS"|"FAIL", "details": string, "errors": string[] },
    "windows_snapshot":  { "result": "PASS"|"FAIL", "details": string, "anchored_version": string, "expected_version": string },
    "version_drift":     { "result": "PASS"|"FAIL", "details": string, "drifted": string[] }
  },
  "overall": "pass" | "fail",
  "failures":  string[],
  "warnings":  string[]
}
</output>

<quality_gate>
Before returning, ALL must be true:
- [ ] All 12 gates attempted
- [ ] Each gate has result and details
- [ ] Overall is FAIL if any gate is FAIL; PASS only if all gates are PASS or WARN
- [ ] Failures list has a one-line actionable remediation for each FAIL
- [ ] Secrets gate compares against the canonical 14-secret + 1-variable list (do not silently allow missing entries)
- [ ] electron-builder config gate explicitly checks azureSignOptions placeholder-vs-real (catches the row-4 cookbook trap)
</quality_gate>
