# Trusted Types in the main window – assessment

Engine plan step S11 (task S17 in [04-security.md](../engine/plan/04-security.md), open question O12), aimed at issue [#614](https://github.com/qodeca/erfana/issues/614): a script in the main window can still create a sub-frame that loads with the app's origin.

Date: 2026-12-20. Measured on stock Electron 44.9.3 (macOS, arm64) with throw-away probe windows that carry the main window's CSP and preferences (`sandbox`, `contextIsolation`), not on the own engine (Electron 46).

## Result

| Question | Answer |
|---|---|
| Roll out Trusted Types now? | **No.** It blocks the scripted `srcdoc` frame, but only with a default policy that has to judge about 45 HTML writes from Monaco, Mermaid, d3, micromark and React. Strict enough to be a control, it breaks Mermaid; loose enough not to, it is a regex that can be bypassed. And it does not stop a script from creating an empty frame with the app's origin. |
| What is done instead? | A main-side watch on the main window's `frame-created` event that logs every sub-frame (issue criterion 2). Implemented in [`mainWindowFrameWatch.ts`](../../src/main/services/session/mainWindowFrameWatch.ts). |
| What closes #614 fully? | Removing the frame as well. Measured to work (15 of 15 runs), but it needs main to run page script (`executeJavaScript`), which the #499 guard forbids – **owner decision**, see [Removal: the owner's call](#removal-the-owners-call). |
| Is the watch a security boundary? | **No.** It detects; it does not prevent. The boundaries stay the Markdown sanitizer, `script-src 'self'` and the renderer lint guards. |
| Effort | Watch: done (about 70 lines and a unit suite). Removal: about 20 lines plus one guard exception, once approved. Trusted Types: 2–4 agent days plus a Mermaid regression risk – revisit when Mermaid no longer renders into the main window or the Sanitizer API (`setHTML`) is stable in our engine. |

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
| Main-side `frame-created` watch on the main window's `webContents` | **Implemented, detection only.** Runs in the main process, which page script cannot reach, and fires for every scripted sub-frame before its own script loads. |
| Main-side removal on `frame-created` | **Measured, not implemented** – see below. |
| Fail closed: reload or crash the main window on any sub-frame | Not done: it loses unsaved editor state, and a sub-frame today means a bug or an attack that already runs script. Owner's call if wanted. |

### Removal: the owner's call

Electron 44 has no API to destroy a sub-frame (`WebFrameMain` has no `destroy`). What works is running `window.frameElement.remove()` inside the new frame with `frame.executeJavaScript` on `frame-created`, then checking a second later that `frame.detached` is true. Measured: in 15 of 15 probe runs every scripted `srcdoc` and empty frame was gone before its `'self'` script ran; without it, both ran every time.

It is not implemented because `src/main/services/browser/cdp/cdpSendCommandGuard.test.ts` (#499) forbids `.executeJavaScript(` in main-process code outside the test hooks (only `PdfService` is exempt). That guard is about browser-tab pages; this use would run Erfana's own one-line script in Erfana's own window. Adding a second exception is a change to a security guard, so it is left to the owner:

| Option | Effect |
|---|---|
| Keep detection only (current) | #614 criterion 2 met; criterion 1 left to S4's attach gate on the own engine and open on stock 44 |
| Allow `mainWindowFrameWatch.ts` in the #499 guard and add the removal | Criterion 1 met on stock 44 in the probe (best effort: page script can race or tamper with it) |

### The `<webview>` caveat

With the `<webview>` tag on (Erfana's own engine), a guest arrives as a sub-frame of the main window too, and at `frame-created` it looks exactly like a `srcdoc` frame (empty URL, the app's origin). Measured on Electron 44 with `webviewTag: true`. So the watch warns only when the main window has no `<webview>` tag and logs at `info` otherwise (`{ webviewTag }` in `src/main/index.ts`); a removal, if approved, must apply only without the tag. Telling a guest from a foreign frame belongs to the attach gate (engine plan S4), which knows which frames carry a guest.

### Limits of the watch

- It detects and logs; the frame keeps loading. With removal, the frame would still exist briefly with the app's origin, and the script that made it could race or tamper with the removal.
- A second frame gives a script that already runs in the main window nothing new except a second frame identity – which is what S4's attach gate needs to refuse.
- The log carries only an origin class – `app`, `opaque` or `other` – never the frame's URL or origin text.
- Not measured on the own engine (Electron 46). Re-measure there with issue #614's e2e test.

## What #614 still needs

| Criterion | State |
|---|---|
| 1. `srcdoc` frame runs no script, on 44 and 46 | Open. Inline script is blocked by the inherited CSP; a `'self'` script still runs. Closing it on 44 needs the removal the owner has to approve; on 46 with `<webview>` on, it needs S4's attach gate. 46 unmeasured. |
| 2. Main detects and logs every sub-frame, origin redacted | Done (`mainWindowFrameWatch.ts`, unit suite `mainWindowFrameWatch.test.ts`). |
| 3. The `test.fail()` gap test passes | Not done: the test lives on `feature/s2-main-window-hardening`, not yet on `develop`. Flip it when S2 and this branch meet, and run it on the Linux e2e lane. |
| 4. Mermaid, Monaco and preview e2e still pass | No renderer code changed; e2e not run in this step. |
| 5. `docs/security.md` no longer lists the gap as open | The S2 branch adds that entry; update it to point here when the branches merge. |
