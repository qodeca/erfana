// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.

/**
 * `true` only in an e2e build (`electron-vite build --mode e2e`), `false` in
 * every other build; inlined by `define` in electron.vite.config.ts and the
 * vitest main projects. Read it only in `src/main/testHooks/loadTestHooks.ts`.
 */
declare const __ERFANA_TEST_HOOKS__: boolean

/**
 * `--color-accent-primary` as `#rrggbb`, resolved from the renderer's
 * `design-tokens.css` at build time (`electron.vite.design-tokens.ts`, inlined
 * by `define` in electron.vite.config.ts and the vitest main projects). Read
 * it only in `src/main/services/browser/capture/accentColour.ts`.
 */
declare const __ERFANA_ACCENT_PRIMARY__: string

/**
 * The Select mode outline's colours (issue #507; ADR 0007 decision 6):
 * `--color-brand-violet-active` as `#rrggbb` (the line) and
 * `--color-brand-violet-muted` as `#aarrggbb` (the translucent fill),
 * resolved and inlined like `__ERFANA_ACCENT_PRIMARY__`. Read them only in
 * `src/main/services/browser/pick/pickOutlineColours.ts`.
 */
declare const __ERFANA_OUTLINE_LINE__: string
declare const __ERFANA_OUTLINE_FILL__: string

/**
 * The ink of Select mode's "…" bubble over a browser page (owner decisions
 * 2026-12-16): `--color-brand-black` as `#rrggbb`, resolved and inlined like
 * the outline's colours. Read it only in
 * `src/main/services/browser/pick/pickOutlineColours.ts`.
 */
declare const __ERFANA_BUBBLE_INK__: string

/**
 * The engine identity record (engine plan S3): `{ engine: 'own' | 'stock', tag,
 * sha256, electronVersion, reason }`, computed at build time by
 * `scripts/lib/engine-build.mjs` and inlined by `define` in electron.vite.config.ts
 * (a stock record in the vitest main projects). Read it only in
 * `src/main/services/engine/engineIdentity.ts`.
 */
declare const __ERFANA_ENGINE_BUILD__: unknown
