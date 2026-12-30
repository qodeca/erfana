### Internal

- **`npm run check` can pass on Windows.** The Linux way to start a browser is now tested on every system, so `browserLauncher.ts` reaches its coverage floor on Windows too. ([#724](https://github.com/qodeca/erfana/issues/724))
- **Fewer checks run at the same time on Windows.** The big test suites start when lint, the build and the type checks have ended, so they run out of time less often. ([#700](https://github.com/qodeca/erfana/issues/700))
- **The user guide tests follow the present app again**, and the tests of numbers in the developer documents read the number from the page.
- **New Windows reference pictures** for all 13 screenshot tests.
- **The two guide tests that need Qwen Code are skipped** on a machine that does not have it, instead of failing.
