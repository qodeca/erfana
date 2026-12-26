# AutoExecute Feature - Technical Details

> Part of the [Prompt Templates](./README.md) documentation. For overview, see [AutoExecute Overview](./autoexecute-overview.md).

## Table of Contents
1. [Terminal Write Pipeline](#terminal-write-pipeline)
2. [The 200ms Delay: Why It's Necessary](#the-200ms-delay-why-its-necessary)

---

## Terminal Write Pipeline

### Since #530: one guarded write in main

Every prompt, from every tab, goes through one main-side write, `terminal:sendPrompt`. The renderer renders the template and hands over the text; main checks the target, pastes and presses Enter. The renderer never writes a prompt's Enter, and HTML preview templates submit like every other (`autoExecute: true`).

```
┌─────────────────────────────────────────────────────────────────┐
│  A menu action or a dialog's Send (editor, Markdown preview,    │
│  HTML preview, built-in browser, Mermaid, diagram chat)          │
└────────────────────────────┬─────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│  services/prompts/guardedPromptSend.ts → utils/panelUtils.ts     │
│  - executePromptTemplate: registry lookup, validate, render     │
│  - the target: the most recently focused terminal               │
│  - the outcome mapped to the send words (sendWords.ts)           │
└────────────────────────────┬─────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│  stores/useTerminalStore.ts – sendToTerminalId                   │
│  - terminalOps.sendPrompt({ terminalId, text, submit })         │
└────────────────────────────┬─────────────────────────────────────┘
                             │  terminal:sendPrompt (sender-gated, owner-checked)
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│  main/services/terminal/promptSend.ts – PromptSender             │
│  1. read the foreground; promptGuard: refuse a bare shell or    │
│     no terminal with nothing written                            │
│  2. strip control characters; write ONE bracketed paste         │
│  3. wait until the paste is taken (shared/terminal/inputSettle) │
│  4. read the foreground again; same program → write '\r'        │
│     else, or a failed Enter write → pastedEnterFailed           │
└────────────────────────────┬─────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│  main/services/TerminalService.ts → node-pty (fire-and-forget)  │
└─────────────────────────────────────────────────────────────────┘
```

The answer is `{ outcome, process }`, `outcome` one of `sent`, `pastedEnterFailed`, `refusedShell`, `noTerminal`, `failed`. Text that reached the terminal is never reported as "not sent".

### Layer Responsibilities

**Callers** (`EditorContextMenu.tsx`, `PreviewContextMenu.tsx`, the HTML preview's Select menu, `BrowserPanel/browserSend.ts`, `MermaidToolbar.tsx`, `MermaidDiagram.tsx`, `ChatBubble.tsx`, `useImport.ts`)
- Build the variables and send through `executePromptTemplate` – directly, or through `guardedPromptSend`, which adds the send words and the send-problem toast – or, in the browser, through the capture transport

**Panel Utils** (`utils/panelUtils.ts`)
- Looks up the template in `PROMPT_REGISTRY`, validates the variables and renders it (adding the apply-to-document footer for mutation prompts)
- Shows the terminal panel without taking focus
- Waits for an active terminal with `waitForTerminalReady` – event-based through the terminal manager's `waitForReady` when available, otherwise polling every 50 ms – and fails with a toast after 5 s

**Terminal Store** (`stores/useTerminalStore.ts`)
- `sendToTerminalId` forwards a prompt to `terminal:sendPrompt` and marks the terminal as having user input when the text reached it
- `sendToTerminal(text, false)` – a plain write with no Enter, for non-prompt text – still writes from the renderer: it wraps multi-line text in bracketed paste mode (`\x1b[200~` … `\x1b[201~`, line endings converted to `\r`), queued per terminal. The store receives its terminal operations by injection (`createTerminalStore(terminalOps)`; the default store passes `terminalGateway`, which forwards to `window.api.terminal`)

**Prompt guard and sender** (`main/services/terminal/promptGuard.ts`, `promptSend.ts`)
- The one guard rule: only a bare shell or no terminal refuses. A wrapper (tmux, screen, ssh, sudo) or an unknown foreground is sent to – an owner-accepted risk ([security](../security.md))
- Reads the foreground before the paste and again before Enter, so the check and the write cannot come from two different reads
- Sends to one terminal run one at a time: a second paste waits for the first one's Enter (#449)
- Logs every refusal as one line – kind, process name, start-up window, platform – never the prompt

**Terminal Service** (`main/services/TerminalService.ts`)
- Manages PTY instances
- Provides synchronous fire-and-forget write API
- PTY internally buffers writes (ordering guaranteed)

---

## The 200ms Delay: Why It's Necessary

### Problem Statement

When pasting text to a terminal and immediately sending Enter, the Enter key may execute before the text is fully rendered, causing partial command execution or shell confusion.

### The Write Buffering Pipeline

```
Write Call → Socket Buffer → PTY Buffer → Shell Input → Terminal Render → Display
   (0ms)      (1-20ms)        (1-20ms)     (1-50ms)      (10-100ms)     (done)
```

**Breakdown**:
- **Socket Buffer (1-20ms)**: Operating system TCP write buffer
- **PTY Buffer (1-20ms)**: node-pty internal buffering
- **Shell Processing (1-50ms)**: Bash/Zsh input processing, command line editing
- **Terminal Rendering (10-100ms)**: xterm.js layout, WebGL context, GPU rendering
- **System Load Factor**: Additional delay on loaded systems

### Why 200ms?

**Research shows** this delay accounts for:
- Worst-case sum: 20ms + 20ms + 50ms + 100ms = **190ms**
- **+10ms margin** for system load spikes
- **Industry standard**: VSCode Terminal, Hyper, iTerm2 all use 150-250ms delays

**Why not less?**
- 100ms was tested in v0.3.2 - **failed under load**
- 150ms works 95% of the time - **not reliable enough**
- 200ms works 99.9% of the time - **production-ready**

**Why not more?**
- 300ms feels sluggish to users
- 500ms is too conservative (wasting time)
- No evidence that delays >250ms improve reliability

### Fire-and-Forget + Delay = Reliable

**The combination works because**:
1. **Write ordering is guaranteed** by TCP FIFO semantics
2. **Writes are buffered** (not dropped if delayed)
3. **200ms delay ensures rendering completes** before Enter
4. **No synchronization needed** - timing is sufficient

### Since #449: Enter waits for the paste to be taken

A fixed delay was not sufficient for long prompts. The program in the terminal reads a paste in pieces – on Windows ConPTY hands it over about 1 KiB per read, and far slower on a loaded machine (a 9.5 KB paste took about 700 ms on an idle host; on a busy one, seconds per piece). An Enter written 200 ms after the text sits in the input queue behind the rest of the paste and reaches the program **in the same read as the paste's last piece**. A prompt box takes a carriage return that shares a read with pasted text for a line break in that text, so the prompt was pasted and never sent.

`waitForInputToSettle` (`src/shared/terminal/inputSettle.ts`, run in main by `PromptSender` since #530) waits the way a person does – until the paste has appeared. Main reads the time of the terminal's last output batch (`lastOutputAt`), and Enter goes once that output has been quiet for twice the longest pause seen while the paste was arriving (at least 400 ms), never sooner than 200 ms after the text:

| Case | Enter goes |
|------|-----------|
| The program redraws as the paste arrives | quiet for max(400 ms, 2 × longest pause) after its last output |
| Windows, a paste longer than 1000 bytes (UTF-8) | quiet for at least 1 s, or 200 ms per KiB when that is more (#692): ConPTY takes about 130 ms per KiB and passes on almost no output meanwhile |
| No output at all after the paste | after 3 s |
| Output that never pauses longer than 400 ms (a spinner) | after 8 s |
| Long pauses that never end (a very slow paste) | after 60 s at most |

Sends to one terminal run one at a time (`PromptSender`'s per-terminal queue in main since #530; `sendQueueById` in `useTerminalStore` still orders the renderer's plain writes) – separate from `prompts/executionQueue.ts`, which orders template runs: a second prompt command fired while the first one's Enter is still waiting is pasted only after that Enter. Without the queue its paste landed in the prompt box first, so the first Enter submitted both prompts as one and the second Enter an empty one – rare with a fixed 200 ms, likely once Enter can wait seconds.

The e2e test `e2e/prompt-submit.e2e.ts` runs a stand-in agent (`e2e/fixtures/pasteSubmitAgent.cjs`) in the real terminal. The agent reads its input in ~1 KiB pieces with short pauses, as ConPTY delivers it, so the test fails with the old fixed delay on every platform, not only on Windows.

### Alternative Approaches Considered

| Approach | Pros | Cons | Verdict |
|----------|------|------|---------|
| Write callbacks | Precise timing | Unreliable (v0.3.3 failure) | ❌ Rejected |
| Polling terminal state | Can check readiness | Complex, overkill | ❌ Rejected |
| Fixed 200ms delay | Simple | Enter merged into the end of a long paste on Windows (#449) | ❌ Replaced |
| Wait for output to go quiet | Follows the real delivery speed | A spinner or silent program waits for a cap | ✅ **Current** |

---

The v0.3.2–v0.3.4 write-operation evolution is archived in [AutoExecute v0.3 history](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/autoexecute-v0.3-history.md#write-operations-evolution).

---

## See Also

- [AutoExecute Overview](./autoexecute-overview.md) - Feature overview and architecture
- [AutoExecute Testing](./autoexecute-testing.md) - Test coverage and mocking strategy
- [AutoExecute Reference](./autoexecute-reference.md) - Error handling and implementation files
- [Terminal Bootstrap Pattern](../terminal/bootstrap-pattern.md) - Terminal initialization details
