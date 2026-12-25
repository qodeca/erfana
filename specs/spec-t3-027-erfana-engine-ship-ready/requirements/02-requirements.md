# Requirements

All requirements are **Must**, except FR-010, which is dropped. `<TAG>` is the tag of the final build, `v46.0.0-beta.8-erfana.<n>` (owner decision, 2026-12-25).

## Functional requirements

| ID | Requirement | Priority | Checked by |
|---|---|---|---|
| 027-FR-001 | The Select outline of an ordinary page element shall stay on the element when the page or its scroll area scrolls, and shall be cut at the edge of that area. "Ordinary" means: no transform, opacity, filter or position style. | Must | AC-001, AC-002 |
| 027-FR-002 | All 13 `InspectorPersistentOutlineTest` tests shall pass, with no test removed, skipped or weakened. | Must | AC-003 |
| 027-FR-003 | A new automated test shall check the drawn position of the outline after a scroll. | Must | AC-004 |
| 027-FR-004 | After a user click or key press (not `Esc`), `requestFullscreen()` shall succeed while the app answers "deny" to the `automatic-fullscreen` check. | Must | AC-005 |
| 027-FR-005 | Without a user click or key press, `requestFullscreen()` shall be refused while the app answers "deny" to that check. | Must | AC-006 |
| 027-FR-006 | A new engine test shall check FR-004, FR-005 and FR-021. | Must | AC-007 |
| 027-FR-007 | The cause of the race20 failure shall be written down, with the code line and a run that proves it. The text shall also say if the older timing problem still exists. | Must | AC-008 |
| 027-FR-008 | The race20 scenario shall finish 20 runs in a row with no failed CHECK or DCHECK in any log, except one named fault that the owner accepted in writing after its cause was proven. | Must | AC-009 |
| 027-FR-009 | Every engine test and test repair that exists only on the Linux machine shall be on the main branch, or have a written reason why it is not needed. | Must | AC-010 |
| 027-FR-010 | **Dropped (owner decision, 2026-12-25).** It was: the engine tests shall build from a fresh copy of the repo with documented commands and no change by hand. | – | AC-011 (dropped) |
| 027-FR-011 | Each of our own fixes shall have a passing test on Linux on the final code, or a written reason for having none. | Must | AC-012 |
| 027-FR-012 | Each build script shall pack the crash files and copy them to a folder for that version, outside the build folder. | Must | AC-013 |
| 027-FR-013 | The build script shall stop with an error when the crash files are missing or empty. | Must | AC-014 |
| 027-FR-014 | On each of the 3 systems, the report of a test crash of the final build shall name the function that crashed. | Must | AC-015 |
| 027-FR-015 | `build/BUILD.md` shall say where the crash files are and which exact command reads a crash report. | Must | AC-016 |
| 027-FR-016 | All 3 systems shall have a build of `<TAG>` from one commit on the main branch, with the same source and no test-only changes. | Must | AC-017 |
| 027-FR-017 | The release files of each system shall have correct checksums, signed with that system's key. | Must | AC-018 |
| 027-FR-018 | The source of the build shall be public in `qodeca/electron` under the tag `<TAG>`. | Must | AC-019 |
| 027-FR-019 | `<TAG>` shall be published as a test build (GitHub pre-release) with the files of all 3 systems. | Must | AC-027 |
| 027-FR-020 | On each system, the full screen check and the crash check shall pass on the finished build before that system publishes. | Must | AC-022 |
| 027-FR-021 | While the app answers "deny" to the `automatic-fullscreen` check, a page in a window without keyboard focus shall be refused full screen, even just after a click in that page. | Must | AC-026 |
| 027-FR-022 | `<TAG>` shall become the normal release only after Erfana's checks pass and the owner says yes. | Must | AC-020, AC-021 |

## Non-functional requirements

