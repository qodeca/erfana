---
paths:
  - "**/*.test.{ts,tsx,mjs}"
  - "e2e/**"
  - "tests/**"
  - "vitest*.ts"
  - "playwright.config.ts"
---

# Tests

## What a good test is here

- It checks a result someone can see: a return value, a file, a message, the screen. It checks a call only
  when the call is the result, such as an IPC message.
- Its expected value comes from the issue, a business rule or a cited source, not from running the code.
- It fails when the behaviour breaks. For a bug fix, see it fail on the old code first.
- A test that asserts wrong behaviour on purpose is inverted when the behaviour is fixed, not deleted.
- It does not name a spec or a spec id; `scripts/no-spec-links.test.mjs` fails otherwise.
- Use the lowest level that can catch the fault: a plain function, then a component or service, then
  end-to-end for what only the real app shows (focus, native views, the terminal, windows).

## Unit tests

- One file: `npx vitest --run <path>`. Files named `*.perf.test.*` are the speed budgets and run alone.
- In renderer tests set `(window as any).api = {…}`. `vi.stubGlobal('window', …)` removes what React needs.
- Mock xterm and its addons in jsdom ([docs/testing/README.md](../../docs/testing/README.md#renderer-tips)).
- A new `GlobalSettings` field must also go into the mock settings of `SettingsOverlay.test.tsx`.
- Split a test file when its mocks hoist to module scope (example: `FileService.copyItem.limit.test.ts`).
  Keep fake timers in the file, per `describe` (example: `SettingsOverlay.test.tsx`).

## End-to-end tests

- Wait for a condition: `waitForPrompt()`, `waitForOutput()`, `waitForIpcComplete` or Playwright's own
  waiting. Never add `waitForTimeout`.
- Use the page objects in `e2e/pages/` and the fixtures in `e2e/fixtures/index.ts`
  ([docs/testing/e2e-testing.md](../../docs/testing/e2e-testing.md)).
- Run the specs you need in one call: `npm run test:e2e -- <specs>`. It is headless: Docker on Linux, a
  virtual machine on Apple Silicon and Windows. An Intel Mac uses the screen.
- On Windows, do not run `npm run check` while an end-to-end run uses the virtual machine
  ([why](../../docs/testing/e2e-windows-vm.md#risks)).
- For repeated runs, build once with `npm run build:e2e`, then `npx playwright test <specs>`. This uses the
  screen; on Windows start it from Git Bash. Build again only when app code changed.
- The macOS speed budgets count only on the Mac itself, not in the virtual machine.
- The screenshot tests never run on CI. After a change to a screen they capture, run
  `npm run test:e2e:macos-vm -- --project=visual` (Apple Silicon) or `npm run test:e2e:visual` (Windows).

## Other

- A feature that users see gets a case in [docs/testing/manual](../../docs/testing/manual/README.md) in the
  same pull request. Read its stop rules before you run one.
- Failures on a Windows machine: compare with [known-flakes.md](../../docs/windows/known-flakes.md).
