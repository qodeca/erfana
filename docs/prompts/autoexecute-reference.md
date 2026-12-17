# AutoExecute Feature - Implementation Reference

> Part of the [Prompt Templates](./README.md) documentation. For overview, see [AutoExecute Overview](./autoexecute-overview.md).

## Table of Contents
1. [Error Handling Strategy](#error-handling-strategy)
2. [Race Condition Prevention](#race-condition-prevention)
3. [Implementation Files Reference](#implementation-files-reference)
4. [Key Code Locations](#key-code-locations)
5. [Related Documentation](#related-documentation)

---

## Error Handling Strategy

The implementation uses a **fail-fast approach** for all error conditions.

### Philosophy

Since #530 a prompt send has one answer, from main: `{ outcome, process }`. The outcome says exactly what happened, so a caller never says "not sent" after text reached the terminal.

### Implementation

`PromptSender.send` in `src/main/services/terminal/promptSend.ts` runs the whole send for `terminal:sendPrompt`: it reads the foreground and applies the guard (`promptGuard.ts`), writes one bracketed paste with control characters stripped, waits for the paste to be taken (`src/shared/terminal/inputSettle.ts`), reads the foreground again and writes `\r`. The renderer's `useTerminalStore.sendToTerminalId` only forwards the request and marks the terminal as having user input when the text reached it; `sendToTerminal(text, true)` is the same call on the active terminal, answering `true` only for `sent`.

### Error Scenarios

| Outcome | When | User impact |
|-----------------|----------|-------------|
| `sent` | Pasted and Enter pressed | None; the tab's polite region says "Sent {action} to {terminal}" |
| `refusedShell` | The terminal shows a bare shell | Nothing written; toast "Prompt not sent" (T1), or the error inside an open dialog |
| `noTerminal` | No terminal, an unknown id, or another window's terminal | Nothing written; toast with **Open terminal** (T2) |
| `pastedEnterFailed` | The foreground changed between the paste and Enter, or the Enter write failed | The text is in the terminal; warning toast "Prompt pasted, not sent" – press Enter yourself |
| `failed` | The paste write failed, nothing was left after stripping, a read threw, or the IPC call rejected | Toast "Prompt not sent" |

Every refusal logs one line in main – kind, process, whether the start-up window applied, platform – and never the prompt text.

### Simplified Benefits

✅ **Consistent**: Same error handling for both modes
✅ **Clear**: Boolean return makes success/failure obvious
✅ **Logged**: All failures logged with context
✅ **Safe**: Failed operations don't partially execute
✅ **Simple**: No complex state tracking needed

---

## Race Condition Prevention

### Terminal Lifecycle States

The terminal bootstrap pattern gates writes until the terminal is ready; before sending, `openPanelAndSendContent` also waits for the store to report an active terminal (`waitForTerminalReady`).

```
┌─────────────────┐
│  Not Created    │
└────────┬─────────┘
         │ terminalService.createTerminal()
         ▼
┌─────────────────────────┐
│  Bootstrapping          │ hasReceivedMarker=false
│  (PTY spawning)         │ initializationComplete=false
└────────┬─────────────────┘ isClearing=false
         │ Marker detected
         ▼
┌─────────────────────────┐
│  Clearing               │ hasReceivedMarker=true
│  (Handshake in progress)│ initializationComplete=false
└────────┬─────────────────┘ isClearing=true
         │ clearComplete received
         ▼
┌─────────────────────────┐
│  Ready                  │ hasReceivedMarker=true
│  (Accepting input)      │ initializationComplete=true
└────────┬─────────────────┘ isClearing=false
         │
         ▼
   [Normal Operation]
```

### Why Race Conditions Are Prevented

1. **Terminal bootstrap ensures ready state** - Three-flag gating system (hasReceivedMarker, initializationComplete, isClearing) prevents writes before terminal is ready
2. **Terminal readiness wait** - `waitForTerminalReady` in `panelUtils.ts` waits for an active terminal – event-based through the terminal manager's `waitForReady` when available, otherwise polling every 50 ms – and gives up after 5 s with a `PROMPT_TERMINAL_TIMEOUT` error toast
3. **Write ordering guaranteed** - TCP FIFO semantics ensure sequential writes arrive in order
4. **Fire-and-forget simplicity** - No async coordination needed between layers

See [Terminal Bootstrap Pattern](../terminal/bootstrap-pattern.md) for detailed initialization flow.

---

## Implementation Files Reference

The per-version modified-files tables (v0.3.3 and v0.3.4) are archived in [AutoExecute v0.3 history](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/autoexecute-v0.3-history.md#modified-files).

---

## Key Code Locations

### Current implementation

**Fire-and-Forget Write**:
- `src/main/services/TerminalService.ts` – `TerminalService.write`: synchronous write with EPIPE handling

**IPC Handler**:
- `src/main/ipc/terminal-handlers.ts` – the `terminal:write` handler: synchronous `registerHandle`, returns `{ success }`

**Enter timing**:
- `src/shared/terminal/inputSettle.ts` – `waitForInputToSettle` and its caps (#449)

**AutoExecute Flow** (#530):
- `src/main/services/terminal/promptSend.ts` – `PromptSender` (guard, bracketed paste, wait, second read, Enter)
- `src/main/services/terminal/promptGuard.ts` – the one guard rule
- `src/main/ipc/terminal-handlers.ts` – the `terminal:sendPrompt` handler (sender gate, owner check)
- `src/renderer/src/stores/useTerminalStore.ts` – `sendToTerminalId`, which forwards to `terminal:sendPrompt`
- `src/renderer/src/services/prompts/guardedPromptSend.ts` and `sendWords.ts` – the renderer interface and the words of each outcome

**Template Configuration**:
- `src/renderer/src/prompts/templates/modify.md` - `autoExecute: true` example
- `src/renderer/src/prompts/templates/explain.md` - `autoExecute: true` example
- `src/renderer/src/prompts/templates/ask.md` - `autoExecute: true` example

**Context Menu Integration**:
- `src/renderer/src/components/ContextMenu/PreviewContextMenu.tsx` – builds the variables and calls `executePromptTemplate`

**Panel Utils**:
- `src/renderer/src/utils/panelUtils.ts` – `executePromptTemplate` (registry lookup, validation, rendering with the apply footer), `openPanelAndSendContent` and `waitForTerminalReady`

**Template Registry**:
- `src/renderer/src/prompts/registry.ts` - Prompt template registration (auto-discovers `templates/*.md`)

**Test Suite**:
- `src/main/services/terminal/promptSend.test.ts` - Unit tests for the send, the guard and the Enter
- `src/renderer/src/stores/useTerminalStore.autoExecute.test.ts` - Unit tests for autoExecute (forwarding to main)

---

## Related Documentation

### Within Prompts
- [Template Syntax](./template-syntax.md) - YAML frontmatter and variable syntax
- [Template Examples](./examples.md) - Sample templates and use cases
- [Prompt Templates README](./README.md) - User-facing overview
- [AutoExecute Overview](./autoexecute-overview.md) - Feature overview and architecture
- [AutoExecute Technical](./autoexecute-technical.md) - Write pipeline and Enter timing
- [AutoExecute Testing](./autoexecute-testing.md) - Test coverage and mocking strategy

### Terminal & Architecture
- [Terminal Bootstrap Pattern](../terminal/bootstrap-pattern.md) - Three-flag initialization
- [Terminal README](../terminal/README.md) - Terminal architecture overview
- [IPC Patterns](../ipc-patterns.md) - IPC communication patterns
- [Testing Strategy](../testing/README.md) - Test organization and coverage

### External Resources
- [node-pty Documentation](https://github.com/microsoft/node-pty) - PTY library reference
- [Electron IPC Guide](https://www.electronjs.org/docs/latest/tutorial/ipc) - IPC patterns
- [Zustand Documentation](https://docs.pmnd.rs/zustand) - State management
- [Vitest Documentation](https://vitest.dev/) - Test framework

---

## Code Examples

### Using AutoExecute in Templates

**Template with AutoExecute**:
```markdown
---
area: markdown-preview
subArea: context-menu
name: My Custom Operation
icon: sparkles
autoExecute: true  # Automatically press Enter
---

Please process this content:
{{selectedText}}
```

**Template without AutoExecute**:
```markdown
---
area: markdown-preview
subArea: context-menu
name: Review This
icon: sparkles
autoExecute: false  # User must press Enter manually
---

Review the following and suggest improvements:
{{selectedText}}
```

### Checking Terminal Availability

```typescript
// In renderer process
const terminalId = useTerminalStore.getState().getActiveTerminalId()

if (!terminalId) {
  console.warn('No active terminal')
  return
}

// Send a prompt: main guards, pastes and presses Enter
const { outcome } = await useTerminalStore.getState().sendToTerminalId(terminalId, text)
if (outcome !== 'sent') {
  console.error(`Prompt not sent: ${outcome}`)
}
```

### Custom Write Operations

```typescript
// Fire-and-forget write (no autoExecute)
await window.api.terminal.write(terminalId, 'command text')

// Never write a prompt's Enter from the renderer (#530): send it through
// terminal:sendPrompt (sendToTerminalId above), which re-reads the foreground first.
```

---

The v0.3.2→v0.3.4 migration guide is archived in [AutoExecute v0.3 history](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/autoexecute-v0.3-history.md#migration-guide).

---

## Troubleshooting

### Common Issues

**Issue**: Enter key not executing after paste
**Solution**: Verify terminal is initialized (check Terminal Bootstrap Pattern)

**Issue**: Partial command execution, or Enter arriving as a line break inside the prompt
**Solution**: Enter waits until the terminal output goes quiet (`waitForInputToSettle`, `src/shared/terminal/inputSettle.ts`, run in main); there is no fixed delay to raise. See [AutoExecute Technical](./autoexecute-technical.md#since-449-enter-waits-for-the-paste-to-be-taken) for the rule and its caps

**Issue**: Write operations failing
**Solution**: Check terminal availability with `getActiveTerminalId()`

**Issue**: IPC "reply was never sent" errors
**Solution**: Ensure using v0.3.4+ (v0.3.3 had this bug)

### Debug Logging

`sendToTerminalId` logs the outcome through the renderer `logger`, and main logs every refusal (`Prompt refused { kind, process, startingUp, platform }`) – and `openPanelAndSendContent` / `executePromptTemplate` log the flag they pass on. Read them in the renderer log rather than adding `console.log` calls.

### Performance Monitoring

```typescript
const start = Date.now()
const { outcome } = await sendToTerminalId(terminalId, text)
const duration = Date.now() - start
console.log(`⏱️  AutoExecute completed in ${duration}ms`)
```

Expected timing: Enter goes once the output has been quiet for at least 400 ms, after 3 s when the terminal prints nothing, and after 8 s (60 s at most) when the output never goes quiet – see [AutoExecute Technical](./autoexecute-technical.md#since-449-enter-waits-for-the-paste-to-be-taken). A send queued behind another send to the same terminal also waits for that one's Enter.