| ID | Category | Requirement | Metric | Measured by |
|---|---|---|---|---|
| 027-NFR-001 | Maintainability | The full screen patch shall stay small enough to move to new Electron versions. | At most 30 changed lines without tests and comments, in 1 component. A component is 1 top folder of Chromium or Electron, for example `content/` or `electron/shell/`. A larger patch needs the owner's yes. The owner accepted 64 changed lines for fixes 11, 13 and 14 together (2026-12-25). | AC-023 |
| 027-NFR-002 | Compatibility | The whole patch series shall apply to beta.8, and the build scripts shall pass their own tests. | Exit code 0 for both commands, on the commit of `<TAG>` | AC-024 |
| 027-NFR-003 | Verifiability | Every check in this spec shall have proof that another agent can repeat. One-time checks (AC-017, AC-020, AC-021, AC-022) shall have their full output saved instead. | 26 of 26 checks have all their rows, with no empty cell | AC-025 |

---

## Select outline (FR-001 to FR-003)

**Start here**

- Patch: `series/chromium/feat_overlay_persistent_outline.patch`. The failing call is `fragment->LocalBorderBoxProperties()` in `InspectorPersistentOutline::ForEachFragment()` (`inspector_persistent_outline.cc:145`).
- **Cause:** Blink (Chromium's page engine) keeps this paint position only for some elements. A plain `<div>` has none. A test build then stops at `FragmentData::LocalBorderBoxPropertiesFallback()`. A release build uses the position of the whole page instead, so the outline does not scroll with the element (*inferred*; nobody has seen it in a release build).
- **First step:** run the check of AC-001 on `v46.0.0-beta.6-erfana.1` or `erfana.2`. It should show the fault. If it does not, the fault is only in test builds. Write that down, and use the second proof in AC-001.
- **Proposed fix:** do what Chromium does for the tap highlight. `UpdateLocalBorderBoxContext` in `paint_property_tree_builder.cc` has `|| IsLinkHighlighted(object_)`. Add the same kind of condition for outlined elements, and call `SetNeedsPaintPropertyUpdate()` when an outline is set, replaced or cleared.
- 10 of the 13 tests crash because of this. `NodeInASameProcessIframe` crashes for another reason: the test calls `SetChildFrameHTML` with no child frame client. Repair that test, but keep what it checks.

**Stop and ask** when the fix needs a change outside Blink's paint and inspector code.

## Full screen only after a click or key press (FR-004 to FR-006, FR-021)

**Start here**

- Engine issue #1 has the measured table: on Electron 46, "deny" blocks a page even after a click.
- The decision is in `RenderFrameHostImpl::EnterFullscreen` (`content/browser/renderer_host/render_frame_host_impl.cc`, near line 9907). When the app answers "deny", the code needs a click **and** keyboard focus in the page view: `missing_focus` is true when `!GetView()->HasFocus()`. When the app answers "allow", the code skips both tests.
- **Likely cause (*inferred*):** the click is seen, but the focus test fails. The switch `SuppressFullscreenFromUnfocusedView` is on by default in Chromium 160.
- **First step, with no build:** run the probe on a stock 46 build with "deny" and a click, once as it is and once with `--disable-features=SuppressFullscreenFromUnfocusedView`. If only the second run goes full screen, the focus test is the cause. Then look at why the page view reports no focus. Run it for a `<webview>` too, because Erfana will use that and issue #1 measured only `WebContentsView`.
- Do not only remove the focus test. It is what refuses a page in a window that the user does not use (FR-021).
- Fix it in Electron's code if possible, not in Chromium's.

**Stop and ask** when the patch breaks NFR-001, or when FR-004 and FR-021 cannot both hold.

## race20 (FR-007, FR-008)

**Start here**

- **What the test is:** 20 repeats of the two-tab touch scenario in `surface-embed-pr54314/fixes/5-touch-emulation-scope/probe/`. Two pages are in phone mode. One leaves phone mode 0.3 seconds after a tap, while the other stays in it.
- **It was made to look for another failure:** a timing problem at `scrollable_area.cc` (`DCHECK(GetPageScrollbarTheme().BlinkControlsOverlayVisibility())`), seen in 2 of 5 runs on the older Chromium 155 build. See § 9.3 of the README in the folder of that fix.
- **What it really logged:** `Check failed: !errors.` in 12 of 12 finished runs. In the folders searched (`base`, `cc`, `content`, `components`, `third_party/blink`, `ui`, `mojo`, `net`, `gpu`, `electron/shell` and a few more), only one line can print this: `CHECK(!errors)` in `CheckDanglingRawPtrBufferEmpty()` (`base/allocator/partition_alloc_support.cc`). It runs when a process ends. It means that some code still points at memory that is already free.
- **So there are probably two questions (*inferred*):** who holds the old pointer, and does the timing problem still exist? FR-008 covers both. Chromium writes `Check failed` for a CHECK and `DCHECK failed` for a DCHECK, so search for both.
- **First step:** read the lines above the message in the Linux logs. They start with "A freed allocation is still referenced by a dangling pointer" and show where the memory was freed. To see who still points at it, build the test build with `enable_backup_ref_ptr_instance_tracer = true`.
- **Second step:** run the same scenario without the touch patch, and once with no taps. This shows if the fault is in our patch, in the big Electron change (#54314), in Electron itself, or in the probe.

**Stop and ask** when the fault is in stock Electron or Chromium code. The owner then decides: we fix it, or we accept this one named fault. Do not switch the check off to get 20 clean runs.

## Engine tests (FR-009 and FR-011)

**Start here**

- **Uploaded on 2026-12-22** ([erfana-engine#17](https://github.com/qodeca/erfana-engine/pull/17)): the tests and the 2 changed patch files that were only on the Linux machine, and the repairs of Chromium's test helpers, now in `series/chromium/testing/`. Two of Electron's own patches break these helpers; our fixes do not.
- The test-only patch must never go into a release build (see FR-016).
- **Expected list for FR-011:**

| Our fix | Test |
|---|---|
| Page size inside the embed box | `spec/erfana-surface-embed-fixes.spec.ts` (from Linux) |
| Keyboard focus goes back to Erfana | `spec/erfana-surface-embed-fixes.spec.ts` (from Linux) |
| Select outline | `InspectorPersistentOutlineTest.*` (13), the new scroll test, `overlay-persistent-outline.js`, and the spec file from Linux |
| Touch stays inside the phone-mode page | `SurfaceEmbedConnectorImplBrowserTest.TouchEmulation*`, `TouchEmulatorTest.*`, and the spec file from Linux |
| Size of embedded frames in phone mode | `emulation-oopifs.js` (Chromium web test). It does not cover the pixel ratio that the frame reports; that is engine issue #2, which the owner accepted and closed on 2026-12-25 |
| Page closes when Erfana reloads (fix 3) | "guest lifetime" in `spec/webview.spec.ts` |
| Full screen, 2 older fixes (fixes 6 and 7) | No own engine test, by decision. Name the existing test that covers each one |
| Tests for a call that Electron removed (fix 9) | The fix is only tests: "ignores native updates after an externally owned webContents is destroyed" in `spec/api-web-contents-view.spec.ts`, and "releases an attached guest and its embedder after their window is destroyed" and "disposes frame wrappers when an attached guest wrapper is destroyed" in `spec/cpp-heap.spec.ts` |
| No pointer to a deleted browser context when the app ends (fix 10, the cause of race20) | `surface-embed-pr54314/fixes/5-touch-emulation-scope/probe/race20.sh` on a Testing build: the 20 runs of AC-009. It is a script, not an engine test |
| Full screen only after a click or key press (fixes 11 and 14) | The new test of FR-006: `spec/erfana-fullscreen-activation.spec.ts` |
| No wrong stop in a debug check when a page in a `<webview>` goes full screen (fix 12) | "requestFullscreen from webview" in `spec/webview.spec.ts`, on a Testing build. A release build does not have this check |
| A late full screen request after `Esc` is refused (fix 13) | "when the mirror request is late" in `spec/webview.spec.ts` |
| An open `alert()` or `confirm()` closes when its page is removed (fix 15) | "with an open JavaScript dialog" in `spec/webview.spec.ts` |

**Stop and ask** when a test can pass only if its check becomes weaker.

## Crash files (FR-012 to FR-015)

A crash report holds numbers. The crash files (Chromium calls them "symbols") turn the numbers into function names. They work only for the exact build that made them.

**Start here**

- The macOS build already makes them: `out/Release/breakpad_symbols`, 2.1 GB before packing. Nobody has checked the Windows and Linux build folders.
- Electron's `script/zip-symbols.py` packs that folder as `symbols.zip`. It also packs large debug files that this spec does not need. Nobody has run it here.
- **To make a crash:** a small app that calls `crashReporter.start({ uploadToServer: false })` and then `process.crash()`. The report is in `app.getPath('crashDumps')`. The function that crashes is `ElectronBindings::Crash()`.
- **To read a report:** `minidump_stackwalk <report> <unpacked breakpad_symbols folder>`. It is the build target `third_party/breakpad:minidump_stackwalk`, and our build does not make it today. Chromium's build file does not offer it on Windows, so read the Windows report on the Mac or on Linux with the Windows crash files, or use a Windows debugger.

**Limits, accepted in the plan:** a user sends a report by hand, and there is one copy of the files per system.

## Final build (FR-016 to FR-020, FR-022)

**Start here**

- How to build, check and publish: `build/BUILD.md` and `build/RELEASE.md`.
- **Linux folder:** the last build folder on Linux has test-only edits in `content/`, `third_party/blink/` and `src/electron`. `BUILD-INFO` records a hash of the Electron source only. It does **not** show edits in the Chromium source, so check that part by itself.
- **Source code:** the build script publishes the source tag only when `ERFANA_SOURCE_GIT` is set. When it is empty, the script makes the tag on that machine and goes on. On 2026-12-22, `qodeca/electron` had no tag with "erfana" in its name.
- **Erfana's checks** for FR-022 are these four, on an Erfana commit that pins `<TAG>` for all 3 systems:
  1. The workflow `E2E (Linux, xvfb)`. It runs on our engine since 2026-12-24; `E2E (Linux, Own Engine)` was removed.
  2. `node scripts/release-supply-chain.mjs --engine own --dry-run`.
  3. A dry run of Erfana's `release.yml` with our engine (`docs/build/release.md` in qodeca/erfana, § 1).
  4. A full run of `npm run test:e2e` on macOS and one on Windows, each started by hand (owner decision, 2026-12-25), because check 1 runs only on Linux. Both run in a virtual machine. The touch test in `e2e/browser-webview-defects.e2e.ts` must be among the tests that ran on Windows. **Windows rule of the owner (2026-12-25, qodeca/erfana-engine#68):** when a test from `docs/testing/flake-ledger.md` fails, run it again alone. It counts when it then passes 3 times in a row, and the results file names it. **On both systems,** only the owner accepts any other failure, by name and for this build. A failure that counts under one of these two rules does not make check 4 `failed`. Tests that the suite skips do not make it `not run`, but the results file names each one.
- **This needs Erfana:** check 2 also compares the version in Erfana's `package.json` with the tag. Erfana's `develop` is on 46.0.0-beta.7 since qodeca/erfana#675 (commit `7ff9aac1`), so FR-022 and AC-002 wait until qodeca/erfana-engine#67 moves it to 46.0.0-beta.8. `<TAG>` stays a test build until Erfana's checks pass and the owner says yes. The end state "engine part done" does not need FR-022, AC-002, AC-020 or AC-021.

**Stop and ask** before you promote the release. Only the owner decides this. Never replace or delete a file of a published release. A bad build gets a new number.
