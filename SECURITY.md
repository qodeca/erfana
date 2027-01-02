<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Security policy

Erfana is an Electron desktop application (GPL-3.0-only). It runs an integrated terminal (PTY), reads and writes the user's project files, can download and verify local Whisper binaries, and ships a release-artifact trust chain. We take security reports seriously.

## Reporting a vulnerability

Please report security issues **privately** — do not open a public issue, pull request, or discussion for an unfixed vulnerability.

- **Preferred:** use GitHub's [private vulnerability reporting](https://github.com/qodeca/erfana/security/advisories/new) (the "Report a vulnerability" button under the repository's **Security** tab). This keeps the report confidential between you and the maintainers until a fix ships.
- **If private reporting is unavailable to you:** open a minimal public issue with **no exploit details** — just ask the maintainers to open a private channel — and we will follow up.

Please include: the affected component or file(s), the Erfana version (shown in the window title as `ERFANA v<version>`; on macOS also under **Erfana → About Erfana**), your OS, reproduction steps or a proof of concept, the impact, and any suggested remediation. We aim to acknowledge a report within a few business days and will credit reporters who wish to be named once a fix is released.

## Scope

In scope:

- The Electron **main process** services (`src/main/`) — file, terminal/PTY, project, settings, git-status, watcher, screenshot, camera, transcription, and import services.
- The **HTML preview** (`PreviewViewService`, `src/main/services/preview/` including HTML Preview comments, and `src/main/ipc/preview/`) — it runs untrusted third-party HTML in a sealed `WebContentsView`, owns the per-host network allowlist, and writes comments into the user's `.html` files. Threat model in [`docs/security.md`](docs/security.md#html-preview).
- The **preload** context bridge (`src/preload/`) and the **IPC** layer (`src/shared/ipc/`, `src/main/ipc/`) — sender validation, schema validation, and channel exposure.
- The **renderer** (`src/renderer/`) — CSP, sandboxing, and any HTML/markdown rendering surface.
- The **local Whisper trust chain**: minisign dual-key manifest verification, artifact SHA-256 pinning, per-spawn TOCTOU re-hash, the `secureDownloader` hostname allowlist, and argv hardening (`validateAudioPath`).
- The **release pipeline**: signed tags, GitHub Actions workflows, and the minisign-signed `SHA256SUMS` release-artifact trust chain (see [`docs/build/release.md`](docs/build/release.md) and [`docs/security.md`](docs/security.md)).

Out of scope:

- The Anthropic Claude API and the `claude` CLI run inside the integrated terminal (report Claude issues to Anthropic at `security@anthropic.com`).
- A user's local environment configuration (OS, shell, installed binaries) and third-party tools invoked from the terminal.
- Vulnerabilities solely in upstream dependencies with no Erfana-specific exposure — report those upstream, though we appreciate a heads-up.

## What is not a vulnerability here

These are designed behaviour, and a report that names only one of them is closed as such:

- The integrated terminal runs the user's own shell with the user's own rights. What a command or a
  coding agent started there can do is not an Erfana vulnerability.
- Erfana reads and writes any file inside the project folder the user opened.
- The context meter reads Claude Code transcripts under `~/.claude`, read-only.

## What Erfana promises

The surfaces listed under **Scope** are the ones Erfana will not weaken: the renderer sandbox and
context isolation, IPC sender and schema validation, the sealed HTML preview and its per-host
allowlist, and the Whisper and release-artifact trust chains. A change that weakens one of them is
a security bug even when nothing is exploitable yet.

If a private report gets no answer within a week, contact the repository owner,
[qodeca](https://github.com/qodeca), to ask for a reply. This is an escalation of last resort, not a
second way to report: the report itself still goes through private vulnerability reporting.

## Security documentation

For Electron fuses and ASAR integrity, sandboxing, context isolation, CSP configuration, IPC sender gating, path confinement, and audit history (including the advisories open at the latest release), see **[docs/security.md](docs/security.md)**.

## Release verification

Every release on or after `v0.9.5` ships signed artifacts. The Linux packages have no signature of their own: the signed `SHA256SUMS` covers them. End users should verify downloads before installing — see [`README.md` § Release verification](README.md#release-verification) and [`docs/security.md`](docs/security.md).

## Packaging scope of releases before the #43 fix (audited)

Until the [#43](https://github.com/qodeca/erfana/issues/43) packaging-allowlist fix, `electron-builder.yml`'s `files:` list was negation-only, so the packager copied the **entire repository root** into `Contents/Resources/app/`. Published releases were audited to bound the exposure:

- **Audited:** the published `v0.16.3` macOS artifact (`erfana-0.16.3-arm64.dmg`), by mounting it and inspecting `Contents/Resources/app`. Date: 2026-08-09.
- **What shipped:** tracked development directories and files — `e2e/`, `specs/`, `scripts/`, `patches/`, `build/`, `.claude/{agents,settings.json,skills}`, `.erfana/`, `eslint.config.mjs`, `playwright.config.ts` and similar (18 top-level entries under `app/`). This is bloat and non-runtime **source disclosure** of already-public GPL code.
- **What did NOT ship:** no credential- or key-shaped files (`.env`, `.env.*`, `.npmrc`, `*.pem`, `*.key`, `id_*`, `*.local.json`) anywhere in the bundle, including inside `node_modules`; no secret-shaped values in the shipped config files (`.mcp.json`, `.claude/settings.json`, `.erfana/settings.json`); and **no untracked, machine-local content** — the gitignored `.claude/settings.local.json` was absent, confirming releases are built from a clean `actions/checkout` where only tracked paths exist.

**Conclusion:** the impact on published releases is source disclosure and bundle bloat of already-public code, not confidentiality loss. The confidentiality half of the defect (untracked, mode-`0700` local directories losing their permissions inside the bundle) only reproduces on **local** developer builds, never on a CI-built release. No advisory is warranted; the fix removes the disclosure and bloat going forward.

## Supported versions

Erfana is at a `0.x` stage. Only the latest released version receives security fixes.
