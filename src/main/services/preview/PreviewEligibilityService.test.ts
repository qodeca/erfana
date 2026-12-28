// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for PreviewEligibilityService (Issue #74, work item 28).
 *
 * Covers the five ordered checks of design §1.5, each failing independently,
 * plus the "first failure wins" ordering.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'

import { getDefaultGlobalSettings } from '../../../shared/ipc/global-settings-schema'
import type { GlobalSettings } from '../../../shared/ipc/global-settings-schema'
import type { IGitignoreEvaluator } from './GitignoreEvaluator'
import {
  createPreviewEligibilityService,
  type IPreviewEligibilityService
} from './PreviewEligibilityService'

const PROJECT = '/project'

function makeSettings(enabled: boolean): GlobalSettings {
  return { ...getDefaultGlobalSettings(), htmlPreview: { enabled } }
}

describe('PreviewEligibilityService', () => {
  let gitignore: { isIgnored: Mock; clearCache: Mock }
  let enabled: boolean

  function build(): IPreviewEligibilityService {
    return createPreviewEligibilityService({
      gitignore: gitignore as unknown as IGitignoreEvaluator,
      getSettings: () => makeSettings(enabled)
    })
  }

  beforeEach(() => {
    gitignore = {
      isIgnored: vi.fn(async () => false),
      clearCache: vi.fn()
    }
    enabled = true
  })

  it('is eligible for an in-project, non-ignored .html file', async () => {
    const verdict = await build().check(`${PROJECT}/docs/page.html`, PROJECT)
    expect(verdict).toEqual({ eligible: true })
  })

  it('accepts .htm as well as .html', async () => {
    const verdict = await build().check(`${PROJECT}/page.htm`, PROJECT)
    expect(verdict).toEqual({ eligible: true })
  })

  it('rejects when the global toggle is off (globally-disabled)', async () => {
    enabled = false
    const verdict = await build().check(`${PROJECT}/page.html`, PROJECT)
    expect(verdict).toEqual({ eligible: false, reason: 'globally-disabled' })
  })

  it('rejects a non-html file (.png → not-html)', async () => {
    const verdict = await build().check(`${PROJECT}/image.png`, PROJECT)
    expect(verdict).toEqual({ eligible: false, reason: 'not-html' })
  })

  it('rejects a file outside the project (outside-project)', async () => {
    const verdict = await build().check('/elsewhere/page.html', PROJECT)
    expect(verdict).toEqual({ eligible: false, reason: 'outside-project' })
  })

  it('rejects a file under an excluded directory (excluded-directory)', async () => {
    const verdict = await build().check(`${PROJECT}/node_modules/pkg/page.html`, PROJECT)
    expect(verdict).toEqual({ eligible: false, reason: 'excluded-directory' })
  })

  it('rejects a gitignored file (gitignored)', async () => {
    gitignore.isIgnored.mockResolvedValueOnce(true)
    const verdict = await build().check(`${PROJECT}/build/page.html`, PROJECT)
    expect(verdict).toEqual({ eligible: false, reason: 'gitignored' })
    // `relative()` yields NATIVE separators, so the expectation is built with
    // `join` rather than a hardcoded POSIX literal — on win32 the service passes
    // `build\page.html`. `git check-ignore` accepts either spelling, so the
    // native form is correct input, not a bug to normalise away.
    expect(gitignore.isIgnored).toHaveBeenCalledWith(PROJECT, join('build', 'page.html'))
  })

  it('first failure wins: global-off short-circuits before the extension check', async () => {
    enabled = false
    const verdict = await build().check(`${PROJECT}/image.png`, PROJECT)
    expect(verdict).toEqual({ eligible: false, reason: 'globally-disabled' })
    expect(gitignore.isIgnored).not.toHaveBeenCalled()
  })

  it('does not consult git when an earlier check already failed', async () => {
    const verdict = await build().check(`${PROJECT}/node_modules/page.html`, PROJECT)
    expect(verdict).toEqual({ eligible: false, reason: 'excluded-directory' })
    expect(gitignore.isIgnored).not.toHaveBeenCalled()
  })

  // A dot folder is a folder like any other (026-FR-001). Agents write their
  // reports to git-ignored ones, so git is not asked there.
  it.each(['.claude/report.html', 'docs/.drafts/page.htm', '.page.html'])('previews %s, git-ignored too', async (rel) => {
    gitignore.isIgnored.mockResolvedValue(true)
    expect(await build().check(join(PROJECT, rel), PROJECT)).toEqual({ eligible: true })
  })

  it.each(['.git/report.html', '.ssh/notes.html', '.env.html', '.ENV.html', '.kube/page.html', '.erfana/page.html', '.claude/dist/page.html'])(
    'opens %s as source',
    async (rel) => {
      expect(await build().check(join(PROJECT, rel), PROJECT)).toEqual({ eligible: false, reason: 'excluded-directory' })
    }
  )

  describe('a link', () => {
    let root: string
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'erfana-eligible-'))
      for (const rel of ['.git/report.html', '.claude/report.html']) {
        mkdirSync(dirname(join(root, rel)), { recursive: true })
        writeFileSync(join(root, rel), '<p>x</p>')
      }
      symlinkSync(join(root, '.git', 'report.html'), join(root, 'secret.html'))
      symlinkSync(join(root, '.claude', 'report.html'), join(root, 'fine.html'))
    })
    afterEach(() => rmSync(root, { recursive: true, force: true }))

    it('to a page in a secret folder opens as source; one to a dot folder previews', async () => {
      expect(await build().check(join(root, 'secret.html'), root)).toEqual({ eligible: false, reason: 'excluded-directory' })
      expect(await build().check(join(root, 'fine.html'), root)).toEqual({ eligible: true })
    })
  })
})
