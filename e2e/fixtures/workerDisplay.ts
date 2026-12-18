// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One X display per Playwright worker in the Linux container (`e2e/docker/run-under-xvfb.sh`).
 *
 * Only one window on an X display holds the keyboard, so apps of different workers on one shared display took OS
 * focus from each other – and the menu layer rightly closes its menu when its window loses focus. The container
 * starts a display per worker and lists them in {@link E2E_DISPLAYS_ENV}; `playwright.config.ts`, which every
 * worker loads first, points the worker's own `DISPLAY` at its display ({@link adoptWorkerDisplay}), so every app it
 * launches – through the fixtures or with a spread of `process.env` – runs there. Dependency-free: the config
 * imports it.
 */

/** The X displays the container started, one per worker, in worker order (`:99,:100,…`). */
export const E2E_DISPLAYS_ENV = 'ERFANA_E2E_DISPLAYS'

/**
 * The X display of the worker whose environment is `env`, or `null` where the container started none (macOS,
 * Windows, a plain `xvfb-run`): the worker keeps its `DISPLAY`.
 *
 * @param env - A worker's environment (`process.env`); Playwright sets `TEST_PARALLEL_INDEX` in each worker
 * @returns e.g. `:100` for the worker with parallel index 1, or `null`
 */
export function workerDisplay(env: NodeJS.ProcessEnv): string | null {
  const displays = (env[E2E_DISPLAYS_ENV] ?? '').split(',').filter((display) => /^:\d+(\.\d+)?$/.test(display))
  const index = Number(env.TEST_PARALLEL_INDEX)
  // The runner process itself has no parallel index: it launches no app.
  if (displays.length === 0 || env.TEST_PARALLEL_INDEX === undefined || !Number.isInteger(index) || index < 0) return null
  // Playwright numbers a run's live workers 0..workers-1; a replacement worker takes its slot's index.
  return displays[index % displays.length]
}

/** Point this worker's `DISPLAY` at its own display, where it has one. */
export function adoptWorkerDisplay(env: NodeJS.ProcessEnv = process.env): void {
  const display = workerDisplay(env)
  if (display !== null) env.DISPLAY = display
}

/** Whether this worker has an X display of its own, so no other worker's app can take its app's focus. */
export function displayPerWorker(env: NodeJS.ProcessEnv = process.env): boolean {
  return workerDisplay(env) !== null
}
