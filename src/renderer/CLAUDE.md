# Renderer

Rules for `src/renderer/` that the code does not show. Paths below start at `src/renderer/src/`.

## Panels and tabs

- Open a file with `openFileInPanel()` and get an id with `getFilePanelId()` (the tab a click opens) or
  `getSourcePanelId()` (the source tab), all in `utils/openFileInPanel.ts`. Never build an `editor-…`,
  `markdown-…`, `image-…` or `preview-…` id by hand. Lint catches only the `` `editor-${sanitizeFilePath(…)}` `` form.
- Never read a path back out of a panel id: long ids are shortened to a head and a digest.
- `utils/fileKinds.ts` decides which tab a file type opens in. `editor` is the source code tab
  (`SourceCodePanel`), the only place that edits a file. A type with a preview opens without a source view
  and has an "Open as source" button (`openAsSource()`).
- dockview keeps every opened panel mounted. A `window` or `document` listener, a panel shortcut or a
  "current file" singleton therefore needs an active-panel gate: `useDockviewValue(api, DOCKVIEW_PANEL_ACTIVE)`,
  passed to `useKeyboardShortcuts` as `enabled`. Without it one ⌘W closed every tab and one ⌘S saved every
  buffer. See [docs/keyboard-shortcuts.md](../../docs/keyboard-shortcuts.md).
- Wrap the content of a new panel in `<PanelErrorBoundary componentName="…">` with a `key` for what scopes
  the content, such as `key={projectPath ?? 'none'}` (example: `components/Panels/ProjectPanel.tsx`). Without
  the key, a panel that failed in project A still shows the error in project B.
  See [docs/ui-components.md](../../docs/ui-components.md#error-containment).

## Talking to main

- Copy and paste through `textClipboard` (`services/textClipboard.ts`), never `navigator.clipboard` or the
  bridge. It owns the retry and the error toast.
- Send a prompt to a terminal only with `terminal:sendPrompt`. Never write its Enter from here.
- Send ids, not facts: a `terminalId`, never a process id, shell or environment.
- Before you add or change a call to main, read `.claude/rules/ipc-and-security.md`.

## Platform and paths

- Detect the platform with `isMacOS()` and `isWindows()` from `utils/platform.ts`. `process.platform` is
  `undefined` in the sandbox, and `navigator.platform` is not used.
- Main sends native separators, so a path can contain `\`. Use the helpers in `utils/fileUtils.ts`
  (`getBasename`, `getDirname`, `getDisplayRelativePath`, `isPathInside`, `isStrictDescendant`,
  `stablePathDigest`). Lint catches only `.split('/').pop()` and `x.endsWith('/') ? x : x + '/'`; a
  `lastIndexOf('/')`, a bare `.split('/')` or a manual join passes lint and is still wrong.
- These helpers are for display and parsing. Main does the real confinement.
- `pathsEqual` ignores case only on Windows, but a Mac disk also ignores case and Unicode form. To match a
  row, take an exact `pathsEqual` match first and `revealPathsEqual`
  (`components/ProjectTree/revealActiveFile.ts`) only as the fallback.

## Autosave never loses a keystroke

- Every save goes through the save add-on (`src/shared/freshness/saveAddOn.ts`, wired by `useFileWatcher`).
  Main compares the file with the stamp the tab last read, right before the rename. The tab adopts the stamp of
  what was written, so its own save is silent and an outside write is noticed. Do not add echo guards.
  `useSourceDocument` checks the Monaco buffer again after every write.
- A new panel that saves by itself must call `shouldAutosave` (`components/Panels/autosaveGate.ts`) from its
  autosave callback. It refuses while the file changed on disk, is deleted, is too large, binary or unreadable.
- While the unsaved-changes question is open, hold autosave with `editorSaveRegistry.holdAutosave`. It
  counts the holds, and "Don't save" must not be overtaken by a write.
- A project switch or close goes through `prepareProjectTransition` (`components/ProjectTree/switchHelpers.ts`):
  hold all tabs, save the changed ones, ask only about the rest. A cancelled switch releases the hold; a
  completed one keeps it until the tabs unmount.
- See [docs/file-watching/README.md](../../docs/file-watching/README.md).

## Design-system values

`docs/design-system/` copies values from here: `styles/design-tokens.css`, the fonts, `styles/hostName.css`,
`PreviewChromeBand.css`, `PreviewNavControls.css`, `utils/iconRegistry.tsx` and the terminal colours in
`useXtermSession.ts`. After a change to one of them run `npm run design` and commit the result.
