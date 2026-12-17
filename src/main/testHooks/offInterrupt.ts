// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Every test hook runs off the inspector interrupt (#547). Test builds only –
 * reached through `./index`.
 *
 * `app.evaluate` reaches main through the Node inspector, and Node runs an
 * inspector command as a V8 interrupt: in the middle of whatever JavaScript
 * main is running. A hook whose app code sets or clears a timer – moving
 * `mainClock`, a click that starts an input guard – re-arms the clock's one
 * Node timer there. When the interrupt lands inside Node's `listOnTimeout`,
 * between its `_onTimeout` check and the call, clearing that very timer nulls
 * `_onTimeout` and Node throws `timer._onTimeout is not a function`. Uncaught
 * in main, that opens Electron's error dialog and main stops answering (#542,
 * Linux CI run 49363679608).
 *
 * So the registry hands out each hook with every method wrapped by
 * {@link offInterrupt}: the call returns a promise at once and the hook body
 * runs on a later turn of the event loop, never inside the interrupted one.
 */

/**
 * Resolves on a later turn of the event loop, from the check phase.
 * `setImmediate`, not `setTimeout`: scheduling it does not touch the timer
 * lists the interrupt may have landed in.
 */
export function nextMacrotask(): Promise<void> {
  return new Promise(resolve => setImmediate(resolve))
}

/** `T` with every method returning a promise of what it returned (or resolved to). */
export type OffInterrupt<T> = {
  readonly [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never
}

/**
 * A frozen copy of `hook` whose methods each wait for {@link nextMacrotask}
 * before calling the original (with `hook` as `this`). A throw or rejection
 * of the original rejects the returned promise.
 *
 * @throws TypeError when an own enumerable member of `hook` is not a
 *   function – a hook is only methods, so a value would bypass the deferral.
 */
export function offInterrupt<T extends object>(hook: T): OffInterrupt<T> {
  const deferred: Record<string, (...args: unknown[]) => Promise<unknown>> = {}
  for (const [name, member] of Object.entries(hook)) {
    if (typeof member !== 'function') {
      throw new TypeError(`Test hook member "${name}" is not a function`)
    }
    const method = member as (...args: unknown[]) => unknown
    deferred[name] = async (...args) => {
      await nextMacrotask()
      return method.apply(hook, args)
    }
  }
  return Object.freeze(deferred) as unknown as OffInterrupt<T>
}
