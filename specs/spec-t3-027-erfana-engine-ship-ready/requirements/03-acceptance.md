# Acceptance

## Rules for the agent that checks

1. **Check the real thing, not a report.** Commit messages, pull request text and earlier reports are claims. Run the command, or read the file.
2. **Use the final code.** Take the commit from `BUILD-INFO` of `<TAG>`. A result from an older commit does not count, except for a "before the fix" run.
3. **Write one row per check and system** in `verification/results.md` in this spec folder:

   | Check | System | Machine | Time (UTC) | Commit or tag | Command | Output (copied) | Status |
   |---|---|---|---|---|---|---|---|

4. **Status is one of four:** `passed`, `failed`, `not run` (say why), `blocked` (say who or what it waits for). A skipped test is `not run`. A run of 0 tests is `failed`.
5. **"Each system" and "each script" mean 3 rows:** macOS arm64, Windows x64, Linux x64. The check passes when all 3 pass.
   **One-time checks** are AC-017, AC-020, AC-021 and AC-022. Nobody can repeat them later, so save the full output in `verification/` at that moment.
6. **Change nothing while you check.** Report a fault, and do not repair the work or the test to make a check pass.
7. **Run probes and tests in a virtual machine, in Docker or under Xvfb**, never on the owner's own Mac screen. **Exception (owner decision, 2026-12-25):** the engine tests (G1 in `build/BUILD.md`) and the checks on the finished build may run on that screen, at a time that the owner agrees to.

The final answer to the owner first names the end state: not done, engine part done, or released. Then it has three lists: what is not done yet, what waits for the owner, and what passed. The first list is the clue for the next work, so name the requirement and the next step for each item.

## Test checklist

| ID | Check | Requirement | System | Status |
|---|---|---|---|---|
| 027-AC-001 | Outline follows and is cut, in a probe | 027-FR-001 | Any one | ⬜ |
| 027-AC-002 | Outline follows, in Erfana (runs in Erfana) | 027-FR-001 | Any one | ⬜ |
| 027-AC-003 | 13 outline tests pass, none weakened | 027-FR-002 | Linux | ⬜ |
| 027-AC-004 | New scroll test notices the old fault | 027-FR-003 | Linux | ⬜ |
| 027-AC-005 | Full screen works after a click or key press | 027-FR-004 | Each system | ⬜ |
| 027-AC-006 | Full screen is refused without a click or key press | 027-FR-005 | Each system | ⬜ |
| 027-AC-007 | Full screen test notices a missing patch | 027-FR-006 | Linux | ⬜ |
| 027-AC-008 | race20 cause is written and proven | 027-FR-007 | Linux | ⬜ |
| 027-AC-009 | 20 clean runs | 027-FR-008 | Linux | ⬜ |
| 027-AC-010 | Linux-only work is on main | 027-FR-009 | Linux | ⬜ |
| 027-AC-011 | Dropped 2026-12-25: tests build from a fresh copy | 027-FR-010 (dropped) | – | dropped |
| 027-AC-012 | Every fix has a test result or a reason | 027-FR-011 | Linux | ⬜ |
| 027-AC-013 | Crash files are kept | 027-FR-012 | Each system | ⬜ |
| 027-AC-014 | Missing crash files stop the build | 027-FR-013 | Each script | ⬜ |
| 027-AC-015 | Test crash shows the function name | 027-FR-014 | Each system | ⬜ |
| 027-AC-016 | Written steps are enough | 027-FR-015 | Windows, and one other | ⬜ |
| 027-AC-017 | Same clean source on all systems | 027-FR-016 | Each system | ⬜ |
| 027-AC-018 | Checksums and signatures are correct | 027-FR-017 | Each system | ⬜ |
| 027-AC-019 | Public source equals the built source | 027-FR-018 | Any one | ⬜ |
| 027-AC-020 | Erfana's checks and the owner's yes come first (runs in Erfana) | 027-FR-022 | – | ⬜ |
| 027-AC-021 | A failed Erfana check keeps it a test build (runs in Erfana) | 027-FR-022 | – | ⬜ |
| 027-AC-022 | Finished build is checked before publishing | 027-FR-020 | Each system | ⬜ |
| 027-AC-023 | Full screen patch is small | 027-NFR-001 | Any one | ⬜ |
| 027-AC-024 | Series applies, script tests pass | 027-NFR-002 | Any one | ⬜ |
| 027-AC-025 | Every check has proof | 027-NFR-003 | – | ⬜ |
| 027-AC-026 | A window without focus is refused | 027-FR-021 | Each system | ⬜ |
| 027-AC-027 | Test build is published | 027-FR-019 | Any one | ⬜ |

