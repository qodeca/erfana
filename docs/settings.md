<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Settings overlay – implementation notes

User controls, defaults and project options are in the [settings reference](./user-guide/reference/settings.md).

## Focus management

`SettingsOverlay.tsx` remembers the previously focused element when it opens and focuses the close button after the overlay renders (unless a section was asked for, which then focuses its own heading). It registers with the overlay stack (`useOverlayStackEntry`), whose capture-phase document listener closes Settings on Escape only while it is the topmost overlay. It restores the earlier focus when it closes. This keeps keyboard users at their original place after inspecting settings.

## Credential and local model storage

**API key security**: Keys are encrypted with Electron `safeStorage` and written as key files in `~/.erfana/`. The global settings JSON only stores a boolean `openaiApiKeyStored` flag, never the key itself. There is no plaintext fallback: when `safeStorage` cannot encrypt (for example Linux without a keyring, which falls back to `basic_text`; Erfana sees that from the encrypted data, because the backend's name can be wrong – [why](./build/linux.md#traps)), `ApiKeyService.storeKey` throws `ApiKeyEncryptionUnavailableError`, nothing is written, and Settings shows the reason under the key field.

**Local backend** (macOS universal + Windows x64): When the backend is set to `local`, transcription runs entirely offline via whisper.cpp child process. The binary and model files are stored in the Electron `userData` directory. Binary and model downloads run through the Phase 4 trust chain: a minisign-signed manifest (dual-pubkey), a SHA-256 pin in `whisper-assets.ts`, a pre-spawn TOCTOU re-hash, and a monotonic `lastSeenRevision` downgrade block. Download progress is shown in Settings. Windows ARM64 shows a disabled **Local (macOS / Windows x64 only – ARM64 not supported)** option (upstream whisper.cpp has no ARM64 Windows binary). A download in progress can be stopped with the **Cancel** button in Settings. See [Whisper trust chain](./windows/whisper-trust-chain.md) for the full trust model.

## Remote-host approval storage

**Approved remote hosts are per-project, not global.** When a previewed page requests a remote host, you approve it once and its origin is written to a versioned `htmlPreview.allowlist` in that project's `.erfana/settings.json`. The `origins` list is the truth; `hosts` is a copy kept for older builds. The list is **one-way** (approve-only, no un-approve UI), capped at 200 entries, and gated by `isApprovableHost`. It is deliberately stored **separately** from `ProjectSettingsSchema` (which reads it as `z.unknown().optional()`) so a malformed host entry can never block the project from loading. See [HTML preview](./html-preview/README.md) and the [security threat model](./security.md) for the full model.

## Storage

Settings persist to `~/.erfana/settings.json` via GlobalSettingsService. The file is read once, in `initialize()` at app start, and cached; every `setSetting` validates the whole cached object and writes it back in full, so a hand edit made while Erfana runs is overwritten by the next save.

**Parse strictness.** A global file that is not valid JSON, or that fails `GlobalSettingsSchema`, is treated as corrupt: it is copied to `settings.json.bak` and **every** setting is reset to its default. A project's `.erfana/settings.json` is read by `ProjectSettingsService` on every project open, and any failure there blocks the project from opening. Six blocks are therefore parsed leniently so that a mistake in them can do neither (a seventh, `terminal`, was removed with its setting in #440 – see [Removed settings](#removed-settings)):

- `htmlPreview` in the project file – `z.unknown()`, parsed separately by `PreviewAllowlistStore` (see [Remote-host approval storage](#remote-host-approval-storage)).
- `projectTree` in the global file (#453) – `ProjectTreeSettingsSchema`: a non-boolean `followActiveTab` becomes `true`, and a malformed section becomes `{ followActiveTab: true }`.
- `comments` in the global file (comments in HTML preview) – `CommentIdentitySettingsSchema`: the reviewer's `authorName` (at most 100 characters) and `authorEmail` (at most 254) and `identityNoticeSeen`; a value over its cap, of the wrong type or with a control or invisible character (the writer's own rule, `src/shared/htmlComments/identity.ts`) reads as unset, and a malformed section becomes `{ identityNoticeSeen: false }`. A **write** through `setSetting` is checked strictly instead (`CommentIdentityWriteSchema`): such a value is refused with `GLOBAL_SETTINGS_VALIDATION_FAILED` and a message naming the field, rather than silently saved as unset. App-level only, so a cloned project cannot preset who you are; main reads it at every Save.
- `files` in **both** files (#211) – the shared `FilesSettingsSchema` (`src/shared/ipc/files-exclude-schema.ts`): a non-array list becomes `[]`, a non-string entry becomes `''` (kept, so a rejection index still points at the user's line), and a malformed section becomes `{ exclude: [] }`. Entry rules (normalisation, caps, rejected shapes) are applied afterwards by `validateExcludeEntries` in `src/main/utils/excludeMatcher.ts`, per source.
- `markdownPreview` in the global file – `fullWidth` (default off) and `comments.enabled` (default on). Read them through `isMarkdownPreviewFullWidth` and `isMarkdownPreviewCommentsEnabled`, which supply the defaults.
- `terminalPanel` in the global file – `fontSize`, one of 10, 11, 12, 13, 14, 16, 18, 20 or 24 (default 12), read through `terminalFontSize`. It is a new key, not the removed `terminal`.

## Exclude list (`files.exclude`)

Added in #211. `ProjectSettingsService` resolves the list on every project open: the global entries first (through a provider that `src/main/ipc/file-handlers.ts` wires to `globalSettingsService.getSetting('files').exclude`), then the project's, each source validated on its own and the accepted entries de-duplicated. The project list only adds; there is no `replace` mode. The result carries `excludePatterns` and `excludeRejections` (`{ source, index, reason }`, never the entry text). `ProjectService` logs the rejections and builds one `ProjectPathFilter` for the tree walk and the directory watcher. Syntax and limits for users: [settings reference § Excluded folders](./user-guide/reference/settings.md#excluded-folders); how it reaches the watcher: [File watching § Watched files](./file-watching/README.md#watched-files).

## Removed settings

A key that the schema no longer knows is **stripped**, never rejected: `GlobalSettingsSchema` is a plain `z.object` (not `.strict()`), so a file written by an older version still loads with every other value kept, and the key leaves the file at the next save. Keep it that way – a rejected file trips the corruption reset above.

- `terminal.screenReaderMode` (the whole `terminal` section) – removed 2026-11-05 – screen-reader support dropped (#440). The terminal now runs with xterm's default, screen-reader mode off, and the `terminal:getScreenReaderSupport` channel went with it. Pinned by `GlobalSettingsService.upgrade.test.ts` and `global-settings-schema.test.ts`.

## Follow the active tab (`projectTree.followActiveTab`)

Added in #453, default on, global only (not under `files`, so a cloned project cannot decide whether your tree moves). `sections/ProjectTreeSection.tsx` sits right after Editor; `sections/EditorSection.tsx` was moved out of `SettingsOverlay.tsx` with it, for the max-lines ratchet. The tree reads the value live through `useRevealActiveFile` (`components/ProjectTree/`), which follows `useActiveTabFilePath` and applies the folder rules in `revealActiveFile.ts`. The mark is decided by the [Active file in the tree](./design-system/system/components/tree-active-file/index.html) card; the design note is [453-follow-active-tab.md](./designs/project-tree/453-follow-active-tab.md).

## Full width and terminal text size

- **`markdownPreview.fullWidth`** – `usePreviewWidth` (`components/Editor/fileTab/hooks/`) follows the setting in every Markdown preview until the toolbar button sets one tab apart. That choice lives in the tab and is never saved.
- **`terminalPanel.fontSize`** – `useTerminalFontSize` (`components/Panels/TerminalPanel/hooks/`) applies it to the running terminal at once, and `useTerminalResize` then fits the rows and columns again. The control is in `sections/TerminalSection.tsx`, between Project tree and Git status.

## Import tools section (#250)

`sections/ImportToolsSection.tsx` lists PDF and images as built in and Office documents by LibreOffice state (`found`, `missing`, `unsafe`), with a per-platform install hint (Homebrew command with a copy button on macOS, a **Download LibreOffice** button that opens `DOCUMENT_IMPORT.LIBREOFFICE_DOWNLOAD_URL` through `shell:openExternal` on Windows, the package name elsewhere). Opening the section reads the cached result from startup detection; **Check again** calls `import:toolStatus` with a recheck, which `ImportToolStatusService` throttles to one probe per `DOCUMENT_IMPORT.TOOL_RECHECK_MIN_INTERVAL_MS` (3 s). The import refusal's **Open import tools** button calls `openSettings({ section: 'import-tools' })`, which scrolls to the section and focuses its heading. Detection itself is `DependencyDetector` (see [glossary](./glossary.md#services)); the "unsafe" wording comes from `untrustedToolMessage` in `src/shared/errors.ts`, the same text a refused conversion uses.

## Implementation

**Location**: `src/renderer/src/components/Settings/SettingsOverlay.tsx`
**State**: `useSettingsStore` (open/close), `useGlobalSettingsStore` (values)
**Schema**: `src/shared/ipc/global-settings-schema.ts`

---

See: [Logging](./logging.md) | [File watching](./file-watching/README.md) | [UI components](./ui-components.md)
