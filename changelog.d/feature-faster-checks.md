### Internal

- **`npm run check` runs every local check side by side.** The timing-budget suites still run last, with nothing
  beside them. They stop measuring as soon as a "fastest of 7" budget is met, which cannot change the verdict.
- **CI checks finish sooner.** `Windows checks` and `Coverage` are split over more runners, each job restores npm's
  downloads once instead of twice, and the Linux e2e tests run in 20 shards. The same tests run, with the same budgets.
- **The full local e2e run uses two VMs on a large Apple Silicon Mac.** It runs the tests that need the keyboard in a
  pass of their own, and fails when a VM did not run all of its tests.
- **A set of planted bugs proves what the checks catch.** `scripts/planted-bugs/run.mjs` plants 32 bugs one at a time
  in a throw-away clone and records which check catches each.
- **A unit test of the comment parse worker no longer fails at random on a busy machine** (#567). Its worker now stays
  alive until the test ends it.