## Detailed checks

### Select outline

**027-AC-001** (FR-001)
- **Given** a release build with the fix, and a page with a plain `<div>` (no transform, opacity or position style) inside a box with `overflow: auto`,
- **When** you set an outline on the `<div>` with `Overlay.setPersistentOutline`, take a picture, scroll the box by 100 px, take a second picture, and then scroll until half of the `<div>` is hidden and take a third,
- **Then** in pictures 1 and 2 the outline is at the element's `getBoundingClientRect()`, with at most 1 device pixel of difference, and in picture 3 no outline pixel is outside the box, and the outline is still there on the visible part of the `<div>`, with the same 1 pixel limit.
- **Also:** scroll the whole page by 100 px, with an element that is not in a scroll box. The outline stays on it, with the same limit.
- **Also:** prove that the probe can see a fault. Run the same steps on a beta.6 build. If that build shows no fault, run them on a build with an outline that is wrong on purpose. One of the two must fail.
- **Not proof:** a check of ids or rectangles from the DevTools protocol. The fault is only in the drawn picture.

**027-AC-002** (FR-001)
- **Given** Erfana on the build of `<TAG>`,
- **When** you select an element inside a scroll area with Select mode, and scroll the area by 100 px,
- **Then** in the pictures before and after, the outline is on the element with at most 1 device pixel of difference.

**027-AC-003** (FR-002)
- **When** you run `out/Testing/blink_unittests --gtest_filter='InspectorPersistentOutlineTest.*'`,
- **Then** the output shows at least 13 tests run, 0 failed, 0 crashed and 0 skipped.
- **Also:** compare `inspector_persistent_outline_test.cc` with the version in commit `948677d`. All 13 names are there: `UsesTheNodesScrollAndClipNodes`, `ScrollingDoesNotChangeWhatIsPainted`, `LayoutChangeInvalidates`, `AddsNothingToThePage`, `NodeWithoutABoxPaintsNothing`, `HiddenPaintsNothingAndComesBack`, `SeveralOutlinesAndReplaceById`, `CapsTheNumberOfOutlines`, `IgnoresTheNodesEffects`, `LineWidthIsConstantOnScreen`, `InsetLineStaysInsideTheBox`, `InlineElementOverTwoLines`, `NodeInASameProcessIframe`. No `EXPECT` or `ASSERT` line is gone or checks less.

**027-AC-004** (FR-003)
- **When** you run the new scroll test on a build without the outline fix, and then on a build with it,
- **Then** it fails on the first because the position is wrong, and passes on the second.
- **Not proof:** a failure on the first build because of a crash or a compile error.

### Full screen

**027-AC-005** (FR-004)
- **Given** the finished build, a probe app that answers `false` to the `automatic-fullscreen` permission check and grants the `fullscreen` request, and a page in a `<webview>`,
- **When** a real input event clicks a button that calls `requestFullscreen()`,
- **Then** the promise succeeds and `document.fullscreenElement` is set. Repeat with a real key press (`F`) in place of the click, and repeat both with a `WebContentsView`. The results are the same.
- **Not proof:** a probe that answers `true`, or a click made with `element.click()`.

**027-AC-006** (FR-005)
- **Given** the same probe, with a new page that got no input,
- **When** the page calls `requestFullscreen()` by itself,
- **Then** the promise is refused and `document.fullscreenElement` is `null`.
- **Also:** call it again more than 5 seconds after a click that made no request. It is refused, because the click is too old.

**027-AC-007** (FR-006)
- **When** you run the new full screen test on a build without the patch, and then on a build with it,
- **Then** the "after a click" part fails on the first. On the second, all parts pass: after a click, without a click, and without focus.

**027-AC-026** (FR-021)
- **Given** the probe of AC-005 with two windows, and a page that calls `requestFullscreen()` 1 second after a click,
- **When** you click in the page, and give the focus to the other window before that second ends,
- **Then** the promise is refused and `document.fullscreenElement` is `null`.
- **Also:** the same steps without the change of focus go full screen. If they do not, the probe is wrong.

### race20

**027-AC-008** (FR-007)
- **Given** the written cause in the README of the fix that it belongs to,
- **When** you follow its steps on the code from before the repair,
- **Then** the note names the code line that causes the failure, and your run shows the same failure. For a dangling pointer, the note names the object, the line that frees it and the line that still points at it.
- **Also:** the note says if the older timing problem in `scrollable_area.cc` still exists, from at least 20 runs. The runs of AC-009 count.
- **Not proof:** "most likely", or a clean run with no known cause.

