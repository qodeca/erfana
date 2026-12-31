# ADR 0016: On Windows, the running program comes from node-pty's addon and the console's own list

- **Status**: accepted
- **Date**: 2026-12-31
- **Deciders**: Marcin Obel (owner) accepted the risk of decision 4; the rest was settled in an architecture review
- **Related**: [#698](https://github.com/qodeca/erfana/issues/698) · [#723](https://github.com/qodeca/erfana/issues/723) · [#382](https://github.com/qodeca/erfana/issues/382) · [Security § Prompts to the terminal](../security.md#prompts-to-the-terminal-530) · [Terminal § The running program on Windows](../terminal/README.md#the-running-program-on-windows) · [node-pty patch](../windows/contributing.md#node-pty-patch-305)

## Context

Before Erfana types a prompt into a terminal, and before it restarts one, main must know which program runs there. Windows has no foreground process group, and node-pty names only the shell. Main read the process list through PowerShell. That failed in two ways:

- On a slow PC, PowerShell did not start within the 3 s limit. The read then said "unknown", and the prompt passed the guard.
- Git Bash starts a program from a copy of itself that ends at once. The program's parent is gone, so a walk down the process tree stops at `bash`, and every prompt to an agent in Git Bash was refused.

## Decision

1. **The process list comes from `listProcesses`, a function Erfana adds to node-pty's `conpty` addon in its patch.** One read takes about 6 ms; PowerShell took about 600 ms on the same PC.
2. **PowerShell stays** as the fallback when the addon has no such function, with one warning in the log, and as the source for the Claude Code status, which needs command lines and start times.
3. **When the tree shows only a shell of the Git Bash kind, the console's own process list is read too**, in one short-lived `utilityProcess` child per read (`console-list.process.ts`).
4. **A program on the console whose starter has ended counts as started by the shell.** A background job therefore reads as the program in front ([owner-accepted risk](../security.md#prompts-to-the-terminal-530)).
5. **A failed console read leaves what the tree shows, normally the shell**, so a prompt is refused. The failure itself never turns the answer into "unknown", which would pass.
6. **A child that is older than its parent, or whose start time this user may not read, is not counted as its child** (`cutReusedParents`). Windows keeps the parent pid of a process after the parent has ended, and gives that pid to new processes. On a test machine a shell got the pid of the ended session starter, so `csrss` and `winlogon` looked like its programs: the answer was "unknown", which passes, and Restart asked about programs that were not there. The list therefore holds the start times too. The price: after the clock is put back, a program can look older than its shell ([Security](../security.md#prompts-to-the-terminal-530)).

## Consequences

- The patch is no longer only a set of upstream fixes. `listProcesses`, the forced source build and their tests must survive every node-pty upgrade.
- `Windows checks` proves the function only in its `terminal` part, the one that compiles the patch.
- A console read costs one process start. It happens at most once per 10 s for the display, twice for a prompt with Enter, and once for a restart.

## Alternatives considered

- **An addon of our own.** It needs its own build target, packing rules and licence review for about 35 lines of C++. The function shares no state with node-pty, so it can still move later.
- **node-pty's own console-list helper.** It uses `child_process.fork`, which cannot run with the `RunAsNode` fuse off (#296).
- **A worker thread for the console read.** A process has one console, and a thread shares it with the app.
- **One long-lived child.** More life-cycle code for a read that is rare.
- **Ask Git Bash itself.** Its `/proc` gives `-1` for the foreground group.

## References

- `src/main/services/process/nativeProcessList.ts`, `src/main/services/process/consoleProcessList.ts`, `src/main/services/process/console-list.process.ts`
- `src/main/services/terminalForegroundRead.ts`, `src/main/services/terminalProcessTree.ts`
- `patches/node-pty+1.1.0.patch`, `scripts/node-pty-patch.test.mjs`
