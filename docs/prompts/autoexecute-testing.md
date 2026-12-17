# AutoExecute Feature - Testing

> Part of the [Prompt Templates](./README.md) documentation. For overview, see [AutoExecute Overview](./autoexecute-overview.md).

## Table of Contents
1. [Test Coverage](#test-coverage)
2. [Mocking Strategy](#mocking-strategy)
3. [Test Results](#test-results)

---

## Test Coverage

Since #530 the paste, the wait and the Enter run in main (`terminal:sendPrompt`), so the tests are split by layer. Each file names its cases; read it for the detail.

### Main: `src/main/services/terminal/promptSend.test.ts`

The core autoExecute behaviour, against a fake terminal service and fake timers:

- Reads the foreground before the paste and again before Enter, then sends
- Strips control characters from the paste, so the text cannot end the paste itself
- Sends to a wrapper and an unknown foreground (SEC-2, owner-accepted); refuses a bare shell with nothing written, and logs the read without the prompt
- Answers `noTerminal` for an unknown id, another window's terminal, or one that closed during the read
- Holds Enter back when the foreground changed between the paste and Enter, and answers `pastedEnterFailed` when the Enter write fails – never "not sent"
- Pastes without Enter when `submit` is false
- Keeps one terminal's sends in order: the second paste waits for the first Enter (#449)
- Waits on the terminal's own output for Enter (the real settle rule, fake timers)

`src/main/services/terminal/promptGuard.test.ts` covers the guard rule alone; `src/main/ipc/terminal-handlers.sendPrompt.test.ts` covers the channel: the sender gate before the payload is read, the owner check, a bare shell refused with nothing written, and the text limit.

### Shared: `src/shared/terminal/inputSettle.test.ts`

The Enter timing rule (#449), with fake timers: no output resolves at `ENTER_NO_OUTPUT_DELAY_MS`; one echo settles after `ENTER_MIN_QUIET_MS` of quiet; after a long pause the quiet needed is twice the longest pause; a spinner is capped at `ENTER_MAX_DELAY_MS`; a paste still arriving in long-paused pieces waits up to `ENTER_HARD_MAX_DELAY_MS`. `bracketedPaste.test.ts` covers the paste wrapper and the control-character strip.

### Renderer: `src/renderer/src/stores/useTerminalStore.*.test.ts`

- `useTerminalStore.autoExecute.test.ts` – `sendToTerminal(text, true)` goes to main's `sendPrompt` for the active terminal with Enter and writes nothing itself; it is false when the IPC call rejects, for an empty text, or with no active terminal. Without `autoExecute` it is a plain renderer write: single-line text as is, multi-line text as one bracketed paste with `\r` line endings, never Enter, writes to one terminal kept in order, and a programmatic write counts as user input for the restart and quit guards.
- `useTerminalStore.autoExecute.paste.test.ts` – a paste larger than 10 KB goes to main whole, in one call.
- `useTerminalStore.sendToTerminalId.test.ts` – the named terminal, not the active one; never a renderer write of the paste or Enter; `submit: false` passed through; `noTerminal` and `failed` answered without asking main where nothing can be sent.

### End to end

`e2e/prompt-submit.e2e.ts` runs a stand-in agent that reads its input in ~1 KiB pieces, as ConPTY delivers it, so a fixed delay fails. `e2e/send-running-agent.e2e.ts` sends to an agent started directly, through a launcher script that does not `exec`, and in a fresh terminal – the N2 shapes.

---

## Mocking Strategy

### Injected terminal operations

The store takes its terminal operations as a constructor argument, so no global `window.api` mock is needed:

```typescript
const mockWrite = vi.fn()

const mockTerminalOps: ITerminalOperations = {
  write: mockWrite
}

const useTerminalStore = createTerminalStore(mockTerminalOps)
```

### Setup

```typescript
beforeEach(() => {
  useTerminalStore.setState({
    activeTerminalId: null,
    activityById: new Map(),
    userInputById: new Map()
  })
  vi.clearAllMocks()
  vi.useFakeTimers() // drives the wait before Enter
  mockWrite.mockResolvedValue({ success: true })
})

afterEach(() => {
  vi.useRealTimers()
})
```

### Simulating Failures

```typescript
// Text write fails
mockWrite.mockResolvedValue({ success: false, error: 'Write failed' })

// First call succeeds, second fails
mockWrite
  .mockResolvedValueOnce({ success: true })
  .mockResolvedValueOnce({ success: false, error: 'Enter failed' })

// Unexpected error
mockWrite.mockRejectedValue(new Error('Unexpected IPC error'))
```

### Tracking Write Order

```typescript
const writeCalls: string[] = []

mockWrite.mockImplementation(async (_id: string, data: string) => {
  writeCalls.push(data)
  return { success: true }
})
```

---

## Test Results

### Running Tests

```bash
# Run all tests
npm run test

# Run specific test file
npm run test:main -- promptSend
npm run test:renderer -- useTerminalStore.autoExecute

# Run with coverage
npm run test:cov
```

The v0.3.4 coverage snapshot, its missing-branch note and test-performance figures are archived in [AutoExecute v0.3 history](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/autoexecute-v0.3-history.md#coverage-results-v034).

---

## See Also

- [AutoExecute Overview](./autoexecute-overview.md) - Feature overview and architecture
- [AutoExecute Technical](./autoexecute-technical.md) - Write pipeline and Enter timing
- [AutoExecute Reference](./autoexecute-reference.md) - Error handling and implementation files
- [Testing Strategy](../testing/README.md) - Overall testing approach
