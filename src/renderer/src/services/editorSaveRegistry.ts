// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Save an editor tab by its panel id (issue #124, part 3 §3.6).
 *
 * Saving lives inside `SourceCodePanel.handleSave`, which reads the Monaco
 * buffer and runs the autosave guards (#124 autosave work). Nothing outside the
 * panel could reach it, but the preview move coordinator must save ANOTHER
 * tab's buffer when the user answers "Save" in the unsaved-changes prompt. Each
 * mounted editor therefore registers two functions here under its panel id –
 * through {@link useEditorSaveRegistration} – and the coordinator calls them by
 * id. The save itself is the panel's own `handleSave`, so every guard it runs
 * (echo detection, the post-save dirty re-check) applies unchanged.
 *
 * The coordinator also HOLDS a dirty tab's autosave while it asks, so "Don't
 * save" is not overtaken by the 2 s autosave writing the edits anyway.
 *
 * FAIL-SAFE BY DESIGN. An id with no entry saves nothing and answers `false`,
 * and so does a save that throws: the coordinator reads `false` as "the save
 * failed" and abandons the move, so the edits stay in their tab. Answering
 * `true` for a tab that could not be reached would let the coordinator close
 * it and drop the edits.
 *
 * A project switch or close uses the same registry to save every dirty tab
 * first: {@link editorSaveRegistry.holdAll} stops the autosave timers and
 * {@link editorSaveRegistry.flushAll} writes the dirty buffers, so only what
 * cannot be saved reaches the "discard?" prompt and no timer fires into the
 * project being left.
 *
 * @module editorSaveRegistry
 * @see docs/designs/html-preview/multi-page/design-issue-124-part3.md §3.6 "Saving an editor tab by its id"
 */
import { useProjectStore } from '../stores/useProjectStore'

/**
 * What became of a {@link EditorSaveEntry.saveIfUnchanged}: `saved` – on disk;
 * `blocked` – not written, and the tab's notice asks the user what to do (the
 * file changed or was deleted on disk, or the tab cannot show it); `failed` –
 * the write failed.
 */
export type SaveIfUnchangedResult = 'saved' | 'blocked' | 'failed'

/** What one mounted editor tab offers the registry. */
export interface EditorSaveEntry {
  /**
   * Write the tab's buffer to disk.
   *
   * @returns `true` when the write succeeded, `false` when it did not
   */
  save(): Promise<boolean>
  /**
   * Write the tab's buffer under the rules of an autosave: only while the file
   * is still the version the tab read, and never for a deleted file. For a save
   * the user did not ask for by name. Optional: a tab without it cannot be
   * saved this way.
   *
   * @returns What became of it; no toast is shown
   */
  saveIfUnchanged?(): Promise<SaveIfUnchangedResult>
  /**
   * Whether the tab is in its "changed on disk" conflict state, where a save
   * would overwrite a newer file and must not be offered.
   *
   * @returns `true` while the conflict notice is showing
   */
  hasConflict(): boolean
  /**
   * Pause the tab's autosave: cancel its pending timers, so a write the user
   * has not agreed to cannot land while the unsaved-changes prompt is open.
   *
   * @returns A release that re-arms the autosave debounce, so no edit is left
   *   unsaved once the prompt ends without closing the tab
   */
  holdAutosave(): () => void
  /**
   * Resolve once a save already in flight has finished, or at once when none
   * is. Optional: a tab without it is assumed to have nothing in flight.
   *
   * @returns A promise that never rejects
   */
  whenSaveSettled?(): Promise<void>
  /**
   * Compare the tab with its file on disk now: a tab without edits takes a
   * newer text, a tab with edits goes into its "changed on disk" conflict.
   * Optional: a tab without it hears of a change from its watch alone.
   */
  checkDisk?(): void
}

/** Options for {@link editorSaveRegistry.flushAll}. */
export interface FlushAllOptions {
  /**
   * How long one tab may take before it is counted as failed, so a save that
   * never answers cannot hold up a project switch. Default {@link FLUSH_TAB_TIMEOUT_MS}.
   */
  timeoutMs?: number
  /**
   * Never write over a newer file or bring a deleted one back: a tab in its
   * "changed on disk" conflict state is left alone, and any other tab is saved
   * with `saveIfUnchanged`, so a change on disk the tab has not heard of yet
   * is found by the write itself (#718). Both are reported in `conflicted`.
   */
  skipConflicts?: boolean
}

/** Default per-tab deadline of {@link editorSaveRegistry.flushAll} */
export const FLUSH_TAB_TIMEOUT_MS = 10_000

type FlushOutcome = 'saved' | 'failed' | 'conflicted'

/** What {@link editorSaveRegistry.flushAll} did, as panel ids. */
export interface FlushAllResult {
  /** Dirty tabs whose write succeeded */
  saved: string[]
  /** Dirty tabs whose write failed, or that nothing registered could reach */
  failed: string[]
  /** Dirty tabs left unsaved because the file changed or was deleted on disk (only with `skipConflicts`) */
  conflicted: string[]
}

const entries = new Map<string, EditorSaveEntry>()

/**
 * One tab's outstanding autosave holds. Two moves can prompt about the same
 * dirty tab at once, so holds are counted: the entry is held on the first and
 * released only when the last one ends, or the first answer would re-arm
 * autosave while the other prompt is still open.
 */
interface HoldRecord {
  /** The entry that was held, so a re-registered tab is never released by an old handle */
  entry: EditorSaveEntry
  /** Handles not yet released */
  count: number
  /** The entry's own release, run when `count` returns to 0 */
  release: () => void
}

const holds = new Map<string, HoldRecord>()

/**
 * The editor save registry: register on mount, save or query by panel id.
 *
 * @example
 * ```ts
 * // In the editor panel (through useEditorSaveRegistration):
 * const unregister = editorSaveRegistry.register(panelId, { save, hasConflict, holdAutosave })
 *
 * // In the move coordinator:
 * if (!editorSaveRegistry.hasConflict(id) && (await editorSaveRegistry.save(id))) {
 *   // the buffer is on disk; the tab can close
 * }
 * ```
 */
export const editorSaveRegistry = {
  /**
   * Register a tab's save functions, replacing any earlier entry for the id.
   *
   * @param panelId - The editor tab's dockview panel id
   * @param entry - Its save and conflict functions
   * @returns An unregister function. It removes only THIS entry, so a late
   *   cleanup from an unmounted instance cannot remove the entry a remounted
   *   instance of the same tab has just registered.
   */
  register(panelId: string, entry: EditorSaveEntry): () => void {
    entries.set(panelId, entry)
    return () => {
      if (entries.get(panelId) === entry) entries.delete(panelId)
      // Drop the count with the entry: its outstanding handles then do nothing.
      if (holds.get(panelId)?.entry === entry) holds.delete(panelId)
    }
  },

  /**
   * Save the tab's buffer.
   *
   * @param panelId - The editor tab's dockview panel id
   * @returns `true` only when a registered tab reports a successful write;
   *   `false` when no tab is registered under the id or its save throws
   */
  async save(panelId: string): Promise<boolean> {
    const entry = entries.get(panelId)
    if (!entry) return false
    try {
      return (await entry.save()) === true
    } catch {
      // The panel logs its own write failures; a throw here only means "not
      // saved", which the caller turns into the toast and an abandoned move.
      return false
    }
  },

  /**
   * Save the tab's buffer under the rules of an autosave (see
   * `EditorSaveEntry.saveIfUnchanged`).
   *
   * @param panelId - The editor tab's dockview panel id
   * @returns The tab's answer; `failed` for an unknown id, a tab that cannot
   *   save this way, or a save that throws
   */
  async saveIfUnchanged(panelId: string): Promise<SaveIfUnchangedResult> {
    try {
      return (await entries.get(panelId)?.saveIfUnchanged?.()) ?? 'failed'
    } catch {
      // As in `save`: the panel logs its own write failures.
      return 'failed'
    }
  },

  /**
   * Resolve once a save of the tab that is already in flight has finished.
   *
   * @param panelId - The editor tab's dockview panel id
   * @returns A promise that never rejects; done at once for an unknown id
   */
  async whenSaveSettled(panelId: string): Promise<void> {
    try {
      await entries.get(panelId)?.whenSaveSettled?.()
    } catch {
      // Only a wait; the save itself reports its own outcome.
    }
  },

  /**
   * Whether the tab is in its "changed on disk" conflict state.
   *
   * @param panelId - The editor tab's dockview panel id
   * @returns `false` for an unknown id or a query that throws
   */
  hasConflict(panelId: string): boolean {
    try {
      return entries.get(panelId)?.hasConflict() === true
    } catch {
      return false
    }
  },

  /**
   * Pause the tab's autosave until the returned release is called.
   *
   * @param panelId - The editor tab's dockview panel id
   * @returns A release. Holds are counted per panel id: the entry is held on
   *   the first call and its release runs only when every handle has been
   *   released. Each handle is idempotent and never throws, and it calls
   *   through only while the same entry is still registered, so a tab that has
   *   closed never re-arms a timer that would write it. An unknown id or a hold
   *   that throws gives a release that does nothing.
   *
   * @example
   * ```ts
   * const release = editorSaveRegistry.holdAutosave('editor-b')
   * const answer = await prompt(request)
   * if (answer === 'cancel') release()
   * ```
   */
  holdAutosave(panelId: string): () => void {
    const entry = entries.get(panelId)
    if (!entry) return () => {}
    let hold = holds.get(panelId)
    // A record left by an entry that has since been replaced belongs to a tab
    // instance that no longer exists; the new entry starts uncounted.
    if (!hold || hold.entry !== entry) {
      let release: () => void
      try {
        release = entry.holdAutosave()
      } catch {
        return () => {}
      }
      hold = { entry, count: 0, release }
      holds.set(panelId, hold)
    }
    const record = hold
    record.count += 1
    let released = false
    return () => {
      if (released) return
      released = true
      // The record is gone or replaced once the entry unregistered (or a new
      // entry took the id), so a closed tab's timer is never re-armed.
      if (holds.get(panelId) !== record) return
      record.count -= 1
      if (record.count > 0) return
      holds.delete(panelId)
      if (entries.get(panelId) !== record.entry) return
      try {
        record.release()
      } catch {
        // A release that throws leaves the debounce unarmed; the next keystroke
        // or the panel's modified-state effect arms it again.
      }
    }
  },

  /**
   * Pause the autosave of every registered tab until the returned release is
   * called. One {@link editorSaveRegistry.holdAutosave} per tab, so the
   * counting, idempotence and "a closed tab is never re-armed" rules carry over.
   *
   * @returns A release for every hold taken here; safe to call more than once
   */
  holdAll(): () => void {
    const releases = Array.from(entries.keys()).map((panelId) => editorSaveRegistry.holdAutosave(panelId))
    return () => {
      for (const release of releases) release()
    }
  },

  /**
   * Save every dirty tab. A save already in flight is awaited first, then the
   * tab is saved through its own `save` – or, with `skipConflicts`, its
   * `saveIfUnchanged` – if it is still dirty. Never rejects: whatever cannot be saved is
   * reported, not thrown.
   *
   * @param options - See {@link FlushAllOptions}
   * @returns The panel ids that were saved, failed, or were left in conflict
   */
  async flushAll(options: FlushAllOptions = {}): Promise<FlushAllResult> {
    const result: FlushAllResult = { saved: [], failed: [], conflicted: [] }
    const timeoutMs = options.timeoutMs ?? FLUSH_TAB_TIMEOUT_MS
    const isDirty = (panelId: string): boolean => useProjectStore.getState().dirtyPanelIds.has(panelId)

    const write = async (panelId: string): Promise<FlushOutcome> => {
      if (!options.skipConflicts) return (await editorSaveRegistry.save(panelId)) ? 'saved' : 'failed'
      const outcome = await editorSaveRegistry.saveIfUnchanged(panelId)
      return outcome === 'blocked' ? 'conflicted' : outcome
    }

    const flushTab = async (panelId: string): Promise<FlushOutcome> => {
      if (!entries.has(panelId)) return 'failed'
      await editorSaveRegistry.whenSaveSettled(panelId)
      // The save that was in flight may have cleaned the tab.
      if (!isDirty(panelId)) return 'saved'
      if (options.skipConflicts && editorSaveRegistry.hasConflict(panelId)) return 'conflicted'
      const first = await write(panelId)
      if (first !== 'saved') return first
      // Typing that landed while the write ran leaves the tab dirty again:
      // write once more, and count it as unsaved if it still is.
      if (!isDirty(panelId)) return 'saved'
      const second = await write(panelId)
      return second === 'saved' && isDirty(panelId) ? 'failed' : second
    }

    await Promise.all(
      Array.from(useProjectStore.getState().dirtyPanelIds).map(async (panelId) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const deadline = new Promise<FlushOutcome>((resolve) => {
          timer = setTimeout(() => resolve('failed'), timeoutMs)
        })
        try {
          const outcome = await Promise.race([flushTab(panelId), deadline])
          result[outcome].push(panelId)
        } finally {
          clearTimeout(timer)
        }
      })
    )
    return result
  },

  /**
   * Have the tab look at its file on disk now (see `EditorSaveEntry.checkDisk`).
   *
   * @param panelId - The editor tab's dockview panel id; an unknown id does nothing
   */
  checkDisk(panelId: string): void {
    entries.get(panelId)?.checkDisk?.()
  },

  /**
   * Whether a tab is registered under the id.
   *
   * @param panelId - The editor tab's dockview panel id
   * @returns `true` while a mounted editor holds the id
   */
  has(panelId: string): boolean {
    return entries.has(panelId)
  },

  /** Forget every entry. For tests and hard teardown. */
  reset(): void {
    entries.clear()
    holds.clear()
  }
}
