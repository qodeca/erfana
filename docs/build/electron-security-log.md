# Electron security-release log

**Last updated**: November 2026 (spec 025, built-in browser)

Erfana's built-in browser (spec 025) opens any web site, so the Chromium inside Electron must stay patched. This log is the running record that 025-NFR-002 asks for: every Electron **security release** and the Erfana release that ships it, with the days between them. The target is **14 calendar days or fewer** for every row.

**Changed 2026-12-19 ([ADR 0014, amended 2026-12-19](../adrs/0014-browser-tab-on-surface-embed-in-an-erfana-built-electron.md#amended-2026-12-19-by-owner-review-ship-line-security-cadence-safety-net-legal-repository-name)):** until the browser tab switches to the Erfana Electron build, Erfana ships no Electron update, so 025-NFR-002 is suspended for today's engine (accepted risk). From the first release on the Erfana build, a weekly security release applies: each fix within 7 days of the upstream Electron security release, within 2 days when an exploit exists in the wild.

- **Security release**: an Electron release whose release notes list a Chromium security backport or a CVE.
- **Trigger**: Dependabot opens one pull request per Electron update, daily, outside the grouped npm updates (`.github/dependabot.yml`, 025-FR-041). That pull request is the owner's signal to start the clock.
- **Owner**: the project owner.
- **Supported major**: Erfana stays on an Electron major version that Electron still supports.
- **Review**: the log is reviewed at each Erfana release (025-AC-047, checked after the first release that ships the browser).
- **Cadence decision (2026-11-03)**: the owner kept the daily schedule for the whole npm block. Dependabot allows one block per ecosystem, directory and target branch, so Electron cannot have a daily block of its own; it stays out of both groups, and the grouped minor and patch pull requests are refreshed daily too. `scripts/dependabot-electron.test.mjs` (025-AC-041) fails if `electron` joins a group or the block leaves `daily`.
- **Baseline**: since 2026-12-31 `develop` work runs on Erfana's own build of Electron 46.0.0-beta.8 (Chromium 160.0.8195.45, `v46.0.0-beta.8-erfana.1`); from 2026-12-24 it ran on 46.0.0-beta.7, with the same Chromium; releases up to v0.24.1 carry stock Electron 44. The first log row is the first Electron security release after the browser ships.

## How to add a row

1. When an Electron update pull request opens, read its release notes. If they name a Chromium security backport or a CVE, add a row with the Electron version and its release date.
2. When the Erfana release that bundles it is published, fill in the Erfana version, its date and the days between.
3. A row over 14 days gets a one-line reason in the Note column.

## Log

| Electron version | Electron release date | Security content (CVE or backport) | Erfana release | Erfana release date | Days | Note |
|---|---|---|---|---|---|---|
| – | – | – | – | – | – | No row yet: the browser has not shipped. The first row is added with the first security release after it ships. |
