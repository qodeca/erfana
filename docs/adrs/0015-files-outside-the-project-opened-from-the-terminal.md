# ADR 0015: A file outside the project opens from the terminal, one file at a time

- **Status**: accepted (owner decision, 2026-12-25; decisions 3–5, 7 and 8 narrowed after an architecture review, 2026-12-26)
- **Date**: 2026-12-26
- **Deciders**: Marcin Obel (owner)
- **Related**: [Security § Path confinement in main](../security.md#path-confinement-in-main) · [IPC patterns § Path checks in the main process](../ipc-patterns.md#path-checks-in-the-main-process) · [ADR 0013](./0013-one-freshness-capability.md) (the watch layer) · [Technical debt F19](../technical-debt.md)

## Context

Main confines every path the renderer sends to the open project. Command-line agents print paths outside it all the time: a settings file in the home folder, a note in `/tmp`, a file of a neighbouring project. A click on such a path did nothing, so the user had to open another program to read what the agent had just named.

Letting those files in makes a hole in the confinement that every read, write and watch relies on. The first version kept one list of real paths. An architecture review (2026-12-26) found that it let in more than the user had opened: once `~/.zshrc` was opened from the terminal, a link `notes.md -> ~/.zshrc` inside any project opened later could read, watch and overwrite it, because only the final real path was compared.

## Decision

**A click on a path in the terminal may open a file outside the project. It opens like a project file: it can be edited, saves go to the original, and it is followed on disk. Erfana warns once per session.** That is the owner's decision; the rules below keep it as narrow as it was meant.

1. **Main asks.** The first file outside the project shows a native warning, with Cancel as the default. After one "Open" there is no further question in that session; a Cancel is not remembered. A **session is one window process**: each Erfana window runs in its own process, and the answer ends with it. The renderer cannot give the answer. When the clicked name is a link, the warning also shows the real file, and each later opening through a link says in a message where the changes go.
2. **Per file, never per folder.** Opening a file opens nothing next to it and does not let its folder be listed.
3. **A grant is a pair**: the path the user opened, and the real path it led to at that moment. The real path may also be used by its own name. Any other name that leads to the same file is refused, and so is the opened name once it leads somewhere else. A link the user clicked and accepted works; a link nobody clicked does not.
4. **A grant lives as long as the project session.** It carries the project session's generation, which changes on every open, switch, close and window reload. The tabs of the old project close at the same moments, so no open tab outlives its grant; opening the project that is already open changes nothing. Only the answer to the question outlives the project. An answer given after the project changed grants nothing.
5. **A channel must opt in** with `outside: 'opened'` on its path. These do: `file:readFile`, `file:readImage`, `file-watch:subscribe`, `file-watch:probe`, `file-watch:readText` and `file-watch:writeText`, which the editor saves through; it refuses such a file when the request does not name the project generation. A watch subscription carries the same opt-in, set only by the `file-watch:subscribe` handler, so in-process owners (the HTML preview, comments) never follow such a file. The watch layer follows real paths, so there the followed path must be the opened real file itself.
6. **Everything else stays closed**: delete, rename, move, copy, create, folder listing, comments and the HTML preview.
7. **System folders are refused without a question**, by whole folder names (`src/main/utils/systemPathBlock.ts`). Files of the open project are never refused by this rule. Places where users keep files stay open although a system folder holds them, such as the temporary folders below `/var`.
8. **Windows network paths outside the project are refused before the disk is asked** (`\\server\share`, `//server/share`, `\\?\UNC\…`, `\\.\…`), on `file:validatePath` and `file:useFromTerminal`. The terminal checks printed paths before any click, and asking about such a path would send the user's Windows credentials to a server that a program's output names. A project that itself lies on a share keeps its links.

All grant rules are in one class, `OutsideFiles` (`src/main/services/outsideFiles.ts`).

## Consequences

- An outside file behaves like a project file in the editor and the image viewer, autosave included. The user's own warning is the only gate: after it, each later click opens without a question.
- After a project switch the user clicks the path again. That is one click, with no question.
- A new channel gets no outside access by accident; adding `outside: 'opened'` is a visible line in a review.
- **Left-over risk – a swapped parent folder.** Between the check and the read or write, another program can replace a parent folder with a link and redirect the access. This is the known gap [F19](../technical-debt.md) of every confined write. It now also covers outside folders, among them `/private/tmp`, where other users of the computer can create files. Closing it needs a rework of the confinement layer.
- **Left-over risk – links and mapped drives on Windows.** The network rule looks at the spelling only. A local link or a mapped drive that leads to a share is followed.
- **Left-over risk – the renderer names the file.** After the first "Open", code running in the renderer could ask for any file outside the system folders. The process sandbox, the content security policy and the sender gate are what stands before that.

## Alternatives considered

- **Read-only outside files.** Safer, but the typical file is a settings or notes file the user wants to change, and a tab that looks the same and does not save is a trap. Rejected.
- **Copy the file into the project.** The user would edit a copy while the program keeps reading the original. Rejected.
- **A question for every file.** Agents print many paths; a question that always appears is clicked away unread. Rejected for one per session.
- **Open the file's whole folder.** One click on a file in the home folder would open the home folder. Rejected.
- **Compare the real path only** – the first version. Rejected after the review above: it turns a grant for a file into a grant for every link to it.
- **Keep grants for the whole process.** A project opened later would inherit access its user never gave in it. Rejected.

## References

- `src/main/services/outsideFiles.ts`, `src/main/ipc/outside-file-handlers.ts`, `src/main/ipc/validate-path-handler.ts`
- `src/main/ipc/confinement/resolveConfinedPath.ts` (`outside`, `network`), `src/main/services/watcher/armWatch.ts`
- `src/main/utils/systemPathBlock.ts`
