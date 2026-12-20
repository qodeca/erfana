# Trusted Types in the main window – assessment

Engine plan step S11 (task S17 in [04-security.md](../engine/plan/04-security.md), open question O12), aimed at issue [#614](https://github.com/qodeca/erfana/issues/614): a script in the main window can still create a sub-frame that loads with the app's origin.

Date: 2026-12-20. Measured on stock Electron 44.9.3 (macOS, arm64) with throw-away probe windows that carry the main window's CSP and preferences (`sandbox`, `contextIsolation`). The removal (below) was then measured on Windows on Electron 44.9.3, stock 46.0.0-beta.6 and the erfana-engine 46 build.

## Result

| Question | Answer |
|---|---|
| Roll out Trusted Types now? | **No.** It blocks the scripted `srcdoc` frame, but only with a default policy that has to judge about 45 HTML writes from Monaco, Mermaid, d3, micromark and React. Strict enough to be a control, it breaks Mermaid; loose enough not to, it is a regex that can be bypassed. And it does not stop a script from creating an empty frame with the app's origin. |
| What is done instead? | A main-side watch on the main window's `frame-created` event that logs every sub-frame (issue criterion 2) **and removes it** (criterion 1). Implemented in [`mainWindowFrameWatch.ts`](../../src/main/services/session/mainWindowFrameWatch.ts). |
| What closes #614? | The removal: owner-approved on 2026-12-20 as the one named exception to the #499 `executeJavaScript` guard. See [Removal](#removal). |
| Is the watch a security boundary? | **Not a full one.** It removes every script-made sub-frame before the frame's own scripts run (measured), but the parent page can still reach the frame's first, empty document in the same task that created it. The boundaries stay the Markdown sanitizer, `script-src 'self'` and the renderer lint guards. |
| Effort | Watch and removal: done (about 130 lines, two unit suites, one e2e file, one guard exception). Trusted Types: 2–4 agent days plus a Mermaid regression risk – revisit when Mermaid no longer renders into the main window or the Sanitizer API (`setHTML`) is stable in our engine. |

## 1. What a script in the main window can do today

Each row is a scripted `<iframe>` appended to the main window, CSP `default-src 'self'; script-src 'self'; frame-src 'none'`.

| Vector | Frame created | Origin | Inline `<script>` in it | `'self'` script in it |
|---|---|---|---|---|
| `iframe.srcdoc = …` | yes | `file://` (the app's) | blocked – a `srcdoc` frame inherits the parent's CSP | **runs** |
| `setAttribute('srcdoc', …)`, `setAttributeNode`, `innerHTML`, `DOMParser` + `adoptNode` | yes, each | `file://` | blocked | **runs** |
| Empty `<iframe>` (no `src`, so `about:blank`), parent adds `<script src>` | yes | `file://` | – | **runs** |
| `src=data:` / `src=file:` | no – `frame-src 'none'` blocks | – | – | – |

Two findings beyond the issue text:

- The empty `about:blank` frame is a second gap of the same kind: `frame-src` does not cover it either.
- Electron sends no `will-frame-navigate` for either kind, but it **does** send `frame-created` on the window's `webContents` for both, with the app's origin, before the frame's own `'self'` script has loaded.

## 2. HTML writes ("sinks") that Trusted Types would gate

A sink is a DOM call that turns a string into HTML (`innerHTML =`, `insertAdjacentHTML`, `DOMParser`, `srcdoc`, `document.write`, `createContextualFragment`). Under `require-trusted-types-for 'script'`, each one needs a `TrustedHTML` object, or the string goes through a policy named `default`.

**Erfana's own code** (`src/`, tests excluded): two writes, both Mermaid SVG – `MermaidDiagram.tsx` and `DiagramViewer.tsx` (`innerHTML = svg`). The other `innerHTML` hits only read. The plan's "two `dangerouslySetInnerHTML` sites" no longer exist.

**The built renderer bundle** (`npx electron-vite build`, `out/renderer/assets`, grep for the sinks above):

| Chunk | Writes | Owners |
|---|---|---|
| `index-*.js` (main chunk) | 38 matches | Monaco (12, already behind its own TT policies), DOMPurify (2, TT-aware), Mermaid core, d3 `.html()` and KaTeX labels (about 13), micromark's entity decoder (`element.innerHTML = '&name;'`, runs on every Markdown entity), Erfana's two Mermaid writes; 6 matches are `marked` `.html(` method calls, not sinks |
| `ts.worker-*.js` | 12 | Monaco's TypeScript worker – not in the window, not gated |
| Mermaid diagram chunks | 12 in all | Mermaid renderers (`.html()`, `innerHTML`) |
| `Toast-*.js` | 3 | React DOM (`dangerouslySetInnerHTML` path, the SVG `innerHTML` helper) |

xterm writes no HTML strings (canvas and WebGL renderers). Monaco creates three named policies (`createPolicy(policyName…)`, `defaultWorkerFactory`), so a `trusted-types` allow-list directive would have to name them; `require-trusted-types-for` alone does not.

## 3. Would Trusted Types block the `srcdoc` frame, and what breaks

Measured with `require-trusted-types-for 'script'` added to the CSP:

| Variant | `srcdoc` property / `setAttribute` / `setAttributeNode` | `srcdoc` inside `innerHTML` / `DOMParser` | Empty frame + `script.src` | App |
|---|---|---|---|---|
| No policy | blocked | blocked | `script.src` blocked (needs `TrustedScriptURL`), **frame still created** | breaks: every library write above throws |
| `default` policy that refuses only the `HTMLIFrameElement srcdoc` sink | blocked | **not blocked** – frame loads, `'self'` script runs | as above | works, but closes nothing |
| `default` policy that also strips frame tags from every string | blocked | blocked | as above | works in the probe; the stripping is a regex over markup, which the HTML parser can be made to disagree with |

So a useful policy must sanitize **every** HTML string in the window. The robust way is DOMPurify inside the policy, and Erfana already measured why that is off the table for Mermaid's output: DOMPurify strips `foreignObject` content and internal `xlink:href` references, which flowcharts and sequence diagrams need (comment in `MermaidDiagram.tsx`, DOMPurify #1002, #1088). That is the issue's stop condition ("a policy that allows arbitrary HTML"). Trusted Types also cannot stop a frame from being **created** – the empty frame still appears with the app's origin – so it would not give the `<webview>` host the "exactly one frame" fact on its own.

## 4. Cheaper alternatives

| Option | Verdict |
|---|---|
| Renderer-side guard: a `MutationObserver` that removes frames, or a patched `HTMLIFrameElement.prototype.srcdoc` setter | **Not a security boundary.** It runs in the same page as the script it guards against: that script can disconnect the observer, act before it fires, or take a clean prototype from a fresh frame. Not implemented. |
| Main-side `frame-created` watch on the main window's `webContents` | **Implemented.** Runs in the main process, which page script cannot reach, and fires for every scripted sub-frame before its own script loads. |
| Main-side removal on `frame-created` | **Implemented** – see below. |
| Fail closed: reload or crash the main window on any sub-frame | Not done: it loses unsaved editor state, and a sub-frame today means a bug or an attack that already runs script. Owner's call if wanted. |

### Removal

Electron 44 has no API to destroy a sub-frame (`WebFrameMain` has no `destroy`). On `frame-created`, the watch runs one fixed script (`REMOVE_SUBFRAME_SCRIPT`) in the new frame with `frame.executeJavaScript`; the script takes the frame's own `<iframe>` element out of the parent page. The promise of a removed frame never settles, so nothing waits on it; a frame the script cannot reach (no frame element, so cross-origin – the CSP blocks those first) is logged.

- **Owner decision (2026-12-20):** this file is the one named new exception to the #499 guard in `src/main/services/browser/cdp/cdpSendCommandGuard.test.ts`, which forbids `.executeJavaScript(` in main-process code outside the test hooks. The guard lists each exception with its reason and checks that the file still calls it exactly once – here only as `executeJavaScript(REMOVE_SUBFRAME_SCRIPT)`. Everything else stays banned.
- **Tamper-proofing:** the script reads and calls only the NEW frame's own built-ins (`window.frameElement` and its `Node`, `Element` and `ShadowRoot` prototypes), which no page script has touched yet. A main-world script that patches the parent's `Element.prototype.remove` or `Node.prototype.getRootNode` cannot stop the removal or fake a `<webview>` (unit test in a real DOM: `mainWindowFrameWatch.script.test.ts`; probe below).
- **Measured** on Windows, a probe window with the main window's CSP plus `'unsafe-inline'` (so a frame script that ran would show), an `<iframe srcdoc>` with an inline script, an empty `<iframe>` and a `<webview>`, 5 runs each, with and without a parent that patched those prototypes first:

| Engine | Frames left | Frame scripts that ran | `<webview>` guest |
|---|---|---|---|
| Electron 44.9.3 | none | none | kept |
| Stock 46.0.0-beta.6 (Chromium 160.0.8195.45) | none | none | kept |
| erfana-engine 46 build | none | none | kept |

Without the removal, both frame scripts ran every time. In the app, `e2e/main-window-frame-watch.e2e.ts` adds an `srcdoc` and an empty frame to the main window and shows both gone and the `srcdoc` document never loaded (5 of 5 in the Windows VM on 44); with the removal switched off it fails.

### The `<webview>` case

On Electron 44 and stock 46, a `<webview>` puts an inner `<iframe>` in its shadow root, and that arrives at `frame-created` like any other sub-frame (same parent, same origin, same owner `webContents`). Removing it kills the guest – measured. So the script keeps a frame whose element sits in a `<webview>`'s shadow root; a page cannot fake that, because `attachShadow` refuses an unknown `webview` element and `webview` is not a valid custom element name. On the erfana-engine 46 build a `<webview>` sends no `frame-created` at all (measured). The log level still follows the tag: a warning without the `<webview>` tag, `info` with it.

### Limits of the watch

- The frame exists briefly, with the app's origin, until the removal lands. The script that made it can reach the frame's first, empty document in that same task, with the parent's own powers only; it cannot stop the removal (see Tamper-proofing).
- A second frame gives a script that already runs in the main window nothing new except a second frame identity – which is what S4's attach gate needs to refuse.
- The log carries only an origin class – `app`, `opaque` or `other` – never the frame's URL or origin text.
- Measured on Windows only (44, stock 46, erfana-engine 46); the Linux e2e lanes run `e2e/main-window-frame-watch.e2e.ts` on 44 and on the own engine.

## What #614 still needs

| Criterion | State |
|---|---|
| 1. `srcdoc` frame runs no script, on 44 and 46 | Done: the removal (above). Measured on 44, stock 46 and the erfana-engine 46 build; e2e `main-window-frame-watch.e2e.ts`. |
| 2. Main detects and logs every sub-frame, origin redacted | Done (`mainWindowFrameWatch.ts`, unit suites `mainWindowFrameWatch.test.ts` and `mainWindowFrameWatch.script.test.ts`). |
| 3. The `test.fail()` gap test passes | Not done: the test lives on `feature/s2-main-window-hardening`, not yet on `develop`. Flip it when S2 and this branch meet, and run it on the Linux e2e lane. |
| 4. Mermaid, Monaco and preview e2e still pass | No renderer code changed. Run in the Windows VM on 44 (see the PR). |
| 5. `docs/security.md` no longer lists the gap as open | The S2 branch adds that entry; update it to point here when the branches merge. |
