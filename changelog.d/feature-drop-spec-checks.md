### Internal

- **Specs no longer block tests or a release.** A spec is a start plan and goes out of date, so the checks that compared code with specs 024 and 025 are gone, with the `Spec 025 trace` CI job and `npm run check:trace:025`. The ordinary test run no longer reads any file in `specs/`: the corpus and timing measurements check their own new report, and the report of the Claude Code comment gate now sits beside its samples.
- **Tests no longer name specs.** Spec IDs are gone from test titles and test comments, and `scripts/no-spec-links.test.mjs` keeps them out. The browser's hostile-page suite is now picked by the `@hostile-page` tag, not by spec IDs in titles; it holds the same 22 tests.
- **`npm run check` passes again on a busy computer.** The Markdown parser patch tests ran out of time beside the other checks; they now run with the timing-budget suites, alone at the end.
- **The quit test no longer fails when the app is quick.** After Save the app could be gone before the test looked for the closed dialog; the test now waits for the exit and the saved text.
