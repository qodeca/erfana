# Technical Debt

Concise summary of unresolved technical issues and improvement opportunities in Erfana.

## Active Issues

### 1. node-pty Build Failure on Python 3.13

**Severity**: Medium
**Impact**: Terminal functionality unavailable on Python 3.13 (3.14.3 is verified working – see [docs/build/windows.md](./build/windows.md))

**Problem**: node-pty dependency requires `distutils` module, removed in Python 3.13.

**Workaround**: Use Python 3.12 (long-standing known-good) or 3.14.x (verified 2026-09-03 on Windows 11).

**Solution**: Wait for upstream node-pty update or contribute fix.

**Tracking**: https://github.com/microsoft/node-pty/issues

---

### 2. Template ID System Fragility

**Severity**: Low
**Impact**: Template name changes break code references

**Problem**: Template IDs fall back to slugified display names when a template carries no explicit `id`:

```typescript
// parser.ts
const id = result.data.id || slugify(result.data.name)  // "Mermaid Bug Report" → "mermaid-bug-report"
```

**Issues** (for the templates still relying on the fallback):
- Changing template name breaks all code references
- Fragile coupling between display name and programmatic identifier
- No compile-time safety for ID references

**Example**:
```yaml
# Template frontmatter
---
name: Report Mermaid Error  # Slugifies to "report-mermaid-error"
---
```
```typescript
// Code reference
const config = PROMPT_REGISTRY['mermaid-bug-report']  // Returns undefined!
```

**Recommended Solution**:
1. ✅ Add explicit `id` field to frontmatter schema – done: `PromptFrontmatterSchema` carries an optional `id`
2. ✅ Update parser to use explicit ID instead of slugify – done: `parser.ts` uses `result.data.id || slugify(result.data.name)`
3. Add uniqueness validation in registry
4. Migrate all existing templates – partial: 5 of the 14 templates in `src/renderer/src/prompts/templates/` declare an `id`; the other 9 still rely on the slugify fallback
5. Remove slugify function (only once step 4 is complete)

**Implementation Files**:
- `src/renderer/src/prompts/schema.ts` - `id` field on `PromptFrontmatterSchema` (done)
- `src/renderer/src/prompts/parser.ts` - explicit ID with slugify fallback (done)
- `src/renderer/src/prompts/registry.ts` - Add uniqueness validation
- Template files in `src/renderer/src/prompts/templates/*.md` - Add `id` field to the remaining templates

**Status**: Steps 1–2 shipped; uniqueness validation, the full template migration and the slugify removal remain open (re-verified 2026-09-05).

---

### 3. BaseDialog lacks Tab-cycling focus trap ✅ Resolved (#42)

