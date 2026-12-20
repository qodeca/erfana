# A0 – P-1 in Erfana, macOS arm64 (2026-12-20)

> The P-1 run inside Erfana itself, not the plain-Electron probe. Copied from the run's notes with local folder paths removed; the raw logs were kept outside this repository. Cross-OS summary: [README.md](README.md).

Build: our `v46.0.0-beta.6-erfana.0` darwin-arm64 (`electron-v46.0.0-beta.6-darwin-arm64.zip`), unzipped and copied over `node_modules/electron/dist` in the spike worktree (the original 44.9.3 dist is kept as `node_modules/electron/dist-44.9.3`). Running app's `process.versions`: electron `46.0.0-beta.6`, chrome `160.0.8195.45`, node `26.15.1`; `ERFANA_BROWSER_WEBVIEW=1`; full dump in `process-versions.json` of the raw logs. BUILD-INFO: `electron_patched_commit` `522d5ffd934a4718db2e790f2d023bc41d991033`, `series_repo_commit` `f150360ba9c3e814062c1a750835fa9b74b28eb8`, built 2026-12-19T16:57:26Z (`BUILD-INFO-darwin-arm64.json` of that release).

App: an Erfana worktree of branch `spike/webview-surface-embed`, tip `2f8ded59`, no changes made; `npm ci`, `npx electron-vite build --mode e2e`, started by `spike/driver.mjs` (Playwright `_electron`) on the logged-in screen under `caffeinate -dimsu`. Test page: `spike/serve.mjs` on `127.0.0.1:47820` (rAF frame counter `__frames`, text field `#field`).

Method per run: activate the browser tab; set a random `window.__mark` in the guest; focus `#field` and type `typed-<action>-<n>` (`webContents.insertText`); read state; do the action; wait 1.5 s; read state again. `did-attach-webview` is counted by a main-process listener on the Erfana window's `webContents` (installed before the tab was created: the tab's creation itself counted 1 attach, as expected). Pass = 0 attaches during the action, the same guest webContents id, and mark + typed text kept + counter not reset.

Layout: group 1 = [browser tab, a.md], group 2 = [b.md]; terminal open on the right.

| Action (10 runs each) | How it was done | `did-attach-webview` per action | Guests destroyed | Same guest | Page state kept | Pass |
|---|---|---|---|---|---|---|
| Switch to another tab and back | `a.md` panel `setActive()`, 500 ms, browser panel `setActive()`; host layer clip was `display:none` while a.md was active (10/10) | 0 (10/10) | 0 | 10/10 | 10/10 | 10/10 |
| Move the tab to another dockview group | `panel.api.moveTo({ group })`, alternating group 1 → 2 → 1 … | 0 (10/10) | 0 | 10/10 | 10/10 | 10/10 |
| Split the group | `panel.api.moveTo({ group: own, position: 'right' })` – new group created (groups 2 → 3, 10/10); moved back after the check (undo: 0 attaches, 10/10, not counted in the row) | 0 (10/10) | 0 | 10/10 | 10/10 | 10/10 |
| Maximise the group and restore | `containerApi.maximizeGroup(panel)`, 500 ms, `exitMaximizedGroup()`; `hasMaximizedGroup()` true during (10/10); clip width 282 → 573 px during | 0 (10/10) | 0 | 10/10 | 10/10 | 10/10 |
| Hide and show the panel that holds it | Terminal maximise over the editor area (Cmd+Shift+M keydown dispatched in the renderer), 500 ms, again to restore; expand button `aria-pressed` true during, clip `display:none` during (10/10) | 0 (10/10) | 0 | 10/10 | 10/10 | 10/10 |

Guest `document.hasFocus()` after each action: true in 50/50 runs.

Not covered here: real OS key/mouse input (all actions are dockview API calls or dispatched DOM keydowns, not real drags); hiding the whole window (minimise) – not in the action list.

## Raw logs

Kept outside this repository:

- `p1-switch.jsonl`, `p1-move.jsonl`, `p1-split.jsonl`, `p1-maximize.jsonl`, `p1-hide.jsonl` – one line per run (state before/after, guest ids, layout before/after, what happened during)
- `summary-<action>.json` – per-action counts
- `setup.js`, `measure.js` – the snippets sent to the driver; `setup.json` – layout and attach log after setup; `setup.png` – the window after setup
- `process-versions.json`, `driver.log` (driver + app stdout/stderr in `state/app.log`), `serve.log`