**027-AC-009** (FR-008)
- **Given** a test build with DCHECKs (Chromium's extra self-checks) on, and the scenario as a script in the repo,
- **When** you run it 20 times in a row,
- **Then** 20 of 20 runs finish with exit code 0, and `grep -cE '(DCHECK|Check) failed'` prints 0 for each log.
- **The script itself checks the taps**, and ends with an error when one is wrong. A tap in a page in phone mode gives `pointerType` `touch`, 1 `touchstart`, 1 `touchend` and 1 `click`. A tap in the host window, or in a page that left phone mode, gives `pointerType` `mouse`.
- **Or:** AC-008 has passed, and the owner accepted this one named fault in writing, with a date. Then only the lines of that fault are allowed.
- **Also:** `args.gn` shows `dcheck_always_on = true`, or a file that sets it, and nothing switches the dangling pointer check off.

### Engine tests

**027-AC-010** (FR-009)
- **When** you compare the main branch with the Linux branch `test/e4-series-tests`, its changes without a commit, and the helper repairs in the Linux build folder,
- **Then** each Linux-only change is in the file on main, or the row names the commit that replaced it, or the row gives the reason why it is not needed.

**027-AC-011** (FR-010) – **dropped (owner decision, 2026-12-25).** Do not run it, and write no row for it. It was:
- **Given** a new empty folder and a fresh copy of the main branch,
- **When** you run only the commands from `build/BUILD.md` for the test build,
- **Then** `electron`, `content_browsertests`, `content_unittests` and `blink_unittests` build with exit code 0, and you changed no file by hand.
- **Not proof:** a build in the old Linux build folder.

**027-AC-012** (FR-011)
- **When** you run every test in the "Expected list for FR-011" in [02-requirements.md](02-requirements.md) on the final code,
- **Then** there is one row per fix with the test name, the number of tests run, and 0 failures. The 2 older full screen fixes each name the test that covers them.
- **Also:** each file in `series/chromium/order.txt` and each `erfana-fix-*.diff` in `series/electron/` belongs to a row. A new patch with no row makes the check `failed`.

### Crash files

**027-AC-013** (FR-012)
- **When** the build script finishes on each system,
- **Then** the folder for `<TAG>` is outside the build folder, its packed file opens with no error, and it holds a non-empty `.sym` file for the main program (macOS: `Electron Framework`).
- **Also:** the id in the first line of that `.sym` file equals the id of the program inside the release zip.

**027-AC-014** (FR-013)
- **When** you run `bash build/tests/run.sh`,
- **Then** it has one forced-failure test for missing crash files and one for empty crash files, for the shell scripts and for `build-windows.ps1`, and all pass. Each stop message names the missing folder.

**027-AC-015** (FR-014)
- **Given** the program from the release zip of `<TAG>`, not from the build folder,
- **When** a small app calls `process.crash()` and you read the report with the kept files,
- **Then** the crashed thread shows `ElectronBindings::Crash`.
- **Also:** the same report read without the crash files does not show this name.

**027-AC-016** (FR-015)
- **Given** an agent that sees only `build/BUILD.md` and a crash report,
- **When** it follows the text,
- **Then** it finds the files and gets the function name with no other help. Do this twice: with a Windows report, and with a macOS or Linux report.

### Final build

**027-AC-017** (FR-016)
- **When** you read the 3 `BUILD-INFO-<platform>.json` files of `<TAG>`,
- **Then** `electron_version` is `46.0.0-beta.8`, and `series_repo_commit` and `electron_patched_tree` are the same in all 3.
- **Also:** `git merge-base --is-ancestor <series_repo_commit> origin/main` ends with 0.
- **Also:** on each machine, before the build step, `git status --porcelain` in the Chromium folder and in `src/electron` shows no change that the series did not make, and the list of applied patches has nothing from `series/chromium/testing/`. Save this output, because nobody can check it later.

**027-AC-018** (FR-017)
- **Given** a fresh download of all release files,
- **When** you save each public key from the main branch of `qodeca/erfana-engine` with `git fetch origin main` and `git show origin/main:build/keys/<K>.pub > <K>.pub`, and run `minisign -V -p <K>.pub -x SHASUMS256-<K>.txt.minisig -m SHASUMS256-<K>.txt` and `shasum -a 256 -c SHASUMS256-<K>.txt` for `macos-arm64`, `windows-x64` and `linux-x64`,
- **Then** all 3 signatures are correct and every file is `OK`.
- **Also:** the trusted comment that `minisign` prints is `erfana-engine <TAG> <K>` for each list, and `tag` in each `BUILD-INFO-<platform>.json` is `<TAG>`. An older signed list passes the signature check too, so the signature alone is not enough.
- **Also:** every release file is in one of the 3 lists. Only the lists and their `.minisig` files are not. Each file of a platform, its `BUILD-INFO-<platform>.json` too, is in the list of that platform's own key: `darwin-arm64` in `macos-arm64`, `win32-x64` in `windows-x64`, `linux-x64` in `linux-x64`. A file that is only in the list of another platform makes the check `failed`.
- **Not proof:** a key file from the branch that is checked out, or from the release.

**027-AC-019** (FR-018)
- **When** you fetch the tag `<TAG>` from `https://github.com/qodeca/electron.git` and run `git rev-parse '<TAG>^{tree}'`,
- **Then** the result equals `electron_patched_tree` in `BUILD-INFO`.

**027-AC-020** (FR-022)
- **Given** `gh release view <TAG> -R qodeca/erfana-engine --json isPrerelease` showed `true` while Erfana's checks ran,
- **When** the release becomes the normal release,
- **Then** the results file already holds, with earlier times: the own-engine test run (0 failed, 0 flaky), the supply-chain check with exit code 0 and all 3 systems named in its output, the green dry run of `release.yml`, the full `npm run test:e2e` runs on macOS and on Windows (0 failed, except as check 4 in [02-requirements.md](02-requirements.md#final-build-fr-016-to-fr-020-fr-022) allows; each row gives the numbers of passed, failed and skipped tests), and the owner's yes with its date.
- **Also:** the same `gh` command now shows `false`.
- **Not proof:** an own-engine run, on any system, on an Erfana commit that pins another tag. Read `electron-engine.lock.json` at that commit.

**027-AC-021** (FR-022)
- **Given** one of Erfana's checks failed or did not run (for the browser tests on macOS and Windows, check 4 in [02-requirements.md](02-requirements.md#final-build-fr-016-to-fr-020-fr-022) says which failures count as passed),
- **When** you read the release,
- **Then** it is still a test build (`isPrerelease` is `true`), and a repair has a new number `<n>`. If no check failed, write "did not happen" and the status `passed`.

**027-AC-022** (FR-020)
- **When** you compare times for each system,
- **Then** AC-005, AC-006, AC-015 and AC-026 have the status `passed` on that system's finished build before the publish step in its build log.

**027-AC-027** (FR-019)
- **When** you run `gh release view <TAG> -R qodeca/erfana-engine --json isPrerelease,assets` after all 3 systems published,
- **Then** `isPrerelease` is `true`, and the assets hold an Electron zip, a `BUILD-INFO` file and a signed checksum list for each of the 3 systems.

### Quality

**027-AC-023** (NFR-001)
- **When** you run `git apply --numstat <patch>`, leave out the test files, and subtract comment lines and empty lines,
- **Then** added plus removed lines are at most 30, and all files are in 1 top folder. If there are more, the results file holds the owner's yes with its date. The owner accepted 64 lines for fixes 11, 13 and 14 together on 2026-12-25; more than 64 needs a new yes.

**027-AC-024** (NFR-002)
- **When** you run `tools/port-check.sh v46.0.0-beta.8` and `bash build/tests/run.sh` on the commit of `<TAG>`, on a machine with `pwsh` installed,
- **Then** both end with exit code 0. Without `pwsh`, the Windows half does not run, and the check is `not run`.

**027-AC-025** (NFR-003)
- **When** you read `verification/results.md`,
- **Then** each of the 26 checks (all but the dropped AC-011) has all its rows, and no row has an empty cell. A check that runs in Erfana can have the status `blocked` in the end state "engine part done". Repeat 3 rows of your choice, but no one-time check. The results are the same.

## Definition of Done

**Engine part done:**

- [ ] The 23 engine checks (all 26 without AC-002, AC-020 and AC-021) have the status `passed` in `verification/results.md`.
- [ ] `<TAG>` is out as a test build for all 3 systems.
- [ ] Engine issue #1 has its results. Its last criterion, the switch back to "deny", was part of qodeca/erfana#670 and is on Erfana's `develop` (`'automatic-fullscreen': 'deny'` in `src/main/services/browser/browserSessionPolicy.ts`, qodeca/erfana).
- [ ] Nothing in the work was left as a stub or TODO, or the final answer lists it.

**Released:**

- [ ] All 26 checks have the status `passed`.
- [ ] `<TAG>` is the normal release for all 3 systems, and the owner's yes is on record.