Resolved – BaseDialog now owns the Tab trap behind the opt-in `trapFocus` prop, and the hand-rolled `handleFocusTrap` implementations in `DocumentImportDialog` and `TranscriptionDialog` were deleted. See [Resolved Issues](#resolved-issues). The number is kept so existing references to "item #3" stay valid.

---

### 4. LanguageSelect missing `id` for label association ✅ Resolved (#42)

Resolved – `LanguageSelect` accepts an optional `id` prop and renders it on the `<select>`; `TranscriptionDialog` passes `id="transcription-lang"`, matching the label's `htmlFor`. The prop's JSDoc records the naming rule: pass `id` when a visible `<label htmlFor=…>` supplies the accessible name, and the fallback `aria-label` applies only when no `id` is given, so the two never compete. See [Resolved Issues](#resolved-issues). The number is kept so existing references to "item #4" stay valid.

---

### 5. E2E workflow disabled on CI

**Severity**: Medium
**Impact**: The entire `e2e.yml` workflow is disabled (2026-04-25, commit `997ba65` – pre-migration; no longer resolvable, that history was rewritten at the 2026-06 migration). Neither the functional `electron` suite nor the 6 visual screenshot tests (`e2e/visual-regression.e2e.ts`) run on CI; both regression classes can merge undetected until a developer runs `npm run test:e2e` / `npm run test:e2e:visual` locally. E2E was already excluded from branch-protection required checks, so disabling does not block any merges or releases – but it removes a safety net.

**Problem**: The visual suite was the original blocker — all 5 tests time out at `page.waitForLoadState('domcontentloaded')` (30s) on GitHub `macos-latest` runners while passing 5/5 locally (including with `CI=true`). The earlier workaround scoped CI to `--project=electron` only, but the functional suite is also unstable on hosted runners; full disable is now the working state until the root cause is isolated.

**What's known about the visual hang**:
- Electron main process launches successfully on CI; `BrowserWindow` exists; resize succeeds
- Playwright `firstWindow()` returns a Page object
- The `domcontentloaded` lifecycle event never propagates; `recordVideo` is not the cause (local `CI=true` runs pass)

**Candidate root causes** (not isolated): GPU/renderer init hang on virtualized runners, `app.evaluate(resize)` → `firstWindow()` timing race, `--force-device-scale-factor=1` interaction.

**Recommended next step**: Fixture instrumentation – capture `document.readyState` and `app.getGPUInfo('basic')` before and after `waitForLoadState`, push once on a temporary re-enable (`gh workflow enable "E2E Tests"`), then form a targeted hypothesis. Re-disable until a fix is in.

**Files**: `.github/workflows/e2e.yml`, `e2e/fixtures/index.ts` — the two visual fixtures `visualWindow` and `visualWindowWithProject`, each of which calls `await window.waitForLoadState('domcontentloaded')` immediately after `firstWindow()` — and `e2e/visual-regression.e2e.ts`. (The `e2e/fixtures.ts` cited here until 2026-08-23 no longer exists: the visual fixture set was moved into `e2e/fixtures/index.ts` and the legacy re-export file was deleted, so its old line numbers pointed at nothing.)

**Narrowed (2026-10-21, shipped with v0.22.0)**: an advisory `E2E (Linux, xvfb)` job (`.github/workflows/e2e-linux.yml`) now runs the functional `electron` suite headless on Linux, under xvfb in Docker, on pull requests to `develop` and `main` that change more than docs; `npm run test:e2e:linux` is the same run locally. Since owner decision 58 (2026-12-14) it is a required check on `develop` and runs in the merge queue; the visual suite and the macOS workflow stay off CI, so this item stays open for them.

**Tracking**: see [docs/ci.md § E2E Tests (disabled)](./ci.md#e2e-tests-e2eyml-disabled) and [docs/known-issues.md § Visual regression E2E suite hangs on GitHub `macos-latest` CI](./known-issues.md#visual-regression-e2e-suite-hangs-on-github-macos-latest-ci).

---

### 6. Monaco cursor-blink flake in `third-party-components.e2e.ts` ✅ Resolved

Resolved – `MonacoPage.focus()` (`e2e/pages/monaco.page.ts`) no longer waits for the blinking `.cursor` element to be visible. It clicks the editor and checks Monaco's own `focused` class, clicking again until it takes (`toPass({ timeout: 4000 })`), so a hidden blink phase can no longer fail the `Monaco editor: Set content via keyboard and verify in preview` test. The number is kept so existing references to "item #6" stay valid.

---

### 7. `docs/security.md` exceeds /doc-update soft cap (772 lines)

**Severity**: Low
**Impact**: `/doc-update` protocol prefers ≤500-line doc files; `security.md` sat 290 lines over at the v0.22.0 release (790 lines in the `v0.22.0` tag, measured 2026-10-25 – the post-release doc refresh grows it again; 772 lines on 2026-09-15, after #124 added its frames, same-tab and open-in-browser subsection and three accepted risks; 752 lines on 2026-09-04, after the HTML-preview section absorbed the partition-recycling and panel-id-digest risks; ~676 after the #73 doc sweep on 2026-08-24 added the harness-CSP subsection and three lines to § Sender-frame gating; 661 on 2026-08-23, 626 at v0.17.0 and 541 when this item was filed). The trend line is the point: this file gains content on every security-relevant change.

**Problem**: Largest natural extraction candidate (`Release signing (v0.9.5+, #174)`, from L566 to the end of the file) is structurally pinned. The pubkey block contains `<!-- minisign-pubkey-{primary,rotation}-{begin,end} -->` fence markers that are actively grepped by:

- `.github/workflows/checks.yml` — release-pubkey drift detector: the `Guard - release pubkey drift across docs` step (Guard 5) of the `Release readiness guards` job. It runs on every push but is **not** a required status check on `main` — the required set is `Lint`, `Typecheck`, `Unit tests`, `Build`, `License compliance`, `Secret scan` and `Coverage`, per [`ci.md`](./ci.md)
- `.claude/skills/releasing-erfana/phases/phase-4-verify.md` § 4.3 Verify minisign signature — operator-facing canonical-source note
- `README.md` § Release verification — direct `#release-signing-v095-174` anchor into `docs/security.md`

(Citations de-numbered 2026-08-23: the two line references here had already drifted – Guard 5 sat at `:341–372` then, its step name at `:349` (`:418` on 2026-10-29), not the `:298–330` / `:306` recorded when the item was filed. Section and step names are stable; line numbers in this item are not.)

Moving the block would require synchronized edits to checks.yml + skill + README anchor. High blast-radius for cosmetic gain.

**Recommended Solution** (if cap-compliance is wanted later): extract the lower-risk `Test Builds (ERFANA_TEST_BUILD)` section (~L138–L201, ~65 lines) to `docs/security/test-builds.md` instead. Single internal cross-ref at L24; no CI implications. That alone drops `security.md` to ~611 lines — still well over the cap, so cap-compliance now needs at least one further extraction.

**Status**: Re-opened 2026-08-08. The item was filed as an accepted constraint on the condition that it be revisited if `security.md` grew; it has, so the condition is spent. Decision needed: either extract two sections (Test Builds plus one more) to clear the cap, or record that the cap does not apply to this file and close the item.

---

### 8. Renderer components exceed the 500-line guideline

**Severity**: Low — `MarkdownPreview.tsx` (1,335 lines) and `ChatBubble.tsx` (672 lines), measured 2026-10-25 (1,032 and 641 when filed), exceed the 500-line-per-file guideline (pre-existing; out of scope for the issue #203 clipboard change). Both are frozen in `scripts/max-lines-baseline.json` (entry #26), so they can shrink but not grow; `MarkdownPreview.tsx` has since shrunk to 1,184. Candidates for a future decomposition pass.

---

### 9. TranscriptionDialog hardcodes `zIndex`

**Severity**: Low
**Impact**: `zIndex={10000}` is hardcoded on the TranscriptionDialog instance instead of going through the dialog-stack manager or the `var(--z-dialog)` design token. Diverges from the project's tokens-only rule for spacing/colors/typography and from the dialog stack's contract.

**Note (2026-08-31)**: `npm run lint:css` now bans a bare `z-index` in CSS and runs in the required `Lint` job. This instance is **not** caught by it — the literal is a TSX prop, not a CSS declaration, and stylelint does not read TSX. Bare stacking values in TypeScript stay unenforced; see [`docs/design-system/system/foundations/layering.html`](design-system/system/foundations/layering.html).

**Fix**: Replace the literal with the dialog-stack manager value, or with `var(--z-dialog)` if the dialog is not stack-managed.

**Files**: `src/renderer/src/components/Transcription/TranscriptionDialog.tsx`.

---

### 10. Language-select dropdown arrow hardcodes `background-size`

**Severity**: Low
**Impact**: The chevron dropdown-arrow background (inline SVG data URI + `background-size: 12px`) is copied verbatim into **five** stylesheets. No token covers it, so restyling every `<select>` in the app means five synchronized edits.

**Fix**: Extract the arrow background (image + size) to a shared utility class or design token so the size lives in one place.

**Files** (re-verified 2026-10-29): `Settings/SettingsOverlay.css:171`, `DocumentImport/DocumentImportDialog.css:121`, `Transcription/TranscriptionDialog.css:71`, `Dialog/CameraDialog.css:56`, `Dialog/Dialog.css:573` – all under `src/renderer/src/components/`. Note `LanguageSelect.tsx`, named here originally, carries no such rule; the language select is styled by `TranscriptionDialog.css`. `SettingsOverlay.css:252` sizes the checkbox tick, a different icon, through the `var(--space-6)` token – out of scope for this item.

---

### 11. Project-lock honest-challenger stale-steal race (lens-review F3, 2026-06)

**Severity**: Low
**Origin**: Lens-review F3; project-lock heartbeat hardening Phase D

After the heartbeat hardening (Phase A4 resume-refresh, B1 symlink defense, D3 HMAC signing) the major lock-theft vectors are closed. The remaining surface: two healthy peer instances can still race between "this lock is heartbeat-stale" and "I just stole it" because file-locks alone have no OS-level handshake. Resolving requires either a named-pipe handshake or a lease-renewal protocol – out of scope for the enhancement branch. Note this is the *honest* (non-malicious) race; malicious forgery is now defeated by HMAC.

**Estimated effort:** 1–2 days
**Triggers reconsideration:** if telemetry shows double-open occurrences in the wild

---

### 12. Claude status bar — Windows v1 limitations (#217, 2026-06)

**Severity**: Low
**Impact**: The Windows Claude Code context status bar works but carries three known v1 gaps (parity-limited vs the macOS detector).

- **Live cwd not resolved** — Windows v1 has no `lsof` analog wired, so the transcript dir is keyed off the panel's **spawn cwd**, not Claude's live cwd. If the user `cd`s to a different folder before launching `claude`, the bar hides.
- **Same-folder shared transcript** — two `claude` sessions in the same folder share the transcript dir (newest-wins selection); per-panel liveness stays independent.
- **Live-host verification partial** – single-panel detection on a real Windows host is verified (2026-06-13): the ConPTY parent-chain resolves, the bar shows, and the context-window badge tracks a mid-session `/model` switch (Opus 1M ↔ Sonnet 200k). The two-panel concurrent behavior (issue AC-4) still needs manual verification.

**Files**: `src/main/services/claudeStatus/process/WinClaudeProcessDetector.ts`, `src/main/services/claudeStatus/encodeCwd.ts`.

**Recommended next step**: wire a Windows live-cwd probe (e.g. `Get-Process | Select Path` or a handle/NtQueryInformationProcess approach) to close the spawn-cwd fallback gap; run the live-host two-panel UAT on a Windows 11 host.

---

### 13. `scripts/fuses.js` exceeds the 500-line guideline (#43, 2026-08)

**Severity**: Low
**Impact**: `scripts/fuses.js` is 2,370 lines against the project's ~500-line-per-file guidance; its suite `scripts/fuses.test.mjs` is 2,342. (Both re-measured 2026-10-25; they were ~1,715 and ~1,758 on 2026-08-23 and ~1,040 and ~835 when this item was filed, so the seam keeps widening.) `scripts/` is outside the max-lines ratchet of entry #26, so nothing stops it growing further.

**Problem**: The issue #43 packaging-allowlist work added a self-contained `Packaged-contents allowlist` block (~400 lines: `deriveAllowedAppEntries`, `assertConfigMatchesAllowlist`, `assertPackagedAppContents` and their helpers) to a file that already carried the fuse flip, the `spawn-helper` chmod, the two foreign-arch prunes and the media-binary staging.

**Recommended Solution**: extract the block to `scripts/packaging-allowlist.js` and split `fuses.test.mjs` along the same seam. The allowlist code has no dependency on the fuse / chmod / prune / media-cache code, with one exception: `resolvePackedResourcesDir` sits inside that block but has four call sites in `afterPack` — the prune step, the spawn-helper chmod, the media staging, and the allowlist assertion itself — so it has to stay in `fuses.js` (or be imported back). The advisory `Resources/`-inventory warning (`EXPECTED_RESOURCES_ENTRIES` and the check that reads it) should move with the block.

**Files**: `scripts/fuses.js`, `scripts/fuses.test.mjs`.

**Status**: Deferred from #43 — no behaviour change involved, so it can land whenever either file is next opened.

---

### 14. `js-yaml` pinned to the legacy 4.x line (lens-review, 2026-08)

**Severity**: Low
**Impact**: `js-yaml` is a shipped runtime dependency (renderer frontmatter + prompt parsers) currently at `^4.3.1`. The 4.x line is now the maintained *legacy* line; 5.x (latest 5.2.3) is the active branch.

**Problem**: `^4.3.1` is the correct floor for the current DoS advisories (it clears all three, including the `!!omap` one that 4.3.0 leaves open) and avoids a semver-major in a security patch. But future DoS-class fixes may land in 5.x first, and 5.x introduced schema changes (e.g. `YAML11_SCHEMA`) that a migration must account for.

**Recommended Solution**: evaluate a `js-yaml` 5.x migration — check the frontmatter (`frontmatterParser.ts`, uses `JSON_SCHEMA`) and prompt (`prompts/parser.ts`) parse paths against 5.x schema behaviour before bumping. Keep `^4.3.1` until then.

**Files**: `package.json`, `src/renderer/src/utils/frontmatterParser.ts`, `src/renderer/src/prompts/parser.ts`.

**Status**: Deferred — no current advisory affects 4.3.1; this is forward-looking hygiene.

---

### 15. `extraResources` full-sibling enumeration is advisory on Windows (#55, 2026-08)

**Severity**: Low
**Impact**: The issue #55 packaging guard `assertResourcesSiblingsAllowlist` (L2a-2) — the full Electron-owned sibling enumeration beside `app/` — is **fatal on macOS but advisory (`console.warn`) on Windows**. On win32 an unexpected sibling only warns; it cannot block a release.

**Problem**: `EXPECTED_RESOURCES_ENTRIES` (the Electron-owned names `app`/`app.asar`/`app.asar.unpacked`/`icon.icns`/`elevate.exe` plus the config slots) was enumerated on a **macOS-only** packed-tree baseline, and CI never runs an electron-builder pack on Windows (the `Windows checks` job runs only typecheck, the design-sync check and `test:main`; the separate `npm audit signatures` job does not pack either). Keeping the enumeration fatal on win32 would rest a release-blocking gate on an unverified baseline and risk a first-Windows-release false-fail. The softening touches **only** this enumeration; the config leak vector — `assertResourcesDestNoRepoLeak` (L2a-1, leak-name tripwire) and `assertExtraFilesDestNoRepoLeak` (L2b) — stays both-platforms-fatal.

**Recommended Solution**: capture a real Windows electron-builder packed-tree baseline, reconcile `EXPECTED_RESOURCES_ENTRIES` against it, then promote L2a-2 to fatal on win32.

**Files**: `scripts/fuses.js` (`assertResourcesSiblingsAllowlist`, `EXPECTED_RESOURCES_ENTRIES`), `scripts/fuses.test.mjs`.

**Tracking**: [#55](https://github.com/qodeca/erfana/issues/55). See [build/fuses.md § Extra-content destinations](./build/fuses.md#extra-content-destinations--extrafiles--extraresources-issue-55).

**Status**: Watch item — promote once a Windows packed-tree baseline exists.

---

### 16. `readRelevantText` allocation hygiene on the transcript read path (#47, 2026-08)

**Severity**: Low
**Impact**: `readRelevantText` runs on the main process ~once/second per Claude terminal. Two small, bounded allocations recur on that path.

**Problem**: The tail read does `Buffer.alloc(maxBytes)` (256 KB, or 2 MB on the bounded fallback), which zero-fills the whole buffer before `handle.read` overwrites only the bytes actually read; and it then materialises the window as two large strings (`buffer.toString(...)` followed by a `slice` past the first newline), the first of which is immediately garbage. Both are microsecond-scale and deliberately accepted (the `alloc` zero-fill is a stale-heap-safety choice noted in the code), but they are avoidable per-refresh GC pressure.

**Recommended Solution**: optionally switch to `Buffer.allocUnsafe` bounded by `bytesRead` (no byte past `bytesRead` is ever read), and find the first newline via `buffer.indexOf(0x0a, …)` to `toString` once instead of allocating an intermediate window string. No behaviour change.

**Files**: `src/main/services/claudeStatus/ClaudeTranscriptParser.ts` (`readRelevantText`).

**Status**: Deferred — flagged by the #47 change-set lens review as pre-existing, out of scope for the freeze fix.

---

### 17. `fallbackGuard` uses FIFO, not LRU, eviction (#47, 2026-08)

**Severity**: Low
**Impact**: The transcript fallback-read result cache (`fallbackGuard`) caps at 256 entries and evicts oldest-by-insertion. Re-keying an existing entry does not refresh its position, so eviction is FIFO-by-first-insert rather than LRU.

**Problem**: Past 256 distinct concurrent transcripts, a hot-but-early file can be evicted before a colder later one. The consequence is bounded — an evicted-but-live file pays one extra bounded (2 MB) fallback read next time — and 256 distinct live transcripts is unrealistic in practice, so this is a conscious accept, not a defect.

**Recommended Solution**: if LRU is ever wanted, `delete` then `set` the key on every record so re-keyed hot entries move to the tail. Not required for correctness.

**Files**: `src/main/services/claudeStatus/fallbackGuard.ts` (`record` helper).

**Status**: Deferred — conscious accept given the 256 cap; flagged by the #47 change-set lens review.

---

### 18. `useDragDropTree` exposes an API surface production no longer consumes (#60, 2026-08)

**Severity**: Low
**Impact**: Three of the hook's six returned members — `flattenedItems`, `getProjection`, `validateMove` — have no production consumer. `ProjectTree.tsx`, the hook's only production call site in the files examined, destructures `findNode`, `findNodeWithRoot` and `isDescendant` only; the other three are exercised by `useDragDropTree.test.ts` alone.

**Problem**: The #60 lookup work (deleting `enhancedFlattenedItems`, repointing six linear scans onto the Map-backed named lookups) left the positional members behind. `flattenedItems` is deliberately still returned — it is the flatten result the hook exists to produce, and its docblock warns against reading nodes out of it by path — but `getProjection` / `validateMove` are drag-projection helpers whose ProjectTree wiring predates the current dnd-kit collision handling. Keeping unconsumed members alive means every future change to the hook has to keep them correct against tests only, with no user-visible signal if they drift.

**Recommended Solution**: narrow the return type when #149/#150 next open `ProjectTree.tsx` — either re-wire the drag path onto `getProjection` / `validateMove` (they encode the root-safety and circular-move rules the inline handlers re-derive) or drop them and keep the module-level `getProjection` / `canMoveItem` exports for tests. Do **not** narrow it in isolation: the decision belongs with whoever touches the drag handlers.

**Files**: `src/renderer/src/hooks/useDragDropTree.ts` (return object), `src/renderer/src/components/ProjectTree/ProjectTree.tsx` (the `useDragDropTree` call site).

**Status**: Deferred to #149/#150 — recorded by the #60 change-set review.

---

### 19. `vitest.renderer.ts` coverage block sits outside `test` (inert) (#60, 2026-08) ✅ Resolved (#124)

**Severity**: Medium

**Impact (when filed)**: The renderer project had **no enforced coverage thresholds**. `vitest.renderer.ts` declared `coverage` as a sibling of `test` rather than inside it, and vitest ignores a top-level `coverage` key — so the provider, the report directory, the exclude list and the thresholds were all dead configuration.

**Resolved (#124, QG-8).** The same misplacement turned out to affect `vitest.preload.ts` as well. In both configs the `coverage` block now sits inside `test`, like `vitest.main.ts`, so the thresholds, includes and reporters apply; per-file floors were added for the #124 modules, and `__test__/` and `__test-helpers__/` joined `coverage.exclude` in all three configs. `npm run test:cov` passes with them. **CI enforces them too (#124, QG-11a):** the required `Coverage` job in `.github/workflows/checks.yml` originally ran only `--project main`, so the new renderer and preload floors fired only locally; it now runs two more steps, `npx vitest --run --config vitest.preload.config.ts --project preload --coverage` and `npx vitest --run --config vitest.renderer.config.ts --project renderer --coverage` (the configs have since been renamed from `vitest.*.ts` to `vitest.*.config.ts`), so a breach of either fails a required check. The number is kept so existing references to "item #19" stay valid.

---

### 20. `npm run test:cov` runs the whole workspace three times (#60, 2026-08) ✅ Resolved (#133)

**Severity**: Low
**Impact**: `scripts/test-cov.mjs` invokes vitest once per project config (`vitest.main.ts`, `vitest.preload.ts`, `vitest.renderer.ts`) with `--coverage` but **without** `--project`. `vitest.workspace.ts` is auto-discovered from the repo root, so each invocation expands back to all three projects: the full suite runs three times for one coverage report, and each run's coverage is collected across projects rather than scoped to the config that requested it.

**Problem**: Slow locally, and it means the coverage floors in all three configs – the per-file floors in `vitest.main.ts` (whisper trust chain, `scripts/fuses.js`, `modelId.ts`, `rendererCrashHandlers.ts`) and `vitest.renderer.ts` (the #124 HTML-preview modules), and the project-wide floors in `vitest.preload.ts` – are measured on a differently scoped run on a developer machine than in CI. CI's required Coverage job runs three steps, each scoped with `--project main`, `--project preload` or `--project renderer` (the reason is recorded in comments in `vitest.main.ts` and `.github/workflows/checks.yml`), so the CI result is the authoritative one, and a local `npm run test:cov` can disagree with it.

**Recommended Solution**: pass `--project main|preload|renderer` on each of the three `run(...)` calls in `scripts/test-cov.mjs`, matching what checks.yml already does. Verify the per-file thresholds still fire afterwards.

**Files**: `scripts/test-cov.mjs` (the three `run(...)` calls), `vitest.workspace.ts`, `.github/workflows/checks.yml` (Coverage job).

**Resolved ([#133](https://github.com/qodeca/erfana/issues/133), closed).** `scripts/test-cov.mjs` now runs each config scoped with `--project main|preload|renderer` (the main pass adds `--project main-perf`), as the CI `Coverage` job does (the three passes live in `scripts/lib/test-cov-projects.mjs`), so each suite runs once. It runs all three passes before it exits and names every project that missed a floor, and it starts vitest through `process.execPath` rather than `npx`, so its output reaches a redirected log on Windows too. See [CI § Coverage](./ci.md). The number is kept so existing references to "item #20" stay valid.

**History**: recorded by the #60 change-set review. **Observed directly on 2026-09-15** and promoted to [#133](https://github.com/qodeca/erfana/issues/133): `vitest --run --config vitest.main.ts --coverage` reports 562 files / 13,847 tests (the whole workspace), while adding `--project main` gives 287 files / 6,972 tests. The same issue carries a second defect this entry did not know about — the script's `spawnSync(…, {stdio: 'inherit'})` output never reaches a redirected log on Windows, so a failing run prints only `Command failed (1): …` and never names the floor that missed.

---

### 21. No tsconfig covers `e2e/` (#60, 2026-08) ✅ Resolved (#109)

**Severity**: Low
**Impact (when filed)**: TypeScript errors in Playwright specs are **editor-only**. `npm run typecheck` runs `tsconfig.node.json` (`src/main`, `src/preload`, `src/shared`) and `tsconfig.web.json` (`src/renderer`, `src/preload/*.d.ts`); `tsconfig.test.json` covers `src/**` + `tests/**` + `vitest.*.ts` and is not wired into the script at all. `e2e/` appears in no `include` and is explicitly excluded from every vitest project, so nothing in CI ever type-checks it.

**Problem**: A spec, page object or fixture can be committed with a type error and stay green on every required check. Because `e2e.yml` is disabled (item #5), the error surfaces only when a developer runs the suite locally — and a *type* error surfaces even later than a behavioural one, since Playwright transpiles per file.

**Recommended Solution**: add a `tsconfig.e2e.json` (extending `tsconfig.json`, `include: ["e2e/**/*.ts", "playwright.config.ts"]`, `types: ["node"]`) and a `typecheck:e2e` script folded into `typecheck`. Cheap, and it costs no CI minutes beyond one `tsc` pass.

**Files**: `tsconfig.json`, `tsconfig.node.json`, `tsconfig.web.json`, `tsconfig.test.json`, `package.json` (`typecheck` scripts), `e2e/`.

**Resolved (#109).** `tsconfig.e2e.json` covers `e2e/**/*.ts` and `playwright.config.ts`, and `npm run typecheck` runs it as `typecheck:test:e2e`, so the required `Typecheck` job now fails on a type error in a spec, page object or fixture. The number is kept so existing references to "item #21" stay valid.

---

### 22. Shared renderer HTML entry keeps a whole family of CSS-leak guards alive (#60, 2026-08)

**Severity**: Low
**Impact**: The app window and the screenshot-overlay window share one entry, `src/renderer/index.html`, so any globally-scoped rule in a statically imported stylesheet reaches both. The overlay once inherited a crosshair cursor this way. Four guards exist purely to hold that line: `main.import-isolation.test.ts` (no app CSS imported on the overlay branch), `RootErrorBoundary.css.test.ts` (allowlist: every top-level selector must start with `.root-error`), the `.panel-error` prefix allowlist for `Panels/PanelErrorBoundary.css` — which has **no** stylesheet test file of its own and is instead bolted onto `RootErrorBoundary.contrast.test.ts` (the `scopes every PanelErrorBoundary.css selector to .panel-error` case in its `stylesheet shape` block) — and the standing rule that `src/renderer/src/index.css` must not gain a background rule (`design-issue-60` §2.5).

**Problem**: Every new full-window surface has to re-derive the constraint and, in practice, ship its own allowlist test. The guards are cheap individually and unbounded collectively. The fourth guard **is that prediction happening**: the second crash surface needed the same allowlist, and because a whole test file per stylesheet was too much ceremony it was grafted onto a neighbouring suite instead — so the guard family is now growing sideways as well as in number, and the `.panel-error` rule lives in a file whose name does not mention it.

**Recommended Solution**: give the overlay its own HTML entry, mirroring the existing preload split (`src/preload/screenshotOverlay.ts`). The two windows then have genuinely separate stylesheet graphs and the allowlist tests can be retired rather than multiplied.

**Files**: `src/renderer/index.html`, `electron.vite.config.ts`, `src/main/services/screenshot/ScreenshotOverlayWindow.ts`, `src/renderer/src/main.tsx`, the four guards above (three test files: `main.import-isolation.test.ts`, `RootErrorBoundary.css.test.ts`, `RootErrorBoundary.contrast.test.ts`).

**2026-08-24 update (#73) — the blocker is gone.** The recommended solution assumed the renderer had no multi-entry build, which was true: `electron.vite.config.ts` declared no `renderer.build.rollupOptions.input` at all. The image-export work needed a second renderer page for its rasterize harness and therefore introduced exactly that map, `{ index, imageExport }`, for the same reason stated here — a hash route on the app entry would evaluate the whole app module graph, `window.api` included, inside a window that must not have it. Giving the overlay its own `screenshotOverlay.html` is now adding a third key to an existing map plus one `loadFile` change, not a build-config redesign, and the four guards can then be retired. The preload side has been multi-entry since #164, so both halves of the split now have precedent.

**Status**: Deferred — build-config housekeeping; also listed in [`docs/designs/large-projects/design-issue-60.md`](./designs/large-projects/design-issue-60.md) §8 with the allowlist as the interim control. **Promotion criterion now met**: the multi-entry renderer build exists, so the cost objection no longer holds.

---

### 23. `ThrottledWorker.workMany` carries the same spread-push pattern #60 fixed (#60, 2026-08)

**Severity**: Low
**Impact**: `this.buffer.push(...items)` in `ThrottledWorker.workMany` is `Function.prototype.apply` under the hood — the exact construct that threw `RangeError: Maximum call stack size exceeded` in `flattenTree` on a 174k-node project. A single `workMany` call with ~10^5 items would throw inside the watcher pipeline.

**Problem**: Latent only: `workMany` was verified to have **no production callers** (two test call sites). Production feeds the buffer one event at a time through `work(item)`, which is unaffected. It becomes real the moment someone batches watcher events — which is a plausible thing to do for exactly the large-project scenario #60 came from.

**Recommended Solution**: replace with a bounded loop (`for (const item of items) this.buffer.push(item)`) — same semantics, no argument-count exposure — or delete `workMany` if it is still unused when the watcher is next opened.

**Files**: `src/main/services/watcher/ThrottledWorker.ts` (`workMany`).

**Status**: Deferred — no production caller; recorded as a follow-up note on #60 (§8 of the design).

---

### 24. `FileWatcherService.watchFile` confinement check is text-only and unresolved (#70, 2026-08)

**Severity**: Medium — it is a main-process security boundary, though a notification-only one.

**Impact**: before #478, `watchFile` gated on `isLexicallyInside(filePath, this.projectPath)` only. Since #478 every subscribe and every re-arm goes through `checkTarget` in `watcher/armWatch.ts`, which resolves the real path and checks it inside the session's real root, so a link inside the project that points outside it is refused. Before that, since #464 that resolves both paths and compares on a separator boundary, so `/proj-evil/x.png` no longer passes when the project is `/proj` – but the check is still lexical only, with no `fs.realpath`, so a symlink inside the project that points outside it still passes. The read handlers next to it (`file:readFile`, `file:readImage`) went through `assertInsideProject` in #70 and now do the two-stage lexical + canonical check.

**Why it was left alone in #70**: it is a shared boundary used by every watcher consumer and deserves its own tests and review pass rather than a drive-by edit inside a bugfix. The exposure is bounded — watching is a notification side channel, the *content* read behind it goes through the stricter guard, and the atomic re-arm path already re-validates the path with `classifyConfinement` before rebuilding a watcher (`watcher/atomicRearm.ts` → `AtomicRearmDeps.isPathConfined`).

**Recommended Solution**: route `watchFile` through `assertInsideProject` from `src/main/utils/projectConfinement.ts`, keeping the existing "file does not exist" throw (the guard lets a `missing` verdict through on purpose).

**Status**: Resolved by #478 (plan decision 12) – the realpath check now runs in `watcher/armWatch.ts` on every arm.

**The confined-path wrapper (#252 review, 2026-10).** The fuller fix is to register `file-watch:start` through `registerConfinedHandle`, as every `file:*` channel is. It is not a small change: the channel takes a positional string rather than a request object ([IPC patterns](./ipc-patterns.md)), so it needs a strict request schema, a preload and renderer API change, a project session passed into `registerFileWatcherHandlers`, and a refusal mapped to `{ success: false, error }`, whose wording the renderer's `classifyWatchStartFailure` reads. The handler must also watch the `requested` spelling, since every event is matched against it. `stop`, `pause` and `resume` only look up the map, so they touch no file. Meanwhile, #252's unseen-file probe `stat`s only this session's paths lexically inside the project (`FileWatcherService.probeablePaths`), so it never reaches outside it.

**Files**: `src/main/services/FileWatcherService.ts` (`watchFile`), `src/main/utils/projectConfinement.ts`; for the wrapper also `src/main/ipc/file-watcher-handlers.ts` and `src/preload/index.ts`.

**Status**: Resolved by #478 (plan step S12) – the legacy `file-watch:start` is gone; `file-watch:subscribe` registers through `registerConfinedHandle` with a strict request object, a sender gate and the open project's session, and the subscription follows the canonical (`real`) path.

---

### 25. `file:getStats` is exempt from project confinement (#70, 2026-08)

**Severity**: Low

**Impact**: `file:getStats` is guarded by `assertNoConfinementEscape`, not `assertInsideProject`: a path that was never in the project is served, and only a path that *looks* in-project while canonically resolving out of it is refused. Every other read channel is fully confined.

**Problem**: The carve-out is load-bearing, not an oversight. The external-file import shortcut (spec #012, `ProjectTree.handleImportShortcut`) stats the paths the user picked in the native file dialog, and those are outside the project by definition — confining the channel would break that flow. The weaker guard still closes the part #70 needed: the watcher's automatic re-stat of a watched, in-project path cannot be redirected through a symlink.

**Recommended Solution** (the clean fix): have `file:selectExternalFiles` return sizes alongside paths, so `ProjectTree` never stats an external path at all. `file:getStats` can then be confined with `assertInsideProject` like the other read handlers and the carve-out disappears rather than being documented forever.

**Files**: `src/main/ipc/file-handlers.ts` (`file:getStats`), `src/main/utils/projectConfinement.ts` (`assertNoConfinementEscape`), `src/main/ipc/external-file-handlers.ts` (`file:selectExternalFiles`), `src/renderer/src/components/ProjectTree/ProjectTree.tsx`.

**Update (v0.22.0)**: the channel is now registered through `registerConfinedHandle` like the other `file:*` channels, with the path policy `{ mode: 'external', check: 'escape' }` (`src/main/ipc/file-handlers.ts`), which applies the same escape-only check. The carve-out itself is unchanged.

**Status**: Open — recorded by the #70 security review. See [API Services § Path confinement](./api-services.md#path-confinement-for-the-file-ipc-handlers).

---

### 26. Files over the 500-line guideline after #70 (2026-08)

**Severity**: Low

**Enforced since 2026-10-24: a ratchet, so a file may shrink but never grow** (lens review finding [65]). ESLint's `max-lines` rule (`eslint.config.mjs`) holds every non-test `src/**/*.{ts,tsx}` to 500 lines. It counts every line, blank and comment lines included, and a CRLF checkout counts the same. Each file that was already over 500 is listed in [`scripts/max-lines-baseline.json`](../scripts/max-lines-baseline.json) at its exact size, and is held to that size. That file, not the table below, is the current inventory: 43 files when the ratchet landed, 42 on 2026-10-25 (the `DirectoryWatcherService.ts` split removed one). `scripts/check-max-lines.mjs`, the last step of `npm run lint`, counts every covered file's lines itself as well, so the limit holds even where an inline ESLint directive switches the rule off: ESLint is one layer, the count is the other. The 500 itself is pinned in `scripts/lib/max-lines-baseline.mjs`: a baseline that states another `limit` fails, so raising the limit for every file is a reviewed change to code. Out of scope: test files and test support (`*.test.ts(x)`, `__test__/`, `__tests__/`, `__test-helpers__/`, `__test-utils__/`, `test-utils/`, and test fixtures in `__fixtures__/`, which are data rather than app code), `*.d.ts`, and for now `e2e/` and `scripts/`.

- **A baselined file shrank**: `npm run lint` fails, because `scripts/check-max-lines.mjs` (its last step) finds the allowance above the file's size. Run `npm run lint:max-lines -- --update` and commit the lowered baseline with the change. The command lowers an entry to the file's size, and removes an entry whose file is back at 500 or under, or is gone. It never raises or adds one. The plain check never writes, because CI runs `npm run lint` with `--fix`.
- **A change would take a file past its allowance, or a new file past 500**: split the file. Raising an entry is a hand edit to the baseline that review has to accept – the exception, not the routine.
- **No inline opt-out**: a directive cannot get a file past its allowance, because the check counts the lines itself. It also reports the directive, so it gets deleted: an `eslint-disable` comment that names `max-lines`, or names no rule (which switches every rule off), and an inline `/* eslint max-lines: … */` config, in any file the limit covers. A block comment is read whole, as ESLint reads it, so a directive spread over several lines is caught too and reported at the line it starts on. Where the scan cannot be sure, it reports the comment anyway: any directive longer than 2,000 characters, and an inline config with a backslash in it (ESLint reads the config as JSON, so an escape can spell `max-lines`).

The policy before the ratchet, as practised: *a file a change adds behaviour to must come in under 500 lines; a file only read, moved unchanged, or trivially touched keeps its pre-existing debt and is waived.* The #70 table listed five files; the table below is the full `wc -l` of every non-test `src/**/*.ts(x)` over 500 lines, re-measured 2026-09-04, and is kept for its per-file notes – its numbers are superseded by the baseline (`imageViewer.logic.test.ts`, 693 lines in the #70 table, is a test file and is out of scope here).

| File | Lines | Note |
|---|---|---|
| `src/renderer/src/components/ProjectTree/ProjectTree.tsx` | 1,468 | Pre-existing |
| `src/renderer/src/components/Panels/TerminalPanel.tsx` | 1,362 | Pre-existing; #70 only shrinks it (the panel router replaced its inline open logic) |
| `src/preload/index.ts` | 1,179 | Pre-existing; the single app bridge grows one block per IPC domain |
| `src/main/services/preview/PreviewLiveView.ts` | ~~1,169~~ 439 | **Back under the cap (#124).** The live view was split into `previewLiveVisibility.ts`, `previewLiveBounds.ts`, `previewLiveWiring.ts`, `previewLivePipeline.ts`, `previewLiveTeardown.ts` and siblings before #124 added behaviour |
| `src/renderer/src/components/Editor/MarkdownPreview.tsx` | 1,032 | Pre-existing (entry 8) |
| `src/main/services/DirectoryWatcherService.ts` | ~~991~~ 420 | **Back under the cap (lens review finding [65], 2026-10-24)**: 1,605 lines before the split; now the public lifecycle only, extending `watcher/DirectoryWatcherCore.ts` ← `DirectoryWatcherRecovery.ts` ← `DirectoryWatcherEvents.ts`, with `directoryWatchBuilders.ts`, `DirectoryWatchListeners.ts`, `WatcherHealthLogger.ts`, `watchErrorTypes.ts` and `directoryWatchTypes.ts` beside them; its baseline entry is removed. Before: 885 at the 2026-09-04 measurement, 991 after #208 and #210 (re-measured for #210). #210 added only the pause-episode plumbing – `beginTreeRead`, `noteInternalChange`, `sendCompensatingRefresh` and the catch-up at resume; the logic itself (drop counting, own-change filter, read coverage) went into the new `watcher/PauseEpisode.ts` (165 lines). Wiring a bug fix into an over-cap file was accepted rather than blocking it on a split |
| `src/main/services/LocalWhisperService.ts` | 933 | Pre-existing |
| `src/main/services/ProjectLockService.ts` | 906 | Pre-existing |
| `src/renderer/src/constants/testids.ts` | 842 | Pre-existing; a flat constant table |
| `src/main/services/preview/PreviewViewService.ts` | ~~832~~ 470 | **Back under the cap (#124)**; 493 after #124, 470 after #233 moved the discard of a half-built session into `previewOpenDiscard.ts`. Navigation, eviction, panel state and the resize-hold registry moved into their own modules |
| `src/main/services/PdfService.ts` | 821 | Pre-existing |
| `src/main/services/GitWatcherService.ts` | 795 | Pre-existing |
| `src/main/services/WhisperModelManager.ts` | 753 | Pre-existing |
| `src/main/services/TerminalService.ts` | 730 | Pre-existing |
| `src/main/ipc/transcription-handlers.ts` | 694 | Pre-existing |
| `src/renderer/src/hooks/useCameraCapture.ts` | 687 | Pre-existing |
| `src/main/index.ts` | 670 | Pre-existing; the composition root |
| `src/renderer/src/utils/filePathLinks.logic.ts` | 655 | Pre-existing |
| `src/shared/constants.ts` | 651 | Pre-existing; comment-heavy constant table |
| `src/main/ipc/file-handlers.ts` | 652 | Pre-existing; **grew by 4 lines** in #70 to 601 (the `projectConfinement` import plus two `assert*` calls) and had reached 627 by 2026-09-04. Adding a security guard to an over-cap file was accepted rather than blocking the fix on a refactor. #210 took it to 650 (re-measured for #210) on the same terms: a `beginTreeRead` / commit pair in `file:readDirectory`, one `noteInternalChange` call per mutation handler and a contract comment – the logic they feed lives in `watcher/PauseEpisode.ts` |
| `src/renderer/src/components/Editor/DiagramViewer/ChatBubble.tsx` | 641 | Pre-existing (entry 8) |
| `src/main/services/claudeStatus/ClaudeStatusService.ts` | 639 | Pre-existing |
| `src/renderer/src/components/Dialog/BaseDialog.tsx` | 624 | Pre-existing |
| `src/renderer/src/components/Settings/SettingsOverlay.tsx` | 611 | Pre-existing |
| `src/main/services/ExternalFileService.ts` | 596 | Pre-existing |
| `src/main/services/FileService.ts` | 594 | Pre-existing |
| `src/renderer/src/components/Panels/MarkdownEditorPanel.tsx` | 615 | Pre-existing; grew 24 lines in 2026-09 for the per-panel keyboard gate (dockview `onDidActiveChange` -> `useKeyboardShortcuts({ enabled })`) |
| `src/renderer/src/components/Panels/markdownEditorPanel.logic.ts` | 587 | Pre-existing |
| `src/main/services/LoggingService.ts` | 567 | Pre-existing |
| `src/renderer/src/components/Dialog/CameraDialog.tsx` | 548 | Pre-existing |
| `src/renderer/src/components/Panels/ImageViewerPanel/imageViewer.logic.ts` | 539 | Moved unchanged by `git mv` in #70 |
| `src/shared/errors.ts` | 525 | Pre-existing; one enum plus its message table, growing one line per new code |
| `src/main/services/preview/PreviewAllowlistStore.ts` | 524 | #74 follow-ups (origins, badge buffering, the v0.19.0 bounded re-read) |
| `src/main/services/workers/git-status.worker.ts` | 520 | Pre-existing |
| `src/renderer/src/hooks/useExternalFileDrop.ts` | 518 | Pre-existing |
| `src/preload/previewPageComments/controller.ts`, `src/renderer/src/components/Panels/HtmlPreviewPanel/comments/usePreviewComments.ts`, `src/main/services/preview/comments/PreviewCommentService.ts` | 498, 500, 499 | **Under the count, over in substance (#507–#509, QG-8 A5).** Each stays under 500 lines only because some lines are packed – one statement or hook call per line, up to ~460 characters (two, one and two lines over 250 characters, measured 2026-12-13). The line count the ratchet reads no longer reflects the size. Extract helpers (the Select-mode wiring in `usePreviewComments.ts`, the menu-pick paths in `controller.ts`, the select-menu and mode paths in `PreviewCommentService.ts`) and reformat in a follow-up; not baselined, because each is under 500 as counted |

`FileWatcherService.ts` deliberately stayed under the cap (498 lines at the #70 measurement) by moving the watch factory, the unlink branch, the send loop and the subscriber counting into `src/main/services/watcher/`. It later grew past it (579 lines, baselined); #478 moved its native-watcher half into `src/main/services/watcher/FileWatchCore.ts`, which brought it back under the cap and off the baseline.

**Recommended Solution**: (#124 made the split below for both preview files; the rest stands.) `PreviewLiveView.ts` and `PreviewViewService.ts` were the entries gaining code fastest and the ones to split first – the lifecycle wiring, teardown and still-frame paths in the former and the suspend/resume policy in the latter are separable. `file-handlers.ts` remains a candidate: the project/file/stat/CRUD handler groups are independent. The `imageViewer.logic.ts` file is a candidate for the next pass that genuinely changes it.

**Status**: Accepted for #70, and for #210 on the two rows that name it; recorded so the next change to any of these files does not re-litigate it. Since 2026-10-24 the baseline freezes every listed file at its size; each split lowers or removes its entry with `npm run lint:max-lines -- --update`.

---

### 27. A genuine delete does not re-arm the watch (#70, 2026-08)

**Severity**: Low

**Impact**: After a real delete, `FileWatcherService` drops the map entry. Restoring the file more than ~100 ms later does **not** resume auto-refresh — the tab keeps showing the last version it loaded until the user presses **Reload**.

**Problem**: The 100 ms atomic-save window is a bound, not a guarantee. A tool that waits longer than that between `unlink` and `rename` is classified as a delete. Re-arming a genuine delete needs a directory-level watch on the parent, which is a different design from a 1 watcher : 1 path service.

**Mitigation shipped**: the renderer re-checks existence via `file:getStats` before it shows the "deleted" banner, so a slow temp-then-rename recovers silently instead of showing a false banner; and the banner carries a **Reload** button, so the UI never claims freshness it does not have.

**Files**: `src/main/services/watcher/atomicRearm.ts`, `src/renderer/src/hooks/useFileChangeSubscription.ts`.

**Status**: Accepted, with the escape hatch in the UI. See [File Watching § Single-file watch internals](./file-watching/README.md#single-file-watch-internals-70).

---

### 28. `useFileWatcher.reloadFromDisk` does not clear its indicator timer on unmount (#70, 2026-08)

**Severity**: Low

**Impact**: The editor hook sets a 1000 ms "Reloaded from disk" timer and never clears it on unmount. Benign under React 18 (the state update on an unmounted component is a no-op, not a warning), but it is a post-teardown timer of exactly the class `flakeGuard` exists to catch.

**Recommended Solution**: mirror what `useFileChangeSubscription` already does — hold the timeout in a ref and clear it in the effect cleanup. One-line alignment when the editor hook is next opened.

**Files**: `src/renderer/src/hooks/useFileWatcher.ts` (`reloadFromDisk`). Reference implementation: `src/renderer/src/hooks/useFileChangeSubscription.ts`.

**Status**: Deferred — recorded by the #70 review.

---

### 29. `IMAGE_EXTENSIONS` is duplicated across the process boundary ✅ Resolved (#73)

Resolved by the #73 image-export work. The canonical extension list, the MIME map and the extension regex derived from it now live in `src/shared/ipc/image-formats.ts`; `src/main/services/file/imageRead.ts` and `src/renderer/src/utils/imageUtils.ts` both import it, and the main-process copy's "Matches IMAGE_EXTENSIONS in renderer/src/utils/imageUtils.ts" drift comment is gone. The MIME map moved to the shared module rather than staying main-side, because the image-export request schema needs it to build its `z.enum` and the rasterize harness needs it to type a `Blob`. See [Resolved Issues](#resolved-issues). The number is kept so existing references to "item #29" stay valid.

---

### 30. Smaller accepted trade-offs from #70 (2026-08)

**Severity**: Low. Recorded so none of them is later filed as a bug.

- **One panel per path *string*.** The id is the sanitized path (plus a digest of the raw path past the length budget in `buildPanelId`), so on a case-insensitive volume `/proj/Icon.svg` and `/proj/icon.svg` still open two panels. Harmless now that watches are subscriber-counted — the second panel gets its own subscription and neither can deafen the other.
- **No way to open an image file as text.** Once file opens route through `utils/openFileInPanel.ts`, an SVG always opens in the viewer. Hand-editing an SVG beside an agent is plausible, so a context-menu "Open as text" is worth a follow-up issue; it becomes a prerequisite if the Markdown-preview link path is migrated to the router as well.
- **Two visual artefacts on refresh.** The degraded-state banner mounts above the content, so it pushes the image down and the `ResizeObserver` refires in fit mode (a second, small jump); and an animated GIF restarts from frame 0 when the source object is replaced.
- **No visual-regression coverage for the new surfaces.** The status slot and the banner are transient states; baselines would flake. Descoped deliberately.
- **The end-to-end proof of the fix has no CI gate.** `e2e/preview-refresh.e2e.ts` and `e2e/preview-refresh-terminal.e2e.ts` run on CI in the `E2E (Linux, xvfb)` job, which since owner decision 58 (2026-12-14) is required on `develop` (item #5 above). The atomic-replace case is covered deterministically on CI by two main-process suites instead – `FileWatcherService.atomicSave.test.ts` (mocked) and `watcher/singleFileWatch.rename.integration.test.ts` (real chokidar, real rename).

**Status**: Accepted; recorded by the #70 design (§9) and its review rounds.

---

### 31. `PdfService` and `DocxService` still carry their own copies of `ExportLock` (#73, 2026-08)

**Severity**: Low

**Impact**: The shared mutex now exists at `src/main/utils/ExportLock.ts` — #73 created it so the image-export path would not become a third verbatim copy. The two older export services were **not** re-pointed at it, so the same eight-line value object is still declared inline in `PdfService` and `DocxService`. Three call sites, two definitions.

**Problem**: This is the long-standing Windows-ledger item [D3](./windows/deferred-work.md#d3--deduplicate-exportlock-pdf--docx) reaching its own promotion criterion — "a third service needs an export lock" — and being only half-acted-on. Half is the right call for a feature PR: re-pointing the two services touches two unrelated export paths that each have their own suites, in a change that is otherwise about the image viewer. But the state it leaves behind is worse than either endpoint, because a future reader now finds three lock declarations instead of two and has to work out which is canonical.

**Recommended Solution**: delete the inline `ExportLock` class from `PdfService.ts` and `DocxService.ts` and import `src/main/utils/ExportLock.ts` in both. Behaviour is identical — the shared class was extracted verbatim — so the existing PDF and DOCX suites are the regression gate. Do it the next time either service is opened for any reason.

**Files**: `src/main/services/PdfService.ts`, `src/main/services/DocxService.ts`, `src/main/utils/ExportLock.ts`.

**Status**: Deferred from #73 (recorded as the scoped half of that design's MED-10 ruling). D3 in [`windows/deferred-work.md`](./windows/deferred-work.md) is amended to match.

---

### 32. `pdf:exportToPdf` and `docx:exportToDocx` have no `isTrustedSender` gate (#73, 2026-08)

**Severity**: Low — a hardening gap, not a live vulnerability.

**Impact**: `image-export:run` checks `isTrustedSender(event)` before it looks at the payload, matching `clipboard:*`, `system:*` and `screenshot:*`. The two older export channels in `src/main/ipc/pdf-handlers.ts` and `src/main/ipc/docx-handlers.ts` do not: they Zod-parse and proceed regardless of which frame sent the request.

**Problem**: The exposure is bounded today — the app renders no untrusted remote content, sub-frames are not created, and the worst outcome is a save dialog the user did not ask for, holding HTML the sender already had. It is nonetheless the only remaining group of privileged handlers outside the gate, so the app's sender-frame story currently has to be stated with an exception rather than as a rule. Retrofitting it inside #73 was deliberately refused as scope discipline: the two handlers have their own suites and their own request shapes.

**Recommended Solution**: add the same first-line `isTrustedSender(event)` check both handlers' newer sibling uses, returning the existing `PDF_EXPORT_INVALID_REQUEST` / `DOCX_EXPORT_INVALID_REQUEST` code plus a `logger.warn` with the sender URL redacted via `redactPath`. Reference implementation: `src/main/ipc/image-export-handlers.ts`.

**Files**: `src/main/ipc/pdf-handlers.ts`, `src/main/ipc/docx-handlers.ts`, `src/main/ipc/senderValidation.ts`. See [Security § Sender-frame gating](./security.md#sender-frame-gating) and [IPC patterns § Export](./ipc-patterns.md#export-pdf-handlersts-docx-handlersts-image-export-handlersts).

**Narrowed (2026-08-29)**: both handlers register through `registerHandle` (`src/main/ipc/registry.ts`), whose process-wide gate rejects any sender that fails `isTrustedAppSender` before the listener runs, so a sub-frame or a foreign page can no longer reach them. What is left is the stricter, handler-level `isTrustedSender` check that `image-export:run` adds on top (the exact renderer URL, where the gate ignores the URL's hash and query), and the matching `*_INVALID_REQUEST` answer instead of a thrown rejection.

**Status**: Open — recorded by the #73 design (LO-14), which held that a security gap noted only in a PR summary is unsearchable.

---

### 33. In development, `isTrustedSender` compares origins, so the rasterize harness satisfies it (#73, 2026-08)

**Severity**: Low — recorded for accuracy; not exploitable as shipped.

**Impact**: `isTrustedSender` accepts the packaged app's exact `file://` renderer URL in production, but in development it accepts **any** URL on the dev-server origin. The image-export rasterize harness is served from that same origin (`${ELECTRON_RENDERER_URL}/imageExport.html`), so during development the harness page counts as a trusted sender for **every** gated channel, not just its own.

**Problem**: Nothing reachable follows from it. The harness runs its own preload, which exposes three verbs (`ready`, `onRender`, `postResult` – `logging:log` is deliberately left out) and no `ipcRenderer` handle to build a fourth with, so there is no bridge from that page to a gated channel; and production pins the exact file URL, so the widening does not ship. It is recorded because the *reason* it is safe lives in a different file from the check itself, and a future harness preload that exposed one more verb would silently remove the only thing holding the line.

**Recommended Solution**: tighten the dev branch of the predicate to compare the full URL, not the origin. Not done in #73 because the shared predicate guards every gated channel: narrowing it would ripple into all of them, in dev, for a path with no caller. If it is ever done, the harness needs its own allowance rather than an implicit one.

**Files**: `src/main/ipc/senderValidation.ts`, `src/preload/imageExport.ts`, `src/renderer/imageExport.html`.

**Status**: Accepted as debt by the #73 design (LO-8), which ruled it real but unreachable.

---

### 34. A cross-tab `IMAGE_EXPORT_BUSY` throws away a destination the user already chose (#73, 2026-08)

**Severity**: Low — a narrow race with an annoying, not destructive, outcome.

**Impact**: The process-wide export lock is acquired **after** the native save dialog closes (the MED-12 reordering, so a modal dialog can never hold the lock open indefinitely). The consequence is the mirror image: while image tab A's user is picking a filename and folder, image tab B can start an export and take the lock. Tab A then fails with `IMAGE_EXPORT_BUSY` **after** the user has already navigated to a folder and typed a name, and that choice is gone — the retry starts from a fresh dialog.

**Problem**: The window is small (exports are sub-second, and it needs two image tabs exporting at once), and the per-panel busy state cannot close it because the lock is per-process while the state is per-panel. Nothing is lost but the user's dialog input, and nothing is written. It is recorded because the failure lands at the worst possible moment — after the user has done work — and because the current wording reads as an app-level refusal of an action the UI had just accepted.

**Recommended Solution**: make `ExportLock.acquire()` briefly awaitable — a bounded wait (a second or two) that resolves when the holder releases, and only then falls back to `IMAGE_EXPORT_BUSY`. Deliberately not done in #73: it turns a synchronous value object into a queue with a timeout and a cancellation path, which is more machinery than this race justifies inside a feature PR.

**Files**: `src/main/utils/ExportLock.ts`, `src/main/services/imageExport/ImageExportService.ts`.

**Status**: Open — accepted during the #73 final review as the known cost of acquiring the lock after the dialog.

---

### 35. The image viewer's reduced-motion block repeats `[aria-disabled]` selectors that do nothing (#73, 2026-08)

**Severity**: Low — dead CSS with a comment that describes a mechanism that is not there.

**Impact**: `ImageViewerPanel.module.css`'s `@media (prefers-reduced-motion: reduce)` block lists `.controlButton[aria-disabled='true']` (and its `:hover`) alongside `.spinner`. Those two rules change nothing: `.controlButton` already declares `transition: none` at equal precedence, and the `aria-disabled` rules declare no transition of their own to suppress. The accompanying comment explains a transition-suppression that never applied.

**Problem**: Purely a readability and maintenance cost. A later reader takes the block as load-bearing and preserves it through a refactor, or trusts the comment's account of how the busy state animates. Removing it is safe but is a cosmetic edit, and it was ruled out of scope for #73's final pass rather than mixed into a behavioural change.

**Recommended Solution**: delete the two `[aria-disabled]` selectors from the reduced-motion block and rewrite the comment to state what is actually true — that busy is signalled by glyph, colour and cursor, so only `.spinner` has motion to suppress.

**Files**: `src/renderer/src/components/Panels/ImageViewerPanel/ImageViewerPanel.module.css`.

**Status**: Open — recorded by the #73 final review in place of the edit.
### 36. Main-side project-switch teardown not wired for HTML preview (#74, 2026-08) ✅ Resolved (v0.19.0)

**Severity**: Low

**Impact (when filed)**: The `subscribeProjectChanged` seam (`preview-handlers.ts`, `PreviewViewService.onProjectChanged`) passed nothing in production — `src/main/index.ts` called `registerPreviewHandlers` with only `getProjectPath` + `globalSettings`, and no main-side project-changed observable existed. The renderer's idempotent `preview:close` was the sole teardown owner **for a project switch**, so a renderer crash or reload **during** a switch could strand a running preview against the old root and lock new opens with `PREVIEW_VIEW_LIMIT_REACHED`.

**Narrowed (2026-08-29).** Main reaps a window's previews when the window itself goes away: `index.ts` subscribes `closed` per window and calls `PreviewViewService.closeWindow`, which drains that window's registry entries, invalidates their in-flight opens and releases the project refcount. That removed the quit-time `removeChildView` warning at source and closed the latent second-window leak.

**Resolved (v0.19.0).** `FileService.onProjectPathChanged(listener)` is the producer the seam was missing, and `src/main/index.ts` now passes a `subscribeProjectChanged` that listens to `projectService.session.onChange` (it was `FileService.onProjectPathChanged` until the project session took over) to `registerPreviewHandlers` (sd-074b §4.9). Main-side teardown on a project switch no longer depends on the renderer surviving the switch. The number is kept so existing references to "item #36" stay valid.

---

### 37. HTML-preview CSP skip-and-badge half-wired on the registry path (#74, 2026-08)

**Severity**: Low

**Impact**: `PreviewRootRegistry.ts` passes `buildPreviewCsp` an `onReject` sink (`reportCspRejection`) that only logs an unusable own token and ignores a rejected host, so a host rejected at CSP-build time **on the registry path** emits no `allowlist-invalid` badge.

**Problem**: Unreachable in practice — the `PreviewAllowlistStore` validation gate already rejects such hosts before they reach the registry, so this is belt-and-braces only. Recorded as unreachable rather than fixed.

**Status**: Accepted at QG-6 — document-as-unreachable.

---

### 38. HTML-preview main-process memory amplification (#74, 2026-08)

**Severity**: Low

**Impact**: `previewPathResolve.readExactly` buffers up to `PREVIEW.MAX_ASSET_BYTES` (25 MB) per request with no per-session in-flight-bytes budget. Many parallel subresource fetches to large in-project files can transiently pin hundreds of MB.

  **Narrowed by sd-074b §4.7, not closed.** `MAX_CONCURRENT_ASSET_READS` is now a PROCESS-WIDE limiter with a bounded wait queue, rather than one limiter per session, so opening more previews no longer multiplies the bound; over the queue bound a read is shed with 503 and recorded as a failure instead of parking a URLLoader indefinitely. The per-read 25 MB ceiling and the absence of an in-flight BYTE budget remain.

**Problem**: A self-inflicted DoS on the user's own project — no disclosure, and it aligns with the design's accepted-DoS posture (Erfana bounds its own work per reload, not the page's).

**Recommended Solution**: a per-session in-flight byte ceiling, or streaming the response body instead of buffering.

**Status**: Accepted LOW at QG-7 (security pass).

---

### 39. HTML-preview `about:` allowed for all request types in `decideRequest` (#74, 2026-08)

**Severity**: Low

**Impact**: `previewFilterDecision.decideRequest` allows the `about:` scheme for every request type.

**Problem**: Defense-in-depth only. When filed, the reason it was not exploitable was `frame-src 'none'`, the `will-navigate` handler and the sandbox. **#124 removed the first of those**: `frame-src` now names the page's own root token, so frames load. The reason must be re-verified rather than assumed – what still holds, read in code: `frame-src` admits no `about:` source, the frame guard (`subFrameRefusal` in `PreviewRequestFilter.ts`) lets any `about:` frame through – in practice `about:blank` and `about:srcdoc`, documents the page itself writes, which carry nothing from outside it, and the sandbox and the `will-navigate` handler are unchanged. Narrowing to `data:`/`blob:` only was judged not worth churning security-critical filter code.

**Recommended Solution** (optional): narrow the allowed schemes if this filter is next opened for other reasons.

**Status**: Accepted at QG-7 (#74); reasoning to re-verify after #124 (see Problem).

---

### 40. HTML-preview `runPipeline` overlapping-run race (#74, 2026-08)

**Severity**: Low

**Impact**: The post-load pipeline (`run` in `previewLivePipeline.ts`, `runPipeline` when filed) can overlap itself when `did-finish-load` events arrive faster than a run completes, despite the reload-interval rate limit. The `runSerial` counter only keeps a superseded run from overwriting the frame-asset set; it does not stop the second run.

**Recommended Solution**: add a single-flight guard so a run in progress absorbs a trailing request rather than starting a second concurrent run.

**Status**: Note-and-monitor — surfaced by the QG-8 code review as a LOW race.

---

### 41. HTML-preview `onCrash` reuses the `script-error` failure type (#74, 2026-08) – RESOLVED

**Severity**: Low

**Impact**: The crash-handling path emitted a failure of type `script-error`, which was a semantic mislabel – a `render-process-gone`/`unresponsive` crash is not a script error, so the failure badge misattributed the cause.

**Files**: `PreviewLiveView` (crash handler), `htmlPreview.logic.ts` (badge labels).

**Status**: Resolved. `PreviewLiveView.onCrash` now records the distinct `render-crash` failure type carrying the crash reason, the badge labels it "Preview crashed", and the `TODO` is gone (`PreviewViewService.test.ts` pins the type on `render-process-gone`).

---

### 42. HTML-preview failure badge occluded by the native view (#74, 2026-08) — RESOLVED

**Severity**: Low

**Status**: Resolved (2026-08-24, Phase 9/AC20 remediation). The badge indicator moved to the dockview tab (always-DOM chrome the `WebContentsView` never covers), subscribing to the preview store by panelId; its failure-list popover is portalled to `#portal-root` and registers a `menu` occluder, so the native view hides behind the still frame while the list is open. The `TODO(#74)` is gone and no badge renders inside `HtmlPreviewPanel`.

**Files**: `src/renderer/src/components/Tabs/HtmlPreviewTab.tsx`, `src/renderer/src/components/Panels/HtmlPreviewPanel/components/PreviewFailureBadge.tsx`.

---

### 43. HTML-preview in-app allowlist view/revoke UI deferred (UX-004, #74, 2026-08)

**Severity**: Low when filed; **Medium** as of 2026-08-31 — see Impact.

**Impact**: Settings carries a global on/off only; there is no in-app UI to see or revoke the per-project approved hosts. Removing an approval requires hand-editing `.erfana/settings.json`.

Raised from Low because the approve flow was **unreachable** when this was filed: a host absent from the allowlist is refused by the CSP in the renderer, so the network filter never saw it and no prompt could appear. On a project with no approvals yet there was no route to approving anything at all. The #74 follow-up work closed that gap, so the one-way door is now one a reader can actually walk through — and every approval is written into the project, applies project-wide, survives restarts and reaches anyone who clones the repository (`docs/security.md` residual risk 5), with no way back from inside Erfana.

**Problem**: The store built **only** the grant side (`PreviewAllowlistStore` has `approveOrigin` + `getOrigins`, named `approveHost`/`getHosts` when this was filed; no revoke method, no revoke IPC channel, no bridge). Building the feature is new capability, not unwired plumbing: it needs a `store.revokeOrigin`, a `REVOKE` channel + handler, a preload bridge, a schema, CSP-rebuild-on-revoke, a revoke control in the band and tests – out of #74 scope. Not release-blocking, since the allowlist is hand-editable.

One extra obstacle found since: `PreviewViewService.applyApprovedHosts` returns early when no live view exists, so a revoke issued from a settings screen with no preview open has no CSP-rebuild path today.

**Recommended Solution**: file a follow-up issue after #74 merges to build the view/revoke UI and its backend.

**Status**: **Half resolved (2026-09-01).** The *seeing* half is built: the permission band (`components/PreviewChromeBand.tsx`) lists every approved host for the project alongside the blocked ones, seeded on open via `preview:allowlistChanged` — so a repository that arrives with hosts already approved by someone else now shows them, which nothing anywhere did before. The consent copy still states that approval permits remote code and data egress, is saved into the project, reaches anyone who clones it, and cannot be undone from Erfana. **What [#86](https://github.com/qodeca/erfana/issues/86) still owes is REVOKE**: `PreviewAllowlistStore` has no remove at any layer, so undoing an approval remains a hand-edit of `.erfana/settings.json`. See also [#81](https://github.com/qodeca/erfana/issues/81) for narrowing what a grant covers.

---

### 44. `isTrustedSender` duplicated across three copies (#74 design §7.1, 2026-08)

**Severity**: Low

**Impact**: The trusted-sender predicate exists in three copies (the shared `senderValidation.ts`, the `claude-status-handlers.ts` local copy, and the new `ipc/preview/isTrustedPreviewSender.ts`). Each must be kept correct independently.

**Recommended Solution**: consolidate onto one shared predicate when the sender-validation surface is next revisited.

**Update (recorded 2026-10-25)**: since 2026-08-29 `senderValidation.ts` also exports `isTrustedAppSender`, the route-tolerant variant the process-wide gate in `registry.ts` uses, so there are four predicates to keep in step: `isTrustedSender` and `isTrustedAppSender` (`senderValidation.ts`), the local `isTrustedSender` in `claude-status-handlers.ts`, and `isTrustedPreviewSender`.

**Update (spec 025 commit 1, 2026-11)**: consolidated. `claude-status-handlers.ts`, `screenshot-handlers.ts` and `preview/isTrustedPreviewSender.ts` now call the shared `isTrustedSender`; their copies are gone. Every predicate in `senderValidation.ts` also requires the sender to be a registered Erfana window (`src/main/ipc/appWebContents.ts`, 025-NFR-001).

**Status**: Resolved by spec 025 commit 1 (`feature/built-in-browser`). Pre-existing debt carried into #74; recorded from design §7.1.

---

### 45. Residual `realpath`→open race in local file serving (#74 design §7.1, 2026-08)

**Severity**: Low

**Impact**: Both the `erfana-preview://` protocol handler and the shared file-read handlers resolve a path with `realpath` and then open it in a separate step; a rename between the two can still race. The HTML-preview post-resolve re-check (§2.4 step 8h) narrows the window but does not close it.

**Problem**: Node has no `openat`, so there is no atomic resolve-and-open primitive. The dev/ino compare pins the identity of the *opened* handle, not of a future name resolution.

**Status**: Accepted — recorded from #74 design §7.1; the same residual class as the general file-read path.

---

### 46. Hardlinks defeat path confinement (#74 design §7.1, 2026-08)

**Severity**: Low

**Impact**: `realpath` resolves symlinks but not hardlinks, so a hardlink inside the project pointing at a file outside the excluded set (or, in principle, at content the confinement is meant to keep out) is not detected by the confinement gate.

**Problem**: There is no portable way to detect a hardlink escape at open time; the exposure is bounded by the same read-only, opaque-origin posture as the rest of the preview.

**Status**: Accepted — recorded from #74 design §7.1 and the §2.8 threat model (accepted risk 6).

---

### 47. Files at or over the size caps after #124 (2026-09)

**Severity**: Low

**Impact**: The rule for a file a change adds behaviour to is "under 500 lines" (entry #26). #124 kept every new module under it, but left a set of files with no headroom, some grown past it, and three of its own tighter design targets missed.

**Over 500 and grown by #124** (pre-existing debt, accepted because each growth was a few wiring lines):

| File | Before #124 | Now |
|---|---|---|
| `src/renderer/src/components/ProjectTree/ProjectTree.tsx` | 1,468 | 1,471 |
| `src/preload/index.ts` | 1,179 | 1,190 |
| `src/renderer/src/components/ProjectTree/context-menu/commands.test.tsx` | 845 | 879 |
| `docs/design-system/system/components/permission-band/index.html` | 759 | 1,109 (a design card is one self-contained page; accepted) |
| `docs/designs/html-waiting/index.html` | 791 | 799 |
| `src/main/index.ts` | 670 | 677 |
| `src/renderer/src/components/Panels/MarkdownEditorPanel.tsx` | 615 | 623 |
| `src/renderer/src/hooks/useAutoSave.test.ts` | 524 | 539 |
| `src/shared/errors.ts` | 525 | 552 |

`src/shared/constants.ts` (651) was not grown: #124's constants went to `src/shared/preview-limits.ts` instead (see entry #58).

**At the cap – the next edit that grows one splits it first:**

| File | Lines | Planned split |
|---|---|---|
| `src/main/services/preview/previewResizeHold.test.ts` | 500 | `<name>.<topic>.test.ts` |
| `src/renderer/src/services/preview/previewTabMove.test.ts` | 500 | `<name>.<topic>.test.ts` |
| `src/main/services/preview/PreviewViewService.pageScope.test.ts` | 499 | `<name>.<topic>.test.ts` |
| `src/renderer/src/components/Panels/HtmlPreviewPanel/hooks/usePreviewBounds.ts` | 496 | the drop-log block moves to a hook module of its own |
| `src/preload/previewBridge.test.ts` | 496 | `<name>.<topic>.test.ts` |
| `src/main/services/preview/previewPageScope.test.ts` | 495 | `<name>.<topic>.test.ts` |
| `src/main/services/preview/PreviewSessionFactory.ts` | 494 | – |
| `src/main/services/preview/PreviewViewService.ts` | 470 | – |
| `src/renderer/src/stores/usePreviewStore.ts` | 492 | `usePreviewStillStore.ts` |

**Split done:** `src/renderer/src/services/preview/previewTabMove.ts` (491 at Phase 10) gave its message helpers to `previewTabMoveMessages.ts` (87 lines) at QG-11a and is now 450 lines.

**Over #124's own design targets** (the design's §3 table, tighter than 500):

| File | Target | Now |
|---|---|---|
| `components/PreviewChromeBand.css` | ≤ 440, "frozen" | 485 – the QG-8 focus-ring fixes added the last 53 |
| `components/PreviewChromeBand.tsx` | 420 | 453 |
| `HtmlPreviewPanel.tsx` | 340 | 433 |

(all under `src/renderer/src/components/Panels/HtmlPreviewPanel/`)

**Re-measured 2026-10-29**: five files have grown since the tables above – `PreviewViewService.pageScope.test.ts` is 504 lines, `PreviewSessionFactory.ts` 500, `PreviewViewService.ts` 472 (475 after #463), `PreviewChromeBand.css` 509 and `HtmlPreviewPanel.tsx` 477 (491 after #507). `usePreviewStillStore.ts` has not been split out.

**Recommended Solution**: split on the next behaviour change, as planned above; do not grow the band stylesheet further without moving a block (the nav controls already live in `PreviewNavControls.css`).

**Status**: Accepted for #124 (QG-6 A4, refreshed at Phase 10).

---

### 48. Test files are not type-checked (#124, 2026-09) ✅ Resolved (#109)

**Severity**: Medium

**Impact (when filed)**: `npx tsc -p tsconfig.test.json` stops at TypeScript 6 deprecation errors (TS5107 / TS5101) before it checks anything, so **no test file is type-checked, locally or in CI**. A fake that drifts from the interface it stands in for compiles silently – #124's QG-8 found exactly that: the hand-written preview bridge mock had lost two members.

**Problem**: With `--ignoreDeprecations 6.0` the check runs and reports pre-existing errors: 391 at the base commit of #124 (`02387c57`) and 367 at #124's last gate, where each group gate compared the files the branch touched against their base counts by hand. Nothing automated holds the line.

**Recommended Solution**: fix the deprecated options in `tsconfig.test.json`, burn the error list down per folder, then add the check to the required `Typecheck` job.

**Resolved (#109).** `tsconfig.test.json` is replaced by one test config per process, like the production ones: `tsconfig.node.test.json` (main, preload and shared tests) and `tsconfig.web.test.json` (renderer tests), plus `tsconfig.e2e.json`. `npm run typecheck` runs all three, so the required `Typecheck` job checks every test file. One merged program was not trustworthy: it drops `src/preload/index.d.ts` (its `index.ts` is in the same program) and lets one test's `declare global` reach every other file, which alone produced 25 errors in clean code. The pre-existing errors were fixed in the tests, not silenced. The number is kept so existing references to "item #48" stay valid.

---

### 49. One error-logging rule, a dozen implementations (#124, 2026-09)

**Severity**: Low

**Impact**: The rule "log an error's name and code, never its message" (a Node error quotes the path or URL it failed on) is correct at every site #124 touched, but each module writes its own helper: local `nameOf` / `codeOf` / `messageOf` / `errorFieldsOf`-style functions in `externalLinkConsent.ts`, `previewLivePipeline.ts`, `previewFrameEvents.ts`, `previewLiveTeardown.ts`, `PreviewLiveView.ts`, `previewLivePage.ts`, `previewViewEviction.ts`, `PreviewStillFrameCache.ts`, `PreviewSessionFactory.ts` and `previewEntryWatch.ts` (main), plus inline `error.name` reads in `previewTabMove.ts` (renderer). A new site copies whichever neighbour it lands next to.

**Problem**: `redactedLogError` (`src/main/utils/redactUserInput.ts`) is not the shared answer as it stands: it rewrites only `INVALID_FILENAME` app errors and syscall-shaped errors with a quoted absolute path, and leaves a plain `Error` message untouched.

**Recommended Solution**: export one `errorLogFields(error)` beside `redactedLogError` and import it at the main-process sites the next time each file is opened for another reason – a standalone sweep re-touches a dozen freshly re-pinned files for no behaviour change.

**Status**: Accepted at #124 QG-8 (AA1).

---

### 50. The HTML-preview navigation contract states its bounds in more than one place (#124, 2026-09)

**Severity**: Low

**Impact**: The 4096-character path bound is a bare literal in `preview-schema.ts` (three schemas) and `preview-navigation-schema.ts`. The **anchor** bound is three different things: `PreviewNavigationPolicy.ts` takes the URL's fragment unbounded, `PreviewOpenFileRequestedSchema` caps it at 512, and the navigation contract at `PREVIEW_LIMITS.NAV_MAX_ANCHOR_CHARS` (1024). A click on a link whose fragment is 513 to 1024 characters is dropped when `emit.ts` validates the event – warn-logged, and nothing happens on screen.

**Recommended Solution**: add `PREVIEW_LIMITS.NAV_MAX_PATH_CHARS` and use it at all four literals; point the link schema's anchor at `NAV_MAX_ANCHOR_CHARS` and cut an over-long fragment where the link intent is built, as the navigator already does for `pushState`.

**Status**: Accepted at #124 QG-8 (AA4, T8) – no realistic producer of such a fragment.

---

### 51. Two #124 main modules have no direct unit test (#124, 2026-09)

**Severity**: Low

**Impact**: `src/main/services/preview/previewLiveVisibility.ts` (334 lines when filed, 342 on 2026-10-29) and `previewLiveWiring.ts` (371 then, 445 now) are reached only through the `PreviewLiveView` / `PreviewViewService` tests and e2e. `previewLiveVisibility.ts` owns the synchronous-hide invariant that keeps an untrusted page from covering Erfana's own permission prompt.

**Recommended Solution**: a direct test file for each, behind a per-file coverage floor.

**Status**: Accepted at #124 QG-8 (C2).

---

### 52. In-page `preview:pageChanged` events are not coalesced (#124, 2026-09)

**Severity**: Low

**Impact**: `emit.ts` sends one `preview:pageChanged` per same-document step (a hash change, `pushState`), with no ceiling of its own. Its comment relies on Chromium throttling same-document navigations; **that has not been verified for `location.hash`**. A page looping hash changes can drive one IPC message and one store update per step. The history half is closed – a step with no recent gesture replaces the entry rather than adding one.

**Recommended Solution**: verify the throttle, then coalesce same-document events only – carefully, because the renderer matches each `pageChanged` to the move it announced, so a collapsed event loses an announcement.

**Status**: Accepted at #124 QG-8 (C6, T2).

---

### 53. A replaced history entry bumps the generation, so Back can silently do nothing (#124, 2026-09)

**Severity**: Low

**Impact**: `replaceCurrent` in `src/main/services/preview/previewTabHistory.ts` bumps `generation` on a replace as well as a push. The generation is the check/commit token of `preview:navigate`, so a scroll-spy page that changes `location.hash` between a Back check and its commit makes the commit answer `PREVIEW_NAV_SKIPPED`, and the press appears to do nothing; a second press works. The window is one IPC round trip.

**Recommended Solution**: decide whether a replace should carry the generation forward – which re-cuts the renderer's history-sync contract.

**Status**: Accepted at #124 QG-8 (T3).

---

### 54. The two `.html` path gates disagree about NTFS alternate data streams (#124, 2026-09)

**Severity**: Low

**Impact**: `BrowserLaunchService` refuses a Windows alternate-data-stream spelling such as `C:\p\tool.exe:x.html` (`namesAlternateDataStream`), but the preview's own page gate, `isPreviewPagePath` in `previewLinkDisposition.ts`, still accepts it. Content stays confined, and the file has to be named with stream syntax for it to matter.

**Recommended Solution**: share one `isHtmlName` between the two. Deferred because it edits the preview's path gate, the most security-sensitive code on the branch. **Windows UAT update 2026-09-15**: the `BrowserLaunchService` half was exercised on a Windows host (#130) — the `namesAlternateDataStream` table cases and the `NOT_HTML` refusal run and pass there, and a real alternate data stream was created on disk to confirm the shape. The gate *disagreement* itself was not re-examined, so this entry stays open.

**Status**: Accepted at #124 QG-8 (T6).

---

### 55. `role="toolbar"` without roving tabindex, app-wide (#124, 2026-09)

**Severity**: Low

**Impact**: The preview toolbar (`PreviewChromeBand.tsx`) puts its controls in a `role="toolbar"` with one tab stop each and no arrow-key navigation – as do `ActivityBar.tsx`, `MarkdownToolbar.tsx`, `MermaidToolbar.tsx`, `ImageViewerToolbar.tsx` and `ChatBubble.tsx`. The ARIA toolbar pattern expects one tab stop plus arrow keys.

**Recommended Solution**: one shared roving-tabindex hook applied to all of them, or downgrade the role to `group` everywhere. Changing only the preview toolbar would make the app inconsistent. The target contract is drawn on the [Toolbar card](design-system/system/components/toolbar/index.html) (proposed), whose defects list names `MarkdownToolbar.tsx`, `MermaidToolbar.tsx` and `ImageViewerToolbar.tsx`.

**Status**: Accepted at #124 QG-8 (U3) – a repo-wide task.

---

### 56. HTML preview: Forward has no button (#124, 2026-09)

**Severity**: Low

**Impact**: By design the toolbar renders Back and the link-mode toggle only. Forward exists as a key (Cmd+] / Alt+Right Arrow, named in Back's tooltip) and as the failed banner's return button, so a mouse-only reader who went Back cannot go forward again.

**Recommended Solution**: a product decision – add a Forward control, or keep the keys documented ([keyboard-shortcuts.md § HTML preview](./keyboard-shortcuts.md#html-preview)). Raised for UAT.

**Status**: Accepted at #124 QG-8 (U5).

---

### 57. HTML preview: the failed banner moves focus as its alert mounts, and badge copy reads like the design (#124, 2026-09)

**Severity**: Low

**Impact**:
- `PreviewBanner.tsx` focuses its action button in the same commit its `role="alert"` region mounts, so a screen reader may drop the message. Focus lands inside the region, so the text stays reachable. (U7)
- Failure-badge entries such as "srcdoc frame – shown anyway; the depth limit covers src frames only" read as design-document language, and a group heading counts entries, not frames ("Too many frames (1)" above "12 frames over the limit of 50 were left empty"). (U11)

**Recommended Solution**: delay the banner focus by one animation frame, as `usePreviewMoveAnnouncer` does – but only after a real screen-reader check, since no automated test proves the delay changes what is announced. Agree the badge wording at UAT, then change it in `src/shared/previewFrameBadgeText.ts`.

**Status**: Accepted at #124 QG-8 (U7, U11); both on the UAT list.

---

### 58. Smaller accepted trade-offs from #124 (2026-09)

**Severity**: Low

- **`preview:open` checks no page type or eligibility for a tab's first page** (RX2-6). The renderer checks eligibility before it makes the tab, and the page is re-confined on the real root, so contents stay project-confined; a first open of a page that became ineligible in between is not refused main-side. The resume half of this entry (RX3-1) is closed: a resume whose saved page fails the gate now checks `.html` and eligibility and fails closed (QG-7 item 11, `previewViewNavigation.ts`). Fix: one eligibility check in `preview:open`.
- **Cross-token subresource reach** (RX4, pre-existing). The CSP's `script-src`, `style-src`, `img-src` and friends name the `erfana-preview:` scheme, not the page's own token, so a page that knows another live view's token can load a subresource under it; the protocol handler still confines every request to that token's root, and tokens are unguessable 32-hex values. #124 narrowed only `frame-src` to the own token.
- **`srcdoc` frames past the caps still run** (user answer 9). `will-frame-navigate` never fires for them, so one past `MAX_FRAME_DEPTH` or `MAX_FRAMES_PER_PAGE` is shown and listed rather than stopped. The caps are a robustness limit, not a security boundary ([security.md](./security.md) accepted risk 18).
- **An approval that lands during a same-tab move cancels the move** (RS3-3 residual). Allow reloads the old page through `startPageLoad`, which replaces the move's pending load; the tab stays on the old page while the other tabs showing the target were already closed. The window is tens of milliseconds. Fix: while a navigation is pending, rebuild the CSP at once and run the approval reload after the pending load ends.
- **Preview constants live in two files** (RA13). #124's limits are in `src/shared/preview-limits.ts` because `constants.ts` is past the cap; the older `PREVIEW` block stays in `constants.ts`.
- **An editor opened through a symlink alias is not matched** (RS12). "One file, one tab" compares project-space paths (`pathsEqual`), so an editor tab opened by another spelling of the same file is not closed by a move.
- **Multi-window keys** (RA11). Preview panel ids are unique per window only; anything that must span windows needs a (`windowId`, `panelId`) key. The app ships one window today.
- **Linux has no default-browser detection.** "Open in default browser" always takes the fallback there (`shell.openPath`, the system's `.html` app).
- **No renderer-side busy timeout for "Open in default browser".** The button stays busy until main answers, relying on main's 10 s launch limit.
- **Export to PDF shows busy with `disabled`, not `aria-disabled`**, unlike the toolbar's other tools – Chromium drops focus from a control the moment it becomes `disabled`.
- **The design claims ledger cannot composite translucent colours.** `--color-bg-selected` is translucent, so two pressed-fill contrast pairs on the permission-band card are checked by hand at the walk-through instead of generated.
- **The preview toolbar row has no overflow cue** (QG-11a Q29). At the minimal toolbar tier, or with a three-digit chip, the row scrolls sideways with no visible scrollbar and nothing that says more is there (`PreviewNavControls.css`, the `.erf-band__bar` rule: `overflow-x: auto`, `scrollbar-width: none`). Keyboard focus scrolls a control into view, but a mouse user may not know the chip and Open in default browser are there. Fix: an edge fade or an overflow menu, decided at the permission-band card walk-through.
- **Releasing an autosave hold does not re-arm the 30 s safety net** (QG-11a). While the unsaved-changes prompt of a preview move is open, the editor's autosave is held: `cancelAutoSave()` clears both `useAutoSave` timers, the 2 s debounce and the 30 s maximum. The release (`MarkdownEditorPanel.tsx`, through `useEditorSaveRegistration`) calls `signalChange()`, which re-arms only the 2 s debounce; the 30 s timer starts again only when the buffer next turns modified. The debounce still writes the edits, so nothing is lost – but until that next save, continuous typing that never pauses for 2 s has no 30 s cap. Fix: a `useAutoSave` re-arm that restarts both timers while the buffer is modified.
- **A window-edge resize hold takes no fresh still picture on release** (QG-11a). `release()` in `previewLiveVisibility.ts` only shows the view again; nothing captures. The cached picture therefore keeps the pre-resize layout until the next pipeline run, or the idle refresh that follows real input to the page (`previewStillFrameFreshness.ts`), captures again. A load that finishes *during* the hold is worse off: the pipeline drops the picture because `isWanted()` ignores the hold, and its `captureWhileVisible()` then refuses because the view is not drawn, so the tab has no picture until the next capture. Relatedly, the comment above that check (`previewLivePipeline.ts`, "Drop the old picture only when a new one will follow") is inaccurate: a watched-file save already drops the picture unconditionally in `handleReloadDecision`, hidden tab or not. Fix: start a capture once `release()` shows the view, and either gate the pipeline's drop on `isDrawn()` or rewrite the comment to match what the code does.
- **An autosave already in flight can still land while the unsaved-changes prompt is open** (QG-11a round 2). The hold only cancels the `useAutoSave` timers (`cancelAutoSave()`); it does not stop a save that has already started. If the 2 s debounce fired just before the move's check IPC, `handleSave` in `MarkdownEditorPanel.tsx` is still awaiting `pauseWatch()` and `writeFile` before it clears the dirty flag, so the edits can reach disk while the prompt says they will be lost – a tens-of-milliseconds window. Fix: let the hold wait for a save in flight (the panel's `markSaving` state), or re-check `isDirty` after the answer.
- **Unverified: focus may stay on the hidden page while the unsaved-changes prompt is open** (QG-11a round 2). When an in-page keyboard link activation or a forwarded Back/Forward opens the prompt, nothing in main returns native focus to the host: the only main-side `.focus()` calls for the preview are `previewHostFocus.ts` (for f/w/Escape) and `PreviewLiveView.ts` `focusPage`. If Chromium does not move focus away when the view is hidden, Enter or Tab may still reach the hidden page instead of the dialog. Needs an e2e or UAT check (UAT P3-15).

**Status**: Accepted — recorded from the #124 design reviews (§12), the Phase 5 journal and QG-11a.

---

### 59. HTML-preview production contracts have optional members only for test fakes (#124, 2026-09)

**Severity**: Low

**Impact**: `PreviewEmitters.resizeHold` and `pageChanged`, `IPreviewStillFrameCache.markStale`, and `checkEligibility` in the service and live-view deps are optional so older test fakes stay valid. The one composition root, `buildPreviewGraph.ts`, passes all four, but a new wiring would compile without them and silently drop page changes, resize-hold asks or stale marking; a missing eligibility check fails closed.

`PreviewWebContentsHandle.focus?()` (`PreviewSessionFactory.ts`) is optional for the same reason (QG-11a Q8). The composition root passes a real `webContents`, which has `focus`; a wiring without it makes `PreviewLiveView.focusPage` answer `false` silently, which turns the keyboard route into the page off.

**Recommended Solution**: make them required behind shared fakes in `src/main/services/preview/__test-helpers__/` when those test files next split.

**Status**: Accepted at #124 QG-6 (A1).

---

### 60. Dependency direction is convention only (#124, 2026-09)

**Severity**: Low

**Impact**: Half closed. The layer rules in `eslint.config.mjs` now lint-block `src/shared/**` from importing `src/main`, `src/renderer`, `src/preload` or `electron`, and `src/main` from importing the renderer or preload. Nothing yet lint-blocks `src/main/ipc/**` from reaching preview internals past the `PreviewViewService` facade, and some files do: `emit.ts` imports `previewInputForward` and `lifecycle-handlers.ts` imports `previewBoundsDropLog` by value.

**Recommended Solution**: a `@typescript-eslint/no-restricted-imports` pattern for preview internals in the `src/main/**` block, which already carries the `ipcMain` rule and the layer patterns (flat config replaces a rule per file, so it cannot be a separate block). The composition root `buildPreviewGraph.ts` needs an exception.

**Status**: Accepted at #124 QG-6 (A9) – a repo-wide lint policy.

---

### 61. Tooling and test follow-ups from #124 (2026-09)

**Severity**: Low (the preload coverage gap: Medium)

- **`src/preload/index.ts` is barely covered.** Measured at #124 QG-8: 54 % lines, 12.5 % functions. The preload project as a whole is at 64.45 % lines / 30.40 % functions, below the 80 % line target, entirely because of this file; #124's own `previewBridge.ts` is at 100 %. The preload floors were raised only to what is met today. **Update (v0.22.0)**: the project-wide preload floors were set to the measured values rounded down, minus one point: 74 % lines, 53 % functions, 97 % branches and 74 % statements. **Update (2026-10-25)**: re-measured after the vitest 3 → 5 upgrade, which counts `index.ts` very differently; the floors in `vitest.preload.config.ts` are now 97 % lines, 97 % functions, 97 % branches and 98 % statements, so this gap is closed as measured.
- **Prettier config and code disagree on arrow parentheses.** `.prettierrc.json` says `"arrowParens": "avoid"`, while most single-parameter arrows in `src/` are written with parentheses. Nothing runs `prettier --check` in CI, so the mismatch is invisible until someone runs `npm run format`, which would rewrite a large share of the tree. Decide which way, then either change the setting or reformat in one commit.
- ~~**The vitest advisory** (GHSA-82fw-gwwq-j7x9, three moderate dev-only findings in `vitest`, `@vitest/mocker` and `@vitest/coverage-v8`) needs a major upgrade~~ – the major upgrade has landed: `package.json` now pins `vitest` and `@vitest/coverage-v8` at `^5.0.5` (tracked in [#126](https://github.com/qodeca/erfana/issues/126); that it clears the advisory is inferred, not re-audited here). Not shipped in the app.
- ~~**electron-builder 26.16.1**, a non-major release after the pinned 26.15.3, was flagged by the #124 audit and not yet evaluated.~~ ✅ Done: `electron-builder` 26.16.1 (prepared for 0.21.0, [#163](https://github.com/qodeca/erfana/issues/163)) shipped with v0.22.0 and cleared the nine build-time advisories the old `@electron/rebuild` pin held in place; `package.json` now pins 26.18.0.
- ~~**`MonacoPage.focus()` clicks once, too early after mount**~~ ✅ Done: `MonacoPage.focus()` (`e2e/pages/monaco.page.ts`) now clicks again until Monaco reports focus (`toPass({ timeout: 4000 })`).
- **Three small review carry-overs:** `createMockMenuContext` (`ProjectTree/__test__/testUtils.ts`) has no `openInBrowser`, so tests pass an override; the `suggestedName` parameter of `exportPdf` in `PreviewViewService.ts` / `previewViewTypes.ts` is now a fallback and should be renamed `fallbackName`; the same-tab Find e2e checks the match total, not the "1 of 1" text. (The `dismissAllToasts` and `toastOf` copies in `e2e/pages/html-preview.navigation.ts` are gone: every spec imports them from `html-preview.browser.ts`.)
- **Main coverage floors for shared modules** (QG-11a Q10). The `vitest.main.config.ts` coverage `include` now instruments all of `src/shared/**/*.{ts,tsx}`, but #124's shared modules (`src/shared/ipc/preview-navigation-schema.ts`, `dropReporter.ts`, `stablePathDigest.ts`, `previewNavKeys.ts`) still carry no per-file floor. Fix: add floors for those modules.

**Status**: Open — recorded at #124 Phases 8–10 and QG-11a.

---

### 62. HTML preview: untrusted page HTML is parsed on the main process (#124, 2026-09) ✅ Resolved (v0.23.0)

**Severity**: Medium

**Impact**: To find what a previewed page loads (for auto-refresh) and the frames it contains, the post-load pipeline parses the page's HTML with parse5 synchronously in the main process, on every load and save – the entry page, bounded at `PREVIEW.MAX_ENTRY_HTML_BYTES` (4 MiB), and since #124 also the documents of its frames. Parsing cost can grow much faster than file size for some markup, so a hostile or generated project file can block the whole app for a long time. Availability only: no confinement or egress impact.

**Problem**: The entry-page parse predates #124 (#74). A cap on the new frame walk alone would not remove the worst case, because the entry parse already allows it, and a cap tight enough to matter on the entry would stop auto-refresh on large legitimate pages.

**Recommended Solution**: parse off the main thread with a hard timeout, as `HtmlToDocxConverter` already does with its killable utilityProcess, and treat a timeout as "no links".

**Status**: Open — accepted at #124 QG-11a (Q11); the follow-up is tracked in a private security advisory.

**Resolved (v0.23.0, commit `79eea0f6`).** The link scan now runs in its own `worker_threads` worker (`previewLinkScanWorker.ts`, driven by `PreviewLinkScanWorkerAdapter.ts`): one worker for the whole process, a serial queue, the entry page and every frame document scanned there one at a time (`previewFrameSources.ts`). Each request has an answer budget of 10 s plus 1 s per queued megabyte, after which the worker is terminated; the worker runs under a 512 MB heap ceiling. A failure (`busy`, `timeout`, `crashed`, `malformed`, `unavailable`) means no links for that document – the page is never scanned on the main thread instead. Repeated worker deaths back off (1 s doubling to 30 s), and past the restart limit the scan stays off for the session, so auto-refresh watches each page's own file only. It is a worker thread rather than the killable `utilityProcess` recommended above. The number is kept so existing references to "item #62" stay valid.

---

### 63. HTML-preview main process: three structure follow-ups (#124, 2026-09)

**Severity**: Low

- **The gated IPC handler shape is hand-copied** (Q6). Sender gate (`isTrustedSender`) → `safeParse` → service call → `redactedLogError` is written out in `focus-handlers.ts`, `navigation-handlers.ts`, `find-handlers.ts` and `lifecycle-handlers.ts` (all in `src/main/ipc/preview/`), and the `BrowserWindow.fromWebContents` default for the sender's window is repeated in three of them. A new channel can reorder the gate or drop the redaction. Fix: one `registerGatedPreviewHandle(channel, schema, run)` plus a `senderWindow` helper, when the next preview channel is added.
- **"A view belongs to one window" is checked in four places** (Q7): `previewViewFocus.ts`, `previewViewNavigation.ts` and twice in `PreviewViewService.ts`, so the (`windowId`, `panelId`) key of entry #58 (RA11) would touch all four. Fix: one `PreviewViewRegistry.entryIn(panelId, windowId)`.
- **`previewStillFrameFreshness.ts` also owns the history gesture clock** (Q9). Its header says so; its name does not. Fix: rename it to `previewInputWatch.ts`, with its tests and its per-file floor key in `vitest.main.config.ts`, when it is next edited.

**Status**: Accepted at #124 QG-11a (Q6, Q7, Q9) – refactors with no behaviour change.

---

### 64. `BrowserLaunchService` answers LAUNCH_FAILED on Windows for a forced-darwin launcher (#130, 2026-09)

**Severity**: Medium

**Impact**: One case in `BrowserLaunchService.integration.test.ts` ("runs /usr/bin/open on macOS with the real path as one argument") builds a darwin launcher by hand — `createBrowserLauncher({ platform: 'darwin', … })` with a mocked `execFile` that resolves — and calls `service.openFile(…)` on a project opened through a symlinked folder. On macOS and Linux it returns `{success: true}`. On a Windows host it returns `OPEN_IN_BROWSER_LAUNCH_FAILED`, so the mocked launcher is never reached.

**Problem**: **The cause is not understood.** The launcher's platform is passed as a pure argument, so the divergence is upstream of it, somewhere in `BrowserLaunchService.openFile`'s own path handling. A sibling case at the same fixture opens the identical non-ASCII filename through the gated IPC handler and passes on Windows, so the filename is not the trigger. This is an unexplained platform divergence in the service that hands a URL to the operating system, which is worth more than a test skip.

**Recommended Solution**: instrument `openFile` on a Windows host and find where the darwin-launcher path diverges — most likely the symlinked-project resolution or the launcher-selection branch. Then either fix the service or replace the skip with an assertion that documents the real Windows behaviour.

**Files**: `src/main/services/browserLaunch/BrowserLaunchService.ts`, `src/main/services/browserLaunch/browserLauncher.ts`, `src/main/services/browserLaunch/BrowserLaunchService.integration.test.ts` (the `it.skipIf` and its comment).

**Status**: Open — found on 2026-09-15 while narrowing three over-broad `describe.skipIf(win32)` blocks in #130. The skip is now scoped to this one case, with the reason recorded at the skip; the other 18 cases in that file run on Windows.

---

### 65. Accepted trade-offs from #211 (2026-09)

**Severity**: Low

The `files.exclude` list, the project path filter and the Windows native directory watcher ([#211](https://github.com/qodeca/erfana/issues/211)). Accepted at the QG-6 (A), QG-7 (L), QG-8 (C) and QG-11a (R-L5, D1) reviews; one line each, with where.

- **A1 – the hidden list is stored twice.** `FileService.hiddenPatterns` (set by `setHiddenPatterns`) and the `ProjectPathFilter`'s hidden names both come from `tree.hiddenPatterns`; the walk tests its own copy (`isSkippedEntry` in `FileService.ts`), so a caller that sets one without the other makes the tree and the watcher disagree. Fix: when a filter applies, test hidden names through it and keep the `FileService` list only as the no-filter fallback. Where: `ProjectService.applyProjectSettings`, `FileService.ts`.
- **A2 – a rollback leaves the watcher on the new project's filter.** If `persistProjectChange` fails after step 8 of `switchProject`, `rollbackServices` restores the old path, but `DirectoryWatcherService` keeps the new filter (`FileService` ignores a filter whose root is not the current project; the watcher never reads the root). Fix: a `ProjectPathFilter.appliesTo(projectPath)` both use, or reset both filters in `rollbackServices`. Where: `ProjectService.rollbackServices`, `DirectoryWatcherService.setPathFilter`.
- **A3 – the plan caps are enforced three times with hand-typed constants.** `MAX_SPLIT_PATHS` / `MAX_WALK_HINTS` / `MAX_SPLIT_DEPTH` in `projectPathFilter.ts`, `DEFAULT_MAX_SPLIT_PATHS` (128 = 64 + 64) / `DEFAULT_MAX_SPLIT_DEPTH` in `NativeRecursiveWatcher.ts`, and `WalkHintCollector` in `FileService.ts`, which keeps one hint past the cap so the filter can report `planCapped` – an implicit contract. Fix: derive the watcher's defaults from the filter's constants and pass the capped flag with the hints (`replaceWalkHints(list, capped)`).
- **A4 – files over the 500-line guideline.** `src/main/services/watcher/NativeRecursiveWatcher.ts` is 1,041 lines (measured 2026-10-25 and frozen there by the max-lines baseline; 967 earlier, 913 at the review); `DirectoryWatcherService.ts` grew to 1,291 lines (991 before #211, entry #26) – split in lens review finding [65] (420 lines, entry #26). Fix: move the path helpers (`stripNamespace`, `selfKeyOf`, `childRelOf`, `buildSplitFolders`) to a `nativeWatchPaths.ts`, extract a resync debouncer, and replace `warnLimited` with `RateLimitedLogger` given an injectable clock; keep listings with the watch lifecycle.
- **L1 – no size cap before a project settings file is parsed** (pre-existing). `ProjectSettingsService.readSettingsFile` reads and `JSON.parse`s `.erfana/settings.json` whatever its size, and a cloned repository controls that file. Fix: `stat` first and refuse anything over about 1 MB.
- **L2 – nothing in the tree says the project's exclude list hid something.** A cloned repository can hide files this way; `tree.hiddenPatterns` has had the same gap. Fix: a tree indicator, which is new UI and needs a design-system card first.
- **L4 – some watcher and walk log lines still carry full paths** (pre-existing). `DirectoryWatcherService` interpolates `dirPath` into its start, stop, restart and error lines, and `FileService: readDirectory error recovered` logs `path` and the raw error message. The #211 lines carry codes and counts only. Fix: `pathDigest` and `err.code`, as the #208 walk lines do.
- **L5 – a hostile pattern list can stay just under the match budget and never trip the tripwire.** The per-call budget (20,000 comparisons) and the 100-overrun tripwire bound the worst case, but a list tuned to finish just inside the budget costs about **150–230 µs per match call, measured** (QG-8 T1: a fresh matcher every 99 names across 10,000 hostile names, so the tripwire never fired). The walk makes one call per entry, so on a 222,000-entry project that is roughly 33–51 s of main-thread time for one tree read (arithmetic from the measured figure, not measured itself). Fix, if it matters: a cumulative per-walk budget as well as the per-call one. Where: `src/main/utils/excludeMatcher.ts` (`matchPatterns`).
- **C-L3 – chokidar's `ignored` test costs more per path than it needs to.** `shouldDropAbs` goes through `toRootRelative`, which runs a lexical containment check, several `path.resolve` calls and a `path.relative` for every path chokidar meets: about 5.7 µs against 0.95 µs for a prefix slice, so roughly 1.5 s of extra main-thread time over a 300,000-entry macOS scan. Fix: resolve the root once per watch and slice when the path starts with `root + sep`. Where: `DirectoryWatcherCore.shouldDropAbs` (`watcher/DirectoryWatcherCore.ts`), `projectPathFilter.ts` (`toRootRelative`).
- **R-L5 – (Windows) a folder created while the watcher holds its 512 handles gets no watch and no re-read.** `openChild` logs `Native watcher: handle cap reached, folder left unwatched` and still emits `addDir`, so the folder shows in the tree, but nothing requests a resync: changes inside it do not show live until the project is closed and opened again. Fix: a re-plan that frees a handle but never collapses a split parent folder holding excluded churn back into one recursive watch – that would bring back the #211 overflow re-reads. Where: `NativeRecursiveWatcher.ts` (`openChild`, the handle-cap branch).
- **D1 – (Windows) a root whose real path cannot be resolved is watched as given.** `realpathSync.native` can fail on some RAM, network or virtual drives; for any code other than `ENOENT` (or `EPERM`, reported as `ENOENT`), `resolveRealRoot` logs `Native watcher: resolving the root failed, watching it as given` and every handle opens under the caller's spelling, which may be an 8.3 short name. Harmless on Electron 39's libuv 1.51.0, which does not abort on a short-name watch ([W0 spike](./spikes/211-windows-fs-watch.md)). **The re-check trigger has fired:** Electron 44.9.0, which v0.22.0 ships, bundles libuv 1.52.1 (read with `ELECTRON_RUN_AS_NODE=1 electron -p process.versions.uv` on 2026-10-25), the line this entry was waiting for; [File watching § Watch backends](./file-watching/README.md#watch-backends-211) now treats the `realpathSync.native` guard as load-bearing. Whether this fallback path aborts on such a drive has not been tested. Fix: re-check R13 (the short-name abort, [design](./designs/large-projects/211-large-project-windows-watcher.md) §8) and the D15 self-event match on such a drive. Where: `NativeRecursiveWatcher.ts` (`resolveRealRoot`).

**Status**: Accepted — recorded from the #211 QG-6, QG-7, QG-8 and QG-11a verdicts. User-visible limits of the same change are in [Known issues § Excluded folders](./known-issues.md#excluded-folders-filesexclude-known-limits).

---

### 66. Two unused leftovers in the comments code (spec 024, 2026-11)

**Severity**: Low

- **`COMMENT_FILTER_ATTENTION` has no user.** `src/renderer/src/constants/commentTestids.ts` still defines `COMMENT_FILTER_ATTENTION: 'comment-filter-attention'`, but no file under `src/` or `e2e/` reads it; the drawer filter it named was replaced by `COMMENT_FILTER_CANT_EDIT`. It is still counted in the 145 `COMMENT_` ids that `testids.test.ts` checks, so removing it means changing that count. Fix: delete the id and lower the count.
- **`CommentPickerRoleSchema` keeps a value nothing produces.** The enum in `src/shared/ipc/preview-comment-schema.ts` includes `'element'`, but `roleOf` in `src/main/services/preview/comments/commentPickerStep.ts` falls back to `'section'` and never returns it. The value stays because the `PIN-C-002` snapshot (`src/shared/ipc/preview-comment-schema.pin.test.ts`) pins the schema's wire shape. Fix: drop the value and regenerate the snapshot in the same change, on purpose.

**Status**: Open – left for a follow-up; neither changes behaviour.

---

## Code Quality Improvements

### Documentation Token Efficiency

Ongoing effort to keep `docs/` concise and high-value for Claude Code.

**Completed**:
- Archive outdated architectural-review/ ✅
- Condense logging.md (525 → 239 lines) ✅
- Condense terminal/README.md (code examples → tables) ✅
- Condense CHANGELOG.md (old versions compressed) ✅
- Inline the small editor stubs (2026-08-23) ✅ – `docs/editor/{toolbar.md, scroll-sync.md, monaco-configuration.md}` were merged into `docs/editor/README.md` (§ Monaco configuration, § Scroll synchronization, § Formatting toolbar) and deleted; both inbound refs – `docs/rendering/README.md` and `docs/archive/resolved-issues.md` – now point at `../editor/README.md#scroll-synchronization`

**Remaining**:
- Consolidate troubleshooting files (troubleshooting.md + troubleshooting-advanced.md)
- Reduce code example verbosity across remaining files

**Note**: docs/future/ (10,958 lines of Markdown, re-measured 2026-10-25) preserved for future graph-engine implementation.

---

## Resolved Issues

- ✅ HTML preview parses untrusted page HTML on the main process (#124, entry #62) – v0.23.0 moved the link scan of the page and its frames into a worker thread (`PreviewLinkScanWorkerAdapter.ts`); a failure means no links, never a main-thread scan
- ✅ `IMAGE_EXTENSIONS` duplicated across the process boundary (#73) – the extension list, the MIME map and the regex derived from them moved to `src/shared/ipc/image-formats.ts`; `imageRead.ts` (main) and `imageUtils.ts` (renderer) both import it instead of each declaring their own
- ✅ LanguageSelect missing `id` for label association (#42) – optional `id` prop on `LanguageSelect`, passed as `id="transcription-lang"` by `TranscriptionDialog`, so clicking the label focuses the select
- ✅ BaseDialog lacks Tab-cycling focus trap (#42) – Tab cycling, escaped-focus recovery and a `focusout` rescue for controls that become disabled now live in BaseDialog behind the opt-in `trapFocus` prop; the per-dialog `handleFocusTrap` copies were removed
- ✅ Worker thread statusCache crash (v0.9.2) – persistent isomorphic-git cache caused V8 cppgc assertion after ~42 min; replaced with per-call cache
- ✅ Git status main-thread blocking (v0.9.0, #147) – offloaded to worker_threads with native git fallback
- ✅ EMFILE cascade in DirectoryWatcherService (v0.9.0, #146) – restart logic + RateLimitedLogger
- ✅ Terminal Scroll Jump (v0.3.1)
- ✅ Terminal Flickering (v0.3.2)
- ✅ EPIPE Errors (v0.4.0)
- ✅ Panel Resizing (v0.1.0)
- ✅ Monaco Editor CDN Loading
- ✅ Scroll Synchronization (v0.3.0)
- ✅ Plain Code Block Rendering (v0.3.0)

---

## Future Enhancements

### Graph Engine (in progress on the `graph` branch)

**Status**: The R1 contract freeze has landed on the `graph` branch – the analysis and architecture issues #19, #20 and #21 are closed, and the implementation chain #22–#32 (DB layer, preprocessing, indexing, search API, UI surfaces, MCP server, testing) is open. Graph work branches off `graph`, not `develop`; see [ROADMAP.md § Graph engine chain](../ROADMAP.md#graph-engine-chain-on-the-graph-branch) for the authoritative status.

**Overview**: SQLite-based knowledge graph with hybrid search for markdown documents.

**Documentation**: See [docs/future/graph-engine.md](./future/graph-engine.md) for the original design; the frozen contracts and refreshed spec requirements live on the `graph` branch.

**Key Features**:
- Full-text search with FTS5
- Vector embeddings for semantic search
- Graph relationships between documents
- Tag and metadata indexing

**Priority**: High (killer feature for future version)

---

## Deferred-work ledgers (Windows)

### 67. Electronegativity scan findings (spec 025, 2026-11)

**Severity**: Low (no open high finding)
**Scan**: `npx @doyensec/electronegativity@1.10.3 -i src -e 44.9.3` (issue #448 definition of done § 3). It reads `new BrowserWindow({...})` literals only, so settings built elsewhere are invisible to it.

**High – justified, false positive**:

| Check | Site | Why it is not a defect |
|---|---|---|
| `CONTEXT_ISOLATION_JS_CHECK` | `src/main/services/imageExport/ImageRasterizeWindow.ts` (`new BrowserWindow`) | The window's `webPreferences` come from `buildHarnessWebPreferences` in `src/main/services/imageExport/rasterizeSession.ts`, which sets `contextIsolation: true`, `sandbox: true` and `nodeIntegration: false`; `rasterizeSession.test.ts` pins each value |

**Medium and low – reviewed, no change**:

- `SANDBOX_JS_CHECK`, `PRELOAD_JS_CHECK`, `AUXCLICK_JS_CHECK` on the main, PDF, screenshot-overlay and image-export windows: the same blind spot (settings built in a helper or set app-wide); browser tab views use `browserWebPreferences.ts`, pinned by its test, with no preload.
- `OPEN_EXTERNAL_JS_CHECK` (8 sites): the main-side calls sit in `openExternalSafe` and the preview's link-consent flow; the renderer calls go through the preload's single `shell.openExternal` bridge to the `shell:openExternal` handler (`src/main/ipc/shell-handlers.ts`). The final security review re-checks each site.
- `CERTIFICATE_VERIFY_PROC_JS_CHECK`, `CERTIFICATE_ERROR_EVENT_JS_CHECK`, `DANGEROUS_FUNCTIONS_JS_CHECK` (`insertCSS`): test hooks only (`src/main/testHooks/`), compiled out of production builds (`npm run check:no-test-hooks`).
- `CSP_GLOBAL_CHECK` (low): `style-src 'unsafe-inline'` in the app and image-export entries is pre-existing; the local-file server's sandbox CSP is a constant the scanner cannot parse (`LOCAL_SANDBOX_POLICY` in `localResponsePolicy.ts`).

**Re-run 2026-11-03** (after the browser UI, commit b95ca4fc): 1 high, 26 medium, 3 low. The high finding is the same `ImageRasterizeWindow.ts` false positive above. The new medium findings, all reviewed with no change:

- `AUXCLICK_JS_CHECK` and `PRELOAD_JS_CHECK` on the popup host window (`src/main/services/browser/popups/popupWindowElectron.ts`): the host window loads only Erfana's own popup strip page, with `sandbox`, `contextIsolation` and `webSecurity` on, `nodeIntegration` off, and a bundled local preload (`browserPopup.js`, which exposes `browserPopupApi` only). The site's page runs in a separate `WebContentsView` with the browser tab's `browserWebPreferences.ts` and no preload; middle-click opens go through the window-open handler (`popups/TabWindowOpen.ts`).
- `DANGEROUS_FUNCTIONS_JS_CHECK` in `src/main/services/browser/pick/pickModeSwitch.ts`: `insertCSS` with the constant `CROSSHAIR_CSS` at the user origin; no page or user text reaches it.
- `OPEN_EXTERNAL_JS_CHECK` in the renderer (`services/browserTabGateway.ts`, `components/Panels/BrowserPanel/browserDataActions.ts`) and the preload test: these call the browser tab bridge's `openExternal`, whose main handler checks the sender and allows only `http` and `https` before `openExternalSafe` (`src/main/ipc/browser-tab-handlers.ts`). `components/Panels/TerminalPanel/terminalLinks.ts` (Ctrl/Cmd-click on a terminal link) uses the existing `shell.openExternal` bridge and its `shell:openExternal` handler.

**Re-run 2026-11-04** (after the focus fix, commit ca75e26b): 1 high, 26 medium, 3 low – the same findings as the 2026-11-03 run, no new site.

**Re-run**: at every release that touches windows, sessions or `webPreferences`.

### 68. Browser URLs are logged in full, an exception to `redactUserInput` (spec 025, 025-FR-042, 2026-11)

**Severity**: Low (accepted; reconfirmed by the owner 2026-11-01, `specs/spec-t4-025-built-in-browser/requirements/05-notes.md`)

**What**: Erfana's log files may record the full URL of a browser page, path and query included, for navigation errors and load failures, so support can see what failed. This is a deliberate exception to the `redactUserInput` convention in `CLAUDE.md`. Query strings can hold tokens or personal data, and the user guide's Data handling page must say so (025-FR-044).

**Limits that stay in force** (025-FR-064): no page titles, form data, console text, network bodies or typed search text; a failed search-fallback load is logged without a URL; local file paths go through `redactPath`.

**Where the exception applies**: the sites that log a browser URL, each of which carries a comment pointing here. Today there is one: the load-failure log, `page/loadFailureLog.ts` (`logLoadFailure`), called from `page/BrowserTabPage.ts` (`loadFailed`). It writes the error code and the URL with userinfo and the fragment dropped (`failedRequestUrl`), and writes a failed search-fallback load as "search load failed" with no URL. A served local file's load is not under the exception: it is logged as "A browser tab local file failed to load" with its file path through `redactPath` (folders hidden, file name kept), never its loopback address (`http://127.0.0.1:<port>/<token>/…`), as ADR 0012 decision 9 requires. `browserSessionPolicy.ts` (`logDenied`) logs by name with no URL, and `cdp/browserLogBuffer.ts` keeps path and query for the context file, not the log file. Add each new site to this entry when it is written.

**Status**: Accepted. The load-failure site logs the URL and carries the comment (025-AC-042); `loadFailureLog.test.ts` pins the fields.

### 69. The macOS network sandbox cannot write a `session.fromPath()` profile (spec 025, ADR 0009 amendment, 2026-11)

**Severity**: Low (worked around; the owner chose not to file upstream yet, 2026-11-03)

**What**: On macOS Chromium always sandboxes the network service, and Electron 44.9.3 grants that sandbox write access only below `app.getPath('sessionData')`. A profile created with `session.fromPath()` anywhere else gets no cookie database, HTTP cache or network state on disk: it silently works in memory and loses every sign-in at quit. Erfana therefore keeps each project's Chromium profile in `<sessionData>/browser-profiles/<name>/chromium` instead of the project folder the owner first chose ([ADR 0009](./adrs/0009-browser-profile-in-the-project-folder.md) § Amendment 2026-11-03).

**Upstream issue, ready to file** (title: *macOS: `session.fromPath()` outside `sessionData` never persists cookies – the network-service sandbox cannot write there*):

> **Electron version**: 44.9.3 · **OS**: macOS (any; network-service sandbox on, the default)
>
> **What happens.** `session.fromPath(p)` with `p` outside `app.getPath('sessionData')` returns a working session, but its network context cannot open its files: the `Cookies` database, the HTTP cache, Shared Dictionary, Trust Tokens and network state are never written. Cookies live in memory only and are gone after a restart. No error reaches the app; `cookies.flushStore()` resolves.
>
> **Why.** On macOS `IsNetworkSandboxEnabled()` is always true, and the sandbox profile grants write access to the folders the browser client names in `GetNetworkContextsParentDirectory()`. Electron's `ElectronBrowserClient::GetNetworkContextsParentDirectory()` returns only `DIR_SESSION_DATA`, so a `fromPath()` folder elsewhere is outside the sandbox's writable paths (Chromium `sandbox_parameters_mac.mm`).
>
> **Expected.** A session created with `session.fromPath(p)` persists like one under `sessionData`: Electron adds each `fromPath()` folder (or its parent) to the folders it returns from `GetNetworkContextsParentDirectory()` – for example by recording the paths given to `fromPath()` before the network context is created – or documents that `fromPath()` must be under `sessionData` on macOS and fails loudly otherwise.
>
> **Reproduce.** `const s = session.fromPath('/tmp/x')`; load a page that sets a persistent cookie; `await s.cookies.flushStore()`; quit. `/tmp/x/Cookies` does not exist, and after a restart the cookie is gone. The same code with a path under `app.getPath('sessionData')` writes `Cookies` and keeps the cookie.

**Revisit when**: Electron grants `fromPath()` folders to the macOS network sandbox – then the owner can decide whether the Chromium profile goes back to the project folder. Evidence: `specs/spec-t4-025-built-in-browser/verification/evidence/025-AC-052-macos.md`.

### 70. A send's screenshot is PNG-encoded on main's thread (spec 025, 2026-11)

**Severity**: Medium (performance; found by the AAA performance review, round 2)

**What**: each send encodes the capture's full-resolution screenshot and crop with `nativeImage.toPNG()` on the main process's thread (`src/main/services/browser/pick/pickAppSetup.ts`, `encodePng`, called from `capture/captureRender.ts`). While it runs, main handles no IPC: terminal output, window events and every tab's key and mouse routing wait. The measured Explain → terminal p95 is 265.8 ms on the 3840 × 2160 worst case (`docs/performance/browser-025-send.md`), which bounds the block at that size; a 5K or 6K window costs more.

**Fix**: encode in a `worker_thread` (as git status and the preview link scan already do), transferring the bitmap's buffer. It needs its own bundle entry in the build config, so it is a design change rather than an edit.

**Revisit when**: a send is reported to stall the terminal, or before the browser leaves its first release.

### 71. React 19 source lookup – what the source map read leaves open (spec 025, 025-FR-037, owner decision 2026-11-05)

**What**: the React 19 source lookup (`src/main/services/browser/capture/sourceMapLocation.ts`; design § 4) leaves four things open:

- **The stack crosses the protocol uncut.** `_debugStack` is returned by handle and V8 writes its whole stack into the handle's description, so a hostile page can make that one answer large; main reads at most 8 KiB of it. Every other pick read is cut in the page.
- **Reading the description can run page code.** V8 formats the stack when the inspector builds the description, outside the side-effect check, so a page-defined `Error.prepareStackTrace` or `stack` getter runs then – in the page's own world, with nothing it could not do anyway.
- **The page's server sees the read.** The script and map are fetched from main through the tab session (no credentials), so the server can tell that a pick happened. Nothing is cached, so each pick re-reads both (2.8 MB on the React 19 fixture).
- **Local-file pages name no source.** A served local folder admits only its own page's requests, so the main-process read is refused and a React 19 page opened from disk says "source not found".

**Revisit when**: a React 19 local-file page needs a source, or picks on large dev bundles miss the 750 ms budget.

### 72. Known limits and accepted trade-offs from #478 (2026-11)

The review rulings (QG-4b, QG-8 rounds 1 and 2) accepted these as tech debt; the design is in [ADR 0013](./adrs/0013-one-freshness-capability.md) and [File watching](./file-watching/README.md#following-a-file-the-freshness-capability-478). Ids are the review finding ids.

| Id | What is left | Why it was accepted | Revisit when |
|---|---|---|---|
| P3 re-arm | After an atomic save the re-arm reads the new file without the settle wait (the change is plain, not forced). A writer that deletes the file and then streams the new one slowly can show a partial file for a moment; its next change, held by the write gate, corrects it | Settling would add about 75 ms to every atomic save – the main agent write path – on a latency margin of about 20 ms; the temp-and-rename and slow in-place cases of P3 pass | A report of a partial file after a delete-then-stream writer. Idea: settle only when a second stat about 25 ms later shows the size moved |
| Write gap | No file lock: an outside write in the gap of one `lstat` plus one `rename` after the autosave's last check is overwritten (`textWrite.ts`) | A lock is not portable; the check repeats before every rename retry and in-place write | – |
| F36 | When a notice closes, focus is not returned to the editor or image viewer; keyboard users click back into the content | The old notices behaved the same; no criterion requires it | The next notice or accessibility pass |
| A2 / U2 rest | The HTML preview badge merges `outside-project` and `unsupported` into "Auto-refresh stopped", and its copy is a second copy of the notice copy (`htmlPreview.logic.ts`, not shared) | The `limited` badge, the real gap, was fixed | A copy change that must touch both |
| A3 rest | The image adapter maps `file:readImage` failures by matching the error text (`useFileChangeSubscription.ts`); there is no typed status union | The torn-read case was fixed with a one-line mapping to `busy` | A new `file:readImage` failure kind |
| A4 | The tracker lifecycle is repeated in three adapters (editor, image, Markdown images) and the "stamp of a probe" check in six places | A cross-runtime refactor with no behaviour gain at this stage | Another adapter is added |
| A6 | `tooLargeSize` lives outside the one freshness state object (a small deviation from the one-state rule); only the too-large notice reads it | Changing the `ContentState` type now is out of proportion | The too-large notice changes |
| A12 | The HTML preview's same-tab move takes its baseline probe after the navigation commit, so a write in that window is not caught up | The window is narrow; closing it means passing a baseline from each consumer's read | A missed update after a same-tab move |
| C6 | One automatic restart per tab life (reset only by **Reload** or the file coming back): a second unrelated end later in a long-lived tab shows "Auto-refresh stopped" with a working **Reload** | Matches the plain rule "one auto-restart"; the stop is visible, not silent; resetting needs a loop guard | A report of repeated stops in one tab |
| S5 | A comment watch that stops for good is only logged; the drawer shows no notice and no Reload | The drawer has no file notices; a stop signal plus Reload there is new UI that needs a design | A comments design pass |
| S8 | A slow `ready` on a local disk shows the "network drives and WSL" limited copy | The guidance ("checks when you switch") is still right; changing the decided copy touches docs and claims | The copy is reworked |
| U1 | The notice still pushes the editor down when it appears (the planned reserved height was not built) | The conflict bar always did this; a reserved strip is a visible layout change that needs a design-card decision | A Feedback-card decision |
| U3 | The image status region sits outside the full-screen overlay, so changes are not announced there | A rare state; moving the region conditionally is not trivial | An accessibility pass on the overlay |
| U5 | Notice text has no hidden "Warning:" / "Note:" prefix for screen readers | The Feedback card is `proposed` and already lists the prefix as an app-wide follow-up | The Feedback card is decided |
| P1 HTML | The HTML preview updates about 14 ms slower than before #478 (median p50 about 152 ms over 20 Windows runs, against 138 ms at S0); the timing gate now holds it to the measured level (`HTML_PREVIEW_REFERENCE` in `e2e/file-freshness-latency.timing.e2e.ts`) | The cost is the settle wait that keeps a half-written page from showing; the owner accepted it on 2026-11-19 after two fix attempts did not close the gap, and the editor and image tabs got about 3 times faster | The write gate or the settle wait is redesigned, or a user reports the preview feels slower |

**Known volume limit**: macOS reports every volume as local (`volumeKind.ts`), so a network share there gets no limited notice; on Windows a mapped drive is caught only when `realpath` resolves it to its UNC form. Network drives and `\\wsl$` are checked by hand.

### 73. Known limits and accepted trade-offs from #485 and #486 (2026-11)

The QG-8 review of the #485 / #486 / #487 follow-ups (rounds 1 and 2) accepted these as tech debt; ids are its finding ids (`F` round 1, `R` round 2). The trash flow is described in [IPC patterns](./ipc-patterns.md) (`file:deleteFile`).

| Id | What is left | Why it was accepted | Revisit when |
|---|---|---|---|
| F6 | The real `shell.trashItem` is never run by an automated test: unit tests mock it, and e2e swaps it for a stub (`src/main/testHooks/trashHook.ts`) | No CI runner can use a real Recycle Bin / Trash. **The Windows manual check is a merge gate**: delete a file, a folder with a watched subfolder, a folder with a `.git` or `node_modules` subfolder (alone, and with a file below it open in a tab), a file open in a tab, a folder that is a terminal's working folder (expect the in-use error) and a link; each lands in the Recycle Bin and restores. macOS through the erfana-macos session; Linux unverified | Electron or CI offers a scriptable trash |
| F8 | The delete questions' titles "Delete File" / "Delete Folder" are title case and not questions, unlike "Delete permanently?" and the Dialog and Writing cards | Older than #486; both cards are `proposed`, and renaming touches about ten sites (e2e waits, the capture script, `claims.json`, unit tests) | One sweep of every dialog title |
| F19 | A parent folder swapped for a link between the confinement check and the removal can redirect the delete (a time-of-check to time-of-use gap) | Older than #486, and present for every confined write; closing it is a confinement redesign | The confinement layer is reworked |
| F28 | `.dialog-message` has no `overflow-wrap: anywhere`, so a very long name without spaces overflows the delete questions | Older than #486 (the old messages embedded the name too); `Dialog.css` is shared | A small Dialog fix: one line |
| #485 rest | A page reload closes the window's project (`page-reloaded`), but its terminals (PTYs) and its git watcher are cleaned up only when the window is destroyed, not on a reload | Out of #485's scope (the reopen); found while fixing it | Reload cleanup is next touched |
| R5 | The rule for when a released file watch may arm again (held, no project switch suspending it, no delete holding it) is spelled out separately in `attach`, `resumeEntry`, `rearmReleased` and `rearmAll` (`FileWatchCore.ts`, `FileWatcherService.ts`); one `mayArm(entry)` predicate would state it once | The release × project switch × wake tests in `FileWatcherService.release.test.ts` pin the behaviour; refactoring arming in a review round puts the core #478 path at risk for readability only | Arming is next changed |
| R7 | When a delete's release ends, a directory-watch handle reopens its folder without checking that the path is still a plain folder (`releasableWatchHandles.ts`, `ReleasableHandle.unhold`): a subfolder swapped for a junction during the delete would be watched at the junction's target | A local actor must swap the folder within the few seconds of a delete; the lost-events signal makes the native watcher re-list, and its re-list treats links as leaves (inferred, not verified). No data loss, no stale tab. Fix: `lstatSync` before `open()` – not a plain folder or a link: stay closed and signal; gone: stay quiet | The release or the native watcher is next changed |
| R14 | The "gone" (`ENOENT`, `ENOTDIR`) and "in use" error-code sets and the `errorCode` helper are copied again by #486 (`entryProbe.ts`, `releasableWatchHandles.ts`) – the fifth `GONE_CODES` and third `errorCode` copy | Each copy is a two-to-four-code set; consolidating means touching modules outside the change | A shared `src/main/utils/errno.ts` is created for another reason |

### 74. Known limits and accepted trade-offs from Select mode (#507, #508, #509, 2026-12)

The Select mode design review accepted these as tech debt; the design is the [Select mode UAT file](./designs/2026-12-13-select-mode-uat/2026-12-13-select-mode-uat.html).

| Id | What is left | Why it was accepted | Revisit when |
|---|---|---|---|
| State owners | Select mode's state has three owners: the browser (main process, behind the native page view), the Markdown preview (renderer) and the HTML preview (its page-side controller). They share the words (`src/shared/selectMode/selectModeCopy.ts`) and the key matcher (`src/shared/selectModeKey.ts`), but each keeps its own on/off, outline and menu state, so a behaviour change is made three times | Each host reaches the page differently (a native view, the renderer's DOM, an out-of-process page); one owner needs a cross-process state contract that is out of proportion for one release | A fourth host, or a bug where the three tabs behave differently |
| Outline contrast | The outline line (`--color-brand-violet-active`) falls below 3:1 on mid-tone and violet pages (measured on the [Element picker card](./design-system/system/patterns/picker/index.html#contrast)); it clears 3:1 on white and black pages | The muted violet fill still marks the element on any page; a second, contrasting line would bring back the two-tone look the design replaces | A user report of an outline they could not see, or a design pass on the outline |
| Tooltips | The app tooltip (`AppTooltip.tsx`, `useAppTooltip.ts`, `tooltipProps.ts`) gives its text to assistive tech as `aria-description` on the button instead of a `role="tooltip"` element tied by `aria-describedby`; the drawn bubble is `aria-hidden`. #530 replaced the browser's `ToolbarTooltip` (deleted) with it and moved the browser rows, the Markdown and HTML preview bars, the terminal header and the new-tab button onto it, so those no longer use a native `title`. Toolbars that have not opted in (`ToolbarOverflow` without `appTooltip`, for example the Mermaid toolbar) and the other buttons in the #530 audit (A11, A12) still show only a native `title`. Recorded on the [Tooltip card](./design-system/system/components/tooltip/index.html#exceptions) | The bubble is drawn in `#portal-root` and does not show where a live page would cover it, so a `describedby` link could point at nothing; moving every remaining `title` touches toolbars outside #530 | The Tooltip card's markup is adopted for the bubble, or the remaining toolbars opt in |
| Fallback outline without fill | When the outline band window cannot be shown, the engine's own CDP highlight (`pickHighlight.ts`) draws the outline in violet-active with no fill (`NO_FILL`), so Select mode looks lighter there than on the band | The fallback goes through the CDP allow-list unchanged; a fill there would change an allow-listed parameter for a rare path ([ADR 0007](./adrs/0007-pick-overlay-engine-drawn-through-cdp.md) decision 6) | The band is not shown for a real user, or the allow-list is reviewed again |
| One real-time wait in e2e | `e2e/browser-select-send.e2e.ts` waits 10 s of wall-clock time (`waitForTimeout(HELD_OPEN_MS)`), the one documented exception to the condition-based-wait rule (M34) | The #498 hazard it guards – a held capture dropped by a timer while the dialog is open – is about real elapsed time, so no condition can stand in for it | The hold timer moves onto a clock the test hooks can advance |

### 75. Known limits and accepted trade-offs from the Select mode UAT (#530, 2026-12)

What #530 left, in one list (QG F17). The design is the [Select mode UAT file](./designs/2026-12-13-select-mode-uat/2026-12-13-select-mode-uat.html); the menu layer is [ADR 0011, amended](./adrs/0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md). Entry 74's "Status bar by F6 only" row is gone with the status bar.

| Id | What is left | Why it was accepted | Revisit when |
|---|---|---|---|
| M5 – fallback label row | Where main cannot show the browser's Select-mode label window (Wayland, a failed probe), the label is a DOM row above the page that shrinks the page area; a first click right after it appears may land in the 500 ms pointer guard | The child window cannot be placed on Wayland; a row is the honest fallback | Wayland gets a placement API, or a user report |
| Windows menu layer | The menu layer is off on Windows (`menuLayerSupport.ts`), so menus and toasts there still swap the page for its still. The layer was never probed on a Windows host | No Windows run in this work; the fallback is the shipped behaviour | A Windows probe run (`ERFANA_MENU_LAYER=1`) passes |
| Dialogs still swap the page | The comment and prompt dialogs (and other full-window surfaces) hide the live page behind its still; only menus, dropdowns and toasts are in the layer | The spec scopes the layer to menus and toasts first | The layer can host a modal dialog |
| Toast hover in the layer | Hovering a toast drawn in the toast layer does not pause its dismiss timer, as the DOM toast does | The layer reports clicks and keys, not hover | Users miss a toast, or the layer reports pointer enter/leave |
| Layer bundle size | Each layer view loads its own renderer bundle, about 516 kB, twice per window (menu and toast) | Pre-warming needs a loaded page; a split bundle is a build change | Memory per window becomes a concern |
| HTML preview page press | A press in the HTML preview's page does not close an open layer menu; the menu closes on blur only | The press lands in the page's own process; main sees no outside click there | The view's `input-event` is routed to the layer host |
| Browser "still saving" | The built-in browser's Add comment can show "still saving" that never resolves when the file read is slow (the menu may wait up to 2 s) | Rare; the save itself completes | A user report, or the browser comment save gets a timeout |
| Chat bubble after `pastedEnterFailed` | The diagram chat bubble keeps its text when the prompt was pasted but Enter was not pressed | The text is in the terminal; clearing is a polish item | The chat bubble's send words are revised |
| Menu routing in four sites | Whether a menu draws in the layer or the DOM is decided in four places (`ContextMenu`, `ToolbarOverflow`, the toast host, the Select label); option A of QG-6 is one `drawsInLayer` decision they all ask | Each site works and is tested; merging them is a refactor across hosts | The next menu host, or a routing bug in one site |
| `DialogHeader` / `DialogFooter` | The prompt dialog and the comment window each draw their own header and footer on `BaseDialog` (QG-6); shared parts stop at `DialogField`, `ContextBox` and `dialogWords` | Visual parity holds today; a shared header/footer is a component split | A third dialog of this shape, or the two drift |
| Files at the 500-line limit | QG-6 counted five; after the review-fix round these #530 files are at or within five lines of it: `browserAppSetup.ts` (500), `BrowserTab.ts` (500), `previewPageComments/controller.ts` (499), `BrowserTabPick.ts` (498), `PreviewCommentService.ts` (495); `ToolbarOverflow.tsx`, once 495, is down to 479 | Splitting them is unrelated to #530's behaviour | The next change that needs lines in one of them |
| `sendToTerminalId` optional | The renderer's prompt path still has a fallback that pastes through `sendToTerminal` without main's control-character strip when `sendToTerminalId` is absent; it should be required and the fallback removed | Every shipping caller passes it; removal touches the store contract | Next change to the terminal store |
| Label flag in `MenuLayerHost` | `MenuLayerHost.status()` carries `labelSupported`, a Select-label fact, in the menu and toast host (single-responsibility) | Harmless; the renderer reads one status | The label gets a host of its own |
| `tar` below 8 (advisory, pre-existing) | `tar` 7.5.x in the production tree has open advisories fixed in 8.x; the same on `develop` before #530 ([security](./security.md)) | Not introduced by #530; an upgrade is the owner's dependency decision | Before 0.24.2 ships |
| `terser` (moderate advisory) | A moderate advisory on the build-time `terser` (QG-7) | Build tool only, not shipped code | The next dependency refresh |
| e2e default without the layer | Playwright runs with `ERFANA_MENU_LAYER=0` except `e2e/menu-layer.e2e.ts`, so the shipped macOS/Linux path is covered by one spec | The page objects were written for the DOM menu; moving them is test-phase work | The browser and preview specs are run with `ERFANA_MENU_LAYER=1` |
| `⌘⌥M` / `Ctrl+Alt+M` alias | The old Select mode chord is kept for one release | A user habit from #507 | The next minor release |
| HTML preview pastes page text (U1) | The HTML preview's prompts paste the element's HTML and press Enter ([security](./security.md#prompts-to-the-terminal-530)) | Open owner item at UAT | The owner decides on the `@path` capture file |
| Preview reload focus while the window is inactive | When an HTML preview reloads while the Erfana window is not the active one, focus the load took is not handed back once the window is active again (`previewLoadFocusGuard.ts` hands back only while the window is active, so it never raises the window) | Not a regression: before #530 every reload kept the focus | A window-focus hook re-runs the hand-back, with a rule that a click which re-activates the window on the page keeps the focus there |

This doc covers project-wide non-Windows technical debt. For phase-structured deferred items with promotion criteria + risk-if-forgotten:

- [`windows/deferred-work.md`](./windows/deferred-work.md) — D1-D8 (Phase 2 review aftermath, tracked in #168)
- [`windows/deferred-work-phase4.md`](./windows/deferred-work-phase4.md) — D9-D12 (Phase 4 audit aftermath; same issue)

Amendment discipline + promotion-rule conventions in [`windows/contributing.md`](./windows/contributing.md) §"Amendment discipline".

## Related Documentation

- [Known Issues](./known-issues.md) - Complete issue history with solutions
- [Troubleshooting](./troubleshooting.md) - Common problems and fixes
- [Architecture](./architecture.md) - System design and patterns
- [Testing](./testing/README.md) - Test coverage and strategies
- [ADRs](./adrs/README.md) - Architecture Decision Records (index in the README)
- [Design system defects](./design-system/README.md#defects-the-cards-name) - App defects a design-system card names, kept with the cards

---

**Last Updated**: v0.23.1 doc refresh (2026-10-28 – entry #62 resolved in v0.23.0: the page link scan runs in a worker, commit `79eea0f6`) + v0.22.0 doc refresh (2026-10-25 – entry #20 resolved by #133; entry #5 narrowed by the advisory Linux e2e job; entries #25, #32 and #44 brought in line with the `registerConfinedHandle` path policy and the process-wide sender gate; entry #61's electron-builder bullet done and its preload-floor bullet updated; entry #65 D1's libuv 1.52.x trigger recorded as fired on Electron 44; entries #7, #8, #13, #26 and #65 A4 re-measured) + max-lines ratchet (2026-10-24 – entry #26: the 500-line guideline is enforced by ESLint's `max-lines`, with the files already over it frozen at their size in `scripts/max-lines-baseline.json` and kept honest by `scripts/check-max-lines.mjs`; the 2026-09-04 table is kept for its notes) + #211 large projects on Windows (2026-09-29 – entry #65 added from the QG-6, QG-7 and QG-8 verdicts: the hidden list stored twice, rollback leaving the watcher filter, the plan caps enforced three times, the over-cap native watcher and directory watcher files, no project settings size cap, no tree indicator for project excludes, pre-existing full-path log lines, near-budget hostile patterns with the measured per-call cost, and chokidar's per-path `ignored` cost; QG-11a added R-L5, a folder created at the native watcher's handle cap, and D1, a root watched as given when its real path cannot be resolved) + v0.20.0 release (2026-09-16 – #124 shipped, so entries #47–#61 below are released debt, not in-flight debt; no entry contents changed) + #124 multi-page HTML preview (2026-09-15 – entry #19 resolved: the coverage blocks in `vitest.renderer.ts` and `vitest.preload.ts` moved inside `test`; entry #26's two preview rows re-measured after the #124 splits; entry #39's reasoning reopened because `frame-src` is no longer `'none'`; entries #47–#61 added from the QG-6 and QG-8 judgments, the QG-9 carry-forward and the design's Phase 10 list) + doc-accuracy sweep (2026-09-05 – entry #2 updated: schema `id` and parser fallback shipped, template path corrected to `src/renderer/src/prompts/templates/`; entry #36 resolved: `FileService.onProjectPathChanged` wired into `registerPreviewHandlers` in v0.19.0; entries #6, #8, #10 and the `docs/future/` line count re-measured; entry #5's `997ba65` marked pre-migration; Graph Engine status repointed at ROADMAP § Graph engine chain) + #74 HTML preview (2026-08-24 – entries #36–#46 added from the Phase 6/7/8 accepted-tech-debt ledger and the design §7.1 pre-existing items: main-side project-switch teardown unwired, CSP skip-and-badge unreachable on the registry path, main-process memory amplification, `about:` allowed for all request types, `runPipeline` overlapping-run race, `onCrash` reusing `script-error`, the failure badge occluded by the native view, the deferred in-app allowlist view/revoke UI, `isTrustedSender` triplication, the residual `realpath`→open race, and hardlinks defeating confinement) + #73 image export (2026-08-24 – entries #31–#33 added from the design's deferred ledger: the un-re-pointed `ExportLock` copies in `PdfService`/`DocxService`, the missing `isTrustedSender` gate on the `pdf:`/`docx:` export handlers, and the dev-mode origin-only sender check that the rasterize harness satisfies; entry #29 marked resolved, since both `IMAGE_EXTENSIONS` copies now re-point to `src/shared/ipc/image-formats.ts`; D3 in `windows/deferred-work.md` amended to record that `src/main/utils/ExportLock.ts` now exists) + doc-sweep follow-up (2026-08-23 – the editor-stub inlining moved from *Remaining* to *Completed* under Documentation Token Efficiency, verified on disk: the three stubs are gone, their content is in `docs/editor/README.md`, and both inbound refs are repointed; entry #7's `checks.yml`, release-skill and `README.md` citations converted from line numbers to section/step names after the checks.yml numbers were found stale) + doc-accuracy sweep (2026-08-23 – entry #5 repointed from the deleted `e2e/fixtures.ts` to `e2e/fixtures/index.ts` and its dead line ranges replaced with fixture names; entries #7, #13 and #26 re-measured: `security.md` 626 → 661, `scripts/fuses.js` ~1,040 → ~1,715, `scripts/fuses.test.mjs` ~835 → ~1,758, `file-handlers.ts` 601 → 626) + #70 stale preview tabs (2026-08-23 – entries #24–#30 added from the design's accepted-debt ledger and the review rounds: text-only `watchFile` confinement, the `file:getStats` carve-out and its clean fix, the post-#70 over-cap file measurements, genuine deletes not re-arming, the `useFileWatcher` indicator timer, duplicated `IMAGE_EXTENSIONS`, and five smaller accepted trade-offs) + #60 large-project crash + error containment (2026-08-11 – entries #18–#23 added from the change-set reviews: dead `useDragDropTree` API surface, inert `vitest.renderer.ts` coverage block, `test:cov` workspace fan-out, no tsconfig over `e2e/`, shared renderer HTML entry, `ThrottledWorker.workMany` spread-push) + #55 extra-content packaging guards (2026-08-09 – entry #14 added: `assertResourcesSiblingsAllowlist` advisory-on-Windows watch item) + #43 packaging allowlist QG-11a remediation (2026-08-09 – entry #13 added: `scripts/fuses.js` size after the allowlist block; `resolvePackedResourcesDir` call-site count corrected to four) + v0.17.0 doc sweep (2026-08-08 – entry #4 resolved: `LanguageSelect` `id` prop; entries #7, #8, #10 re-measured against the v0.17.0 tree) + #42 camera mirror + dialog focus work (2026-08-07 – entry #3 resolved: BaseDialog `trapFocus`) + PR #245 (2026-06-13 – entry #12 live-verification updated: single-panel detection + mid-session model-switch verified on a Windows host) + #217 Windows Claude status bar (2026-06-10 — entry #12 added: Windows v1 detector limitations) + v0.14.0 doc sweep (2026-06-08 — entries #9 + #10 added from `Transcription/CLAUDE.md` eviction) + v0.9.6 release (2026-05-22 — critical macOS terminal fix `ea3eaf1`) + v0.9.5 release (2026-04-25) + Phase I branch protection refinement (PR requirement removed same day) + entry #7 documenting `security.md` cap constraint (2026-04-25)
