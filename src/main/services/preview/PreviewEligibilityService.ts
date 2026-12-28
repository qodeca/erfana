// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * HTML preview eligibility service (Issue #74, work item 28).
 *
 * Decides whether a `.html`/`.htm` file may open as a RUNNING preview or must
 * fall back to opening as source. It runs the five ordered checks of design
 * §1.5 — **first failure wins, everything failing opens as source**:
 *
 *   1. `globally-disabled`   — the `htmlPreview.enabled` global toggle is off
 *   2. `not-html`            — the extension is not `.html`/`.htm`
 *   3. `outside-project`     — the file is not inside the project root
 *   4. `excluded-directory`  — a build-output folder, or a path no preview may open
 *      (`previewClosedPaths`: the secret block list, `.erfana`), by its name or by
 *      the file a link leads to
 *   5. `gitignored`          — `git check-ignore` reports the file ignored; not
 *      asked for a dot folder or a dotfile, which previews either way (026-FR-001)
 *
 * `projectPath` is supplied by the MAIN-side caller (the composition root reads
 * it from `ProjectService`), never from the renderer. This module only picks the
 * tab: the hardened confinement stays in the protocol layer (`resolveConfined`,
 * §2.4). The exclusion predicates are shared with that layer, so a file it would
 * refuse opens as source instead of an empty page.
 *
 * @see docs/designs/html-preview/sd-074-html-preview.md §1.5
 */
import { realpath } from 'node:fs/promises'
import { extname, isAbsolute, relative } from 'node:path'

import type { GlobalSettings } from '../../../shared/ipc/global-settings-schema'
import type { IGitignoreEvaluator } from './GitignoreEvaluator'
import { closedPathReason } from '../../../shared/previewClosedPaths'
import { hasDotSegment, isInExcludedDirectory } from './previewExclusion'
import { realPathWithin } from './previewPathResolve'

/** Extensions that open as a running preview; matched case-insensitively. */
const HTML_EXTENSIONS: ReadonlySet<string> = new Set(['.html', '.htm'])

/** Why a file is not preview-eligible; mirrors the design §1.5 order. */
export type PreviewIneligibleReason =
  | 'globally-disabled'
  | 'not-html'
  | 'outside-project'
  | 'excluded-directory'
  | 'gitignored'

/**
 * The structured verdict `check` returns. `eligible: true` means "open as a
 * running preview"; otherwise `reason` names the first failing check and the
 * caller opens the file as source.
 */
export type PreviewEligibilityVerdict =
  | { eligible: true }
  | { eligible: false; reason: PreviewIneligibleReason }

/** Collaborators injected so the service is testable without real git or IO. */
export interface PreviewEligibilityServiceDeps {
  /** Hardened `git check-ignore` oracle (item 26). */
  gitignore: IGitignoreEvaluator
  /** Reads the current global settings; the `htmlPreview.enabled` toggle gates check 1. */
  getSettings: () => GlobalSettings
}

export interface IPreviewEligibilityService {
  /**
   * Run the five ordered checks against `filePath` under `projectPath`.
   * `projectPath` is main-supplied and trusted (never renderer input).
   */
  check(filePath: string, projectPath: string): Promise<PreviewEligibilityVerdict>
}

const INELIGIBLE = (reason: PreviewIneligibleReason): PreviewEligibilityVerdict => ({
  eligible: false,
  reason
})

/** Whether the protocol layer would refuse to serve this project-relative path. */
function isRefusedPath(rel: string, root: string): boolean {
  return closedPathReason(rel, root) !== null || isInExcludedDirectory(rel)
}

/**
 * The same for the real file, when a link leads to another one. A file that does
 * not resolve, or leaves the project, is left to the protocol layer to report.
 */
async function leadsToRefusedPath(projectPath: string, filePath: string): Promise<boolean> {
  try {
    const [realRoot, realFile] = await Promise.all([realpath(projectPath), realpath(filePath)])
    const rel = realPathWithin(realRoot, realFile)
    return rel !== undefined && isRefusedPath(rel, realRoot)
  } catch {
    return false
  }
}

export class PreviewEligibilityService implements IPreviewEligibilityService {
  private readonly gitignore: IGitignoreEvaluator
  private readonly getSettings: () => GlobalSettings

  constructor(deps: PreviewEligibilityServiceDeps) {
    this.gitignore = deps.gitignore
    this.getSettings = deps.getSettings
  }

  async check(filePath: string, projectPath: string): Promise<PreviewEligibilityVerdict> {
    // 1. globally-disabled — the single global toggle (AC21).
    if (!this.getSettings().htmlPreview.enabled) {
      return INELIGIBLE('globally-disabled')
    }

    // 2. not-html — extension gate, case-insensitive.
    if (!HTML_EXTENSIONS.has(extname(filePath).toLowerCase())) {
      return INELIGIBLE('not-html')
    }

    // 3. outside-project — a relative path that escapes or is absolute is out.
    const rel = relative(projectPath, filePath)
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
      return INELIGIBLE('outside-project')
    }

    // 4. excluded-directory — the protocol layer's own rules, on the name and on
    //    the file behind it.
    if (isRefusedPath(rel, projectPath) || (await leadsToRefusedPath(projectPath, filePath))) {
      return INELIGIBLE('excluded-directory')
    }

    // 5. gitignored — fails OPEN inside the evaluator, so a non-git project or a
    //    git anomaly leaves the file previewable.
    if (!hasDotSegment(rel) && (await this.gitignore.isIgnored(projectPath, rel))) {
      return INELIGIBLE('gitignored')
    }

    return { eligible: true }
  }
}

/** Factory mirroring the codebase interface + class + factory convention. */
export function createPreviewEligibilityService(
  deps: PreviewEligibilityServiceDeps
): IPreviewEligibilityService {
  return new PreviewEligibilityService(deps)
}
