# E2E Troubleshooting

Common issues and solutions for Playwright E2E tests with Electron.

**Related documentation**:
- [E2E Testing Guide](./e2e-testing.md) - Main E2E documentation
- [E2E Lessons Learned](./e2e-lessons-learned.md) - Hard-won insights

---

## Tests timeout on launch

No dev server is involved: `npm run test:e2e -- --show` runs `npm run build:e2e`, then `playwright test` (`scripts/e2e.mjs`), so it builds `out/` first (in e2e mode, with the main-process test hooks) and launches the built app. If a launch times out, make sure the build step succeeded (run `npm run build:e2e` on its own and read its output), and that no stale `out/` from a different branch is being launched – `npm run test:e2e:no-build` skips the build and is only safe right after a fresh one:

```bash
npm run build:e2e
npm run test:e2e:no-build
```

A headless run builds inside Docker or the VM; its reports are in `.local/e2e-linux/` or `.local/e2e-macos-vm/`.

If many unrelated tests time out in one run on a Mac, it may be overloaded: see [macOS](#macos). Do not raise the timeout in `playwright.config.ts` to make a test pass ([SDLC.md § Tests that fail at random](../../SDLC.md#tests-that-fail-at-random)).

---

## Cannot attach debugger

Use test build for debugging:

```bash
npm run build:mac:test
```

The script sets `ERFANA_TEST_BUILD=true`, so afterPack (`scripts/fuses.js`) leaves the `EnableNodeCliInspectArguments` fuse on – `--inspect` works – and names the app "Erfana (TEST BUILD)". Production builds turn that fuse off. Never distribute a test build.

---

## Element not found

1. **Check if element is in a portal** (dialog, menu, toast) - use global query
2. **Use `waitForLoadState('domcontentloaded')`** before querying
3. **Verify testid exists** using `getAllTestIds()` helper
4. **Check element visibility** - element may exist but be hidden

```typescript
// Debug: List all testids on page
const allIds = await getAllTestIds(window)
console.log('Available testids:', allIds)

// Debug: Check if element exists but hidden
const element = window.locator('[data-testid="my-element"]')
const count = await element.count()
console.log('Element count:', count)
const visible = await element.isVisible()
console.log('Element visible:', visible)
```

---

## Monaco editor not responding to keyboard

Monaco needs proper initialization and focus before keyboard input. Use the `monaco` helper which handles this reliably:

```typescript
import { monaco } from './utils/helpers'

// Wait for Monaco to be fully ready (Playwright auto-retry, no fixed timeout)
await monaco.waitForReady(page)

// Focus using force click, retried until Monaco reports focus
await monaco.focus(page)

// Now keyboard input works reliably – insertText, never keyboard.type (#129)
await page.keyboard.insertText('Hello')

// Or use the combined helper
await monaco.setContent(page, '# Hello World')
```

**Why this works**:
- `waitForReady()` uses Playwright's auto-retry to wait for the `editor-monaco` testid and Monaco's internal textarea
- `focus()` clicks with `force: true` to handle Monaco's overlapping DOM layers
- Focus is verified by Monaco's own `focused` class on the editor – the cursor blinks, so its visibility is not a stable signal

**Common mistakes**:
- Using fixed `waitForTimeout()` instead of auto-retry assertions
- Clicking without `force: true` (may hit wrong layer)
- Not verifying focus was acquired before typing

---

## Terminal commands not executing

Terminal PTY needs time to initialize:

```typescript
import { terminal } from '../utils/helpers'

// Opens the panel and waits for the prompt (xterm textarea present + PTY delay)
await terminal.open(page)

// Now send the command and wait for its output
await terminal.sendCommand(page, 'echo test')
await terminal.waitForOutput(page, 'test')
```

`terminal.*` in `e2e/utils/helpers.ts` delegates to `TerminalPage` (`e2e/pages/terminal.page.ts`); there is no `waitForTerminal()` / `sendTerminalInput()` helper. `TerminalPage.waitForPrompt()` (called by `open()`) polls for the xterm textarea, then reads the terminal screen until the shell has drawn a prompt and two reads in a row agree – the cursor sits after text on its row, or the last line ends in `%`, `$`, `>` or `#` (#288). It waits up to `PROMPT_TIMEOUT_MS` (30 s), and a timeout error ends with `Last terminal screen read:` and the screen it saw. That tells a slow shell apart from a prompt the check does not recognise: a custom prompt that ends in none of those signs and leaves the cursor at column 0 will time out, so look at the reported screen before suspecting the app. The old fixed `PTY_INIT_DELAY_MS` sleep is gone.

If a terminal-driven test fails consistently on your machine while passing on CI, time your shell init (e.g. `time zsh -i -c exit`) before suspecting a code regression. See [known issues § E2E terminal-driven tests sensitive to user's shell init speed](../known-issues.md#e2e-terminal-driven-tests-sensitive-to-users-shell-init-speed) for the full root-cause analysis and the two candidate fixes.

---

## Dynamic testids not matching

Verify the path used for hash matches exactly:

```typescript
// The path must match EXACTLY what the component uses
const correctTestId = getDynamicTestId(TEST_IDS.PROJECT_TREE_NODE, 'src/main/index.ts')
const wrongTestId = getDynamicTestId(TEST_IDS.PROJECT_TREE_NODE, './src/main/index.ts')
// These produce different hashes!
```

---

## A `✘` line, but the test is not in the failures

A test marked `test.fail` (expected to fail, such as the G-20 context-menu test) prints `✘` and counts as passed. Read the summary at the end of the run: `failed`, and also `skipped` and `did not run`, because a failure in `electron` stops `timing` and `perf`. A run with no summary did not finish.

---

## Flaky tests

A test that failed on CI carries the app's own logs: see [Reading the whole log of a CI failure](e2e-testing.md#test-data-isolation-user-data-home-and-environment). Random failures are tracked in the [flake ledger](flake-ledger.md).

Common causes and fixes:

| Symptom | Cause | Fix |
|---------|-------|-----|
| Intermittent timeout | Async operation | Add explicit wait |
| Element not visible | Animation | Wait for animation end |
| Wrong element clicked | Multiple matches | Use more specific selector |
| State not reset | Test pollution | Use fresh app instance per test. Window zoom survives that: set it back in `afterEach` ([e2e-testing.md](e2e-testing.md)) |

```typescript
// Fix: Explicit wait for element state
await expect(element).toBeVisible()
await expect(element).toBeEnabled()
await element.click()

// Fix: Wait for the animated element to settle – a condition, not a sleep
await expect(window.locator('[data-testid="settings-overlay"]')).toBeVisible()
// If a sleep is truly unavoidable, annotate it: // KNOWN_WAIT: <reason>

// Fix: More specific selector
const firstTab = window.locator('[data-testid^="tab-item-"]').first()
```

---

## Platform-specific notes

### Cross-platform testing

Use platform-aware keyboard shortcuts:

```typescript
// Good: Platform-aware modifier key
const modKey = process.platform === 'darwin' ? 'Meta' : 'Control'
await window.keyboard.press(`${modKey}+A`)  // Select all
await window.keyboard.press(`${modKey}+C`)  // Copy
await window.keyboard.press(`${modKey}+V`)  // Paste

// Bad: Hardcoded to macOS
await window.keyboard.press('Meta+A')  // Fails on Windows/Linux
```

**Common shortcuts**:
- `Cmd` (macOS) / `Ctrl` (Windows/Linux): Use `Meta` or `Control`
- `Option` (macOS) / `Alt` (Windows/Linux): Use `Alt` on all platforms
- `Enter`, `Escape`, `Tab`, `F1`-`F12`: Same on all platforms

### macOS

- A locked screen makes keyboard-focus tests fail with "the OS would not make Erfana the key window". That is the machine, not the code. Check with `ioreg -n Root -d1 | grep CGSSessionScreenIsLocked`: any output means the screen is locked (the key is absent while it is unlocked). Unlock it, or run the tests in the macOS VM (`npm run test:e2e:macos-vm`, see [macOS in a virtual machine](./e2e-testing.md#macos-in-a-virtual-machine-tart)) or on Linux (`npm run test:e2e:linux`, see [Headless on Linux in Docker](./e2e-testing.md#headless-on-linux-in-docker)).
- **Symptom:** many tests fail at once with "the OS would not make Erfana the key window", or a `browser-device-geometry.e2e.ts` test reads a page height that is off (763 instead of 844). **Cause:** the display changed under the run – on a headless Mac the Screen Sharing virtual display takes the connecting client's resolution, and display sleep (after 10 minutes) leaves no key window. **Fix:** run the suite in the VM (`npm run test:e2e:macos-vm`, the macOS default); on the Mac itself, keep the screen at 1920×1080 or larger and run under `caffeinate -dimsu`.
- **Symptom:** one VM run (`npm run test:e2e:macos-vm`) fails dozens of window tests at once – the device and page-fit tests read a page area far too small (704 × 568 where 860 × 620 is expected, as from a window about 1024 × 648). **Cause:** unknown. Measured 2026-12-19: a rerun on the same commit (7106f300) had no window failures (1,040 passed, 1 failed); screen size (1920 × 1200 the whole run, logged every 20 s), all 6 CPUs kept busy, the pointer position and display sleep were each ruled out. The 1 failure of the rerun is the `browser-pick-ui.e2e.ts:45` row in the [flake ledger](./flake-ledger.md). **Fix:** run the suite again – this is the VM, not a test, so it has no ledger row. If it comes back, keep the failing tests' attachments and record the app window's bounds (`BrowserWindow.getBounds()`) during the run: the guest screen was already ruled out, so the window is the next suspect.
- **Symptom:** one run fails many unrelated tests, most of them on timeouts ("Test timeout of 60000ms exceeded", or the project tree or the activity bar never visible). **Cause:** possibly an overloaded Mac. Read `uptime` on the Mac, not in the VM, during the run or right after it. On 2026-12-25 a load average of up to 340 on 18 CPUs went with 21 failures, and the same tests passed at about 27–70; no exact limit was measured. The last open row of the [flake ledger](./flake-ledger.md#open-rows) has the evidence. **Fix:** let the other work end, then run the failed tests once more: `npm run test:e2e:macos-vm -- --project=electron e2e/<file>.e2e.ts:<line>`. If the load was normal, or a test fails again, treat the failure as real. A pass on the second try does not make the first run green: record it in the ledger. A failure in `electron` also stops `timing` and `perf`, so run them afterwards with nothing else beside them, on the Mac's own screen: `npm run build:e2e`, then `caffeinate -dimsu npx playwright test --project=timing --project=perf --no-deps --workers=1`. Without `--workers=1` the two projects run side by side.
- Guide tasks that use the real agent need Qwen Code at `~/.local/bin/qwen` and your setup in `~/.qwen` (`e2e/guide-tasks/guideAgent.ts`). `ERFANA_GUIDE_QWEN_BIN` overrides the binary path. On any system, these tasks are skipped when Qwen Code is not at that path and no `ERFANA_GUIDE_*` variable is set.
- Use `Meta` key for keyboard shortcuts (Cmd)
- DMG builds are signed and notarized in production (`notarize: true` in `electron-builder.yml`)

### Windows

- Use `Control` key for keyboard shortcuts
- File paths use backslashes, and `getPathHash()` hashes the path string exactly as given (no normalisation), so `src\main\index.ts` and `src/main/index.ts` produce different testids – pass the same spelling the component uses

### Linux Docker run

- **The 25 MB page times out:** the test machine is too small. See [Sizing the Docker machine](./e2e-testing.md#sizing-the-docker-machine).
- **A test fails in a full run and passes alone:** see [A full run is noisy](./e2e-testing.md#a-full-run-is-noisy).
- **Docker commands reach the wrong machine after a Colima start:** restore the context with `docker context use <name>`.
- **Colima's VM dies during the image build or a large pull on a Linux host** (the QEMU log shows `net_fill_rstate: Assertion 'size == 0'`): a bug in QEMU 11.1.3's use of io_uring (the Linux fast input/output interface), fixed in QEMU 11.2.0. Until the host has 11.2.0, block io_uring for the Colima service only, so QEMU falls back to its older poll loop. This needs Colima to run as a systemd user unit, `~/.config/systemd/user/colima.service` – Colima does not create one, so it is written by hand (`ExecStart=… colima start --foreground …`). Then add `~/.config/systemd/user/colima.service.d/10-no-io-uring.conf`:

  ```ini
  [Service]
  SystemCallFilter=~io_uring_setup io_uring_enter io_uring_register
  SystemCallErrorNumber=EPERM
  ```

  and run `systemctl --user daemon-reload && systemctl --user restart colima`. The three calls are listed by name because systemd 262 has no `@io_uring` group. Delete the file, reload and restart once QEMU is 11.2.0 or later.
  - Check Colima with `docker info`, not `systemctl --user status colima`: after a QEMU crash the unit still shows "active (running)", because `colima start --foreground` keeps running, so `Restart=on-failure` never fires.
  - Measured 2026-12-18 on Fedora 45 (QEMU 11.1.3): 2 crashes at the image step without the drop-in; a full 35-minute run with no crash with it.

### Linux host run (outside Docker)

Use this section when tests pass on CI and in `npm run test:e2e:linux` but fail in a run straight on a Linux host. The Docker run is the simpler fix: its image already has what the suite expects. A host run must copy that setup from `e2e/docker/run-under-xvfb.sh`:

- **`npm run test:e2e -- --show` hangs at app launch on a locked GNOME session** and fails only at the test timeout (`Test timeout of 60000ms exceeded while setting up appWithTestProject`): windows on a locked session do not draw. Check with `gdbus call --session --dest org.gnome.ScreenSaver --object-path /org/gnome/ScreenSaver --method org.gnome.ScreenSaver.GetActive` – `(true,)` means locked. Unlock the screen, run headless (`npm run test:e2e`, the Docker run), or give the run its own display: `Xvfb :97 -screen 0 1920x1080x24 &`, then `env -u WAYLAND_DISPLAY DISPLAY=:97 XDG_SESSION_TYPE=x11 npm run test:e2e -- --show …` – for a full run also start `openbox` and park the pointer, as the bullets below say. Measured 2026-12-19 on Fedora GNOME: 2 of 2 app-launching tests timed out on the locked desktop and passed on the private Xvfb display.
- **Tests that pass on CI fail on the host, among them the phone-landscape tests in `browser-device-pick-commands.e2e.ts`:** the virtual screen is too small. Use CI's `1920x1080x24` (`SCREEN` in `run-under-xvfb.sh`), for example `xvfb-run -a -s "-screen 0 1920x1080x24 -noreset"`. Measured 2026-12-18 on Fedora 45: 17 tests that failed at 1280x1024 passed at 1920x1080.
- **A `browser-device-keys-pick.e2e.ts` test selects the wrong element, or an `html-preview-bounds.e2e.ts` test finds the window not maximized:** the host run has no window manager and the X pointer is not parked. Start `openbox` and park the pointer with `xdotool mousemove 0 0`, as `run-under-xvfb.sh` does. Measured 2026-12-18 on Fedora 45: both tests failed on the host and passed in the Docker run.
