### Added

- **The About box names the engine Erfana runs on.** Erfana is built on Electron, the
  same base as many desktop apps, and is moving to its own build of it, kept by the Erfana
  project so fixes for the built-in browser and preview can ship without waiting for an
  upstream release. On macOS, **Erfana > About Erfana** shows one line: `Engine: Erfana's own
  Electron build 46.0.0-erfana.1 (Electron 46.0.0)` for the own build, the `-erfana` ending
  marking it as ours, or `Engine: stock Electron 44.9.3` for the standard one. Your projects,
  settings and agents are unchanged by it, and Erfana still hosts the command-line agents you
  run; it adds no AI of its own. The log files carry the same fact as an `ENGINE:` line at
  start-up, so a bug report says which engine was in use. Engine plan A13.
