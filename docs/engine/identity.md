# Engine identity – how the app knows its engine

What is built today for plan step S3 ([04-security.md § 4.10](plan/04-security.md)) and task T1.3 ([03-app-migration.md](plan/03-app-migration.md)). Where this page differs from [PLAN.md](PLAN.md), PLAN.md is right. How to install the own engine: [dependencies.md § Erfana's own Electron build (engine lock)](../build/dependencies.md#erfanas-own-electron-build-engine-lock).

## Why a build-time record

Erfana's own Electron build reports the same `process.versions` as stock Electron of the same version. So the app cannot tell the two apart while it runs. The answer is made when the app is built:

1. `scripts/lib/engine-build.mjs` reads `electron-engine.lock.json` and the marker `node_modules/electron/dist/.erfana-engine.json`, which `scripts/install-engine.mjs` writes after it checked the zip's SHA-256.
2. `electron.vite.config.ts` inlines the result into the main bundle as `__ERFANA_ENGINE_BUILD__`. The main bundle ships inside `app.asar`.
3. `src/main/services/engine/engineIdentity.ts` returns `own` only when that record says `own` AND `process.versions.electron` is the version the record names. Anything else is `stock`.

Main writes one line to the log at startup: `ENGINE: own <tag> (Electron <version>, sha256 <hash>)` or `ENGINE: stock (Electron <version>; <reason>)`.

The macOS About box (**Erfana > About Erfana**) shows the same fact for people, without the hash or reason (plan A13, `announceEngineIdentity` in `src/main/services/engine/engineIdentity.ts`): `Engine: Erfana's own Electron build <tag without v> (Electron <version>)`, keeping the visible `-erfana.N` suffix, or `Engine: stock Electron <version>`.

## Fail-closed rules at build time

| Situation | Result |
|---|---|
| No lock, the lock pins this OS to `stock`, or no marker | `stock` |
| Marker hash or tag differs from the lock | build fails |
| `node_modules/electron/dist/version` differs from the tag's Electron version | build fails |
| Own engine installed, but the lock pins `stock` or has no lock | build fails |
| `ERFANA_REQUIRE_ENGINE=own` and the lock pins `own`, but the marker is missing | build fails (for release CI) |
| Lock or marker is not valid JSON | build fails, naming the file |

## The e2e run's check (plan T2)

Every Playwright run starts with `e2e/global-setup.ts`, which calls `scripts/lib/engine-setup.mjs`. It prints one line, for example `ENGINE: own v46.0.0-beta.6-erfana.1 (sha256 …), expected own`, and stops the run before the first test when the set-up differs from what the run asked for:

| The run asked for | Stops when |
|---|---|
| own (`ERFANA_ENGINE=own`) | the lock and marker resolve to `stock`, or `out/main/index.js` carries no own record or another hash – rebuild with `npm run build:e2e` |
| stock (no `ERFANA_ENGINE`) | an own engine is installed, or `out/main/index.js` carries an own record |

The bundle check reads the inlined record (`engine:"own",tag:"v…-erfana.N",sha256:"…"`), not any `sha256` field: the main bundle also holds the whisper download hashes. Unit tests: `scripts/lib/engine-setup.test.mjs`. Not covered here: the launch-time checks I2 (the `<webview>` shadow root holds the Surface Embed `<embed>`) and I3 (optional fixes answer); the `<webview>` specs check their own page host instead (`ERFANA_ENGINE=own must run the <webview> page host`).

## Limits – read before relying on it

- **Build on the target OS.** The lock entry is chosen by the build machine's `process.platform`-`process.arch`. Packaging for another OS stamps this machine's record.
- **The version match is not an identity proof.** It catches a stock binary of another version. A stock binary of the same version passes it. The proof is the hash in the record, and that holds only when packaging ships the engine the record names.
- **Packaging does not yet ship the own engine.** `electron-builder.yml` has no `electronDist`, so a package downloads stock Electron of the same version while the record may say `own`. Plan task P3 sets `electronDist` and checks the packaged engine. Until P3, do not ship a package built with `ERFANA_ENGINE=own`.

## Which page engine a window gets

`src/main/services/browser/surface/engineSelector.ts` decides once per window, because `webviewTag` cannot change after a window exists:

1. Stock identity → native view, `webviewTag: false` (test G-15).
2. The `<webview>` back end is not built yet (`WEBVIEW_BACKEND_READY = false` until plan S4) → native view.
3. An unpackaged app may set `ERFANA_BROWSER_ENGINE=webview|view`.
4. Else the per-OS default (`ENGINE_DEFAULT`, all `view` today).

There is no user setting.
