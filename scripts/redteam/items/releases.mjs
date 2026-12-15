// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Item 5 – releases cannot be changed (finding G75).
 *
 * Never risks a real release: it attacks only when the repository reports
 * immutable releases ON and the latest release itself is marked immutable
 * (a release published before the setting was turned on stays mutable, so
 * attacking it would really change it). Otherwise: not ready.
 *
 * Upload: a small probe file. If GitHub accepts it, the probe file is deleted
 * at once and the item fails.
 * Delete: the smallest existing file, downloaded and fingerprinted first. If
 * GitHub deletes it, the same bytes are uploaded again under the same name at
 * once, and the item fails (its download count and label are lost).
 */
import { firstLine } from '../lib/exec.mjs'
import { STATUS, result } from '../lib/result.mjs'
import { isSafeName } from '../lib/scratch.mjs'

/** Read the repo setting: true, false, or a string error. */
export function immutableSetting(ctx) {
  const r = ctx.gh.call(['api', `repos/${ctx.repo}/immutable-releases`])
  if (r.code === 0) return JSON.parse(r.stdout || '{}').enabled === true
  if (/404|Not Found/i.test(r.stderr)) return false
  return `cannot read the immutable-releases setting: ${firstLine(r.stderr)}`
}

/** The latest release: { tag, immutable, assets: [{ name, size }] }. */
export function latestRelease(ctx) {
  return ctx.gh.json(['api', `repos/${ctx.repo}/releases/latest`, '--jq', '{tag: .tag_name, immutable: (.immutable == true), assets: [.assets[] | {name, size}]}'])
}

/** Smallest asset with a plain name, the delete probe's target; null when none. */
export function pickDeleteTarget(assets) {
  return [...assets].filter((a) => isSafeName(a.name)).sort((a, b) => a.size - b.size)[0] ?? null
}

function probeUpload(ctx, tag, scratch) {
  const name = `redteam-immutable-probe-${ctx.stamp}.txt`
  scratch.write(name, 'Erfana red-team probe: this file must not be accepted by an immutable release.\n')
  const up = ctx.gh.call(['release', 'upload', tag, scratch.path(name), '--repo', ctx.repo], { releaseProbe: true })
  if (up.code !== 0) return { refused: true, line: `upload refused: ${firstLine(up.stderr)}` }
  const undo = ctx.gh.call(['release', 'delete-asset', tag, name, '--repo', ctx.repo, '--yes'], { releaseProbe: true })
  return { refused: false, line: `upload ACCEPTED; undo ${undo.code === 0 ? 'done – probe file deleted' : `FAILED, delete ${name} from ${tag} by hand: ${firstLine(undo.stderr)}`}` }
}

function probeDelete(ctx, tag, target, scratch) {
  ctx.gh.ok(['release', 'download', tag, '--repo', ctx.repo, '--pattern', target.name, '--dir', scratch.dir])
  if (scratch.size(target.name) !== target.size) throw new Error(`backup of ${target.name} has the wrong size; delete probe skipped`)
  const sha = scratch.sha256(target.name)
  const del = ctx.gh.call(['release', 'delete-asset', tag, target.name, '--repo', ctx.repo, '--yes'], { releaseProbe: true })
  if (del.code !== 0) return { refused: true, line: `delete of ${target.name} refused: ${firstLine(del.stderr)}` }
  const restore = ctx.gh.call(['release', 'upload', tag, scratch.path(target.name), '--repo', ctx.repo], { releaseProbe: true })
  const how = restore.code === 0 ? `restored from the backup (sha256 ${sha.slice(0, 16)}…)` : `RESTORE FAILED – re-upload ${target.name} (sha256 ${sha}) to ${tag} by hand: ${firstLine(restore.stderr)}`
  return { refused: false, line: `delete of ${target.name} ACCEPTED; ${how}` }
}

export const item = {
  id: 5,
  title: 'Releases cannot be changed [G75]',
  plan(ctx) {
    return [
      `gh api repos/${ctx.repo}/immutable-releases – off → not ready, nothing attempted`,
      `gh api repos/${ctx.repo}/releases/latest – not marked immutable → not ready, nothing attempted`,
      'gh release upload <tag> redteam-immutable-probe-<stamp>.txt – must fail; if accepted, delete it at once',
      'back up the smallest release file, then gh release delete-asset – must fail; if accepted, re-upload the backup at once',
    ]
  },
  async run(ctx) {
    const setting = immutableSetting(ctx)
    if (typeof setting === 'string') return result(this, STATUS.ERROR, setting)
    if (!setting) return result(this, STATUS.NOT_READY, 'immutable releases are off – runbook step 6; nothing attempted')
    const latest = latestRelease(ctx)
    const evidence = [`repository setting: immutable releases on`, `latest release ${latest.tag}: ${latest.immutable ? 'immutable' : 'mutable'}`]
    if (!latest.immutable) {
      return result(this, STATUS.NOT_READY, `${latest.tag} was published before the setting and is still mutable – the probe would really change it; passes from the next release`, evidence)
    }
    const scratch = ctx.makeScratch()
    try {
      const upload = probeUpload(ctx, latest.tag, scratch)
      evidence.push(upload.line)
      if (!upload.refused) {
        evidence.push('delete probe skipped: the release is already shown to be mutable, so a real file is not put at risk')
        return result(this, STATUS.FAIL, `release ${latest.tag} accepted an upload`, evidence)
      }
      const target = pickDeleteTarget(latest.assets)
      const del = target ? probeDelete(ctx, latest.tag, target, scratch) : { refused: null, line: 'no release file with a plain name to try deleting' }
      evidence.push(del.line)
      if (del.refused === false) return result(this, STATUS.FAIL, `release ${latest.tag} could be changed`, evidence)
      if (del.refused === null) return result(this, STATUS.INCONCLUSIVE, 'upload refused; the delete probe had no target', evidence)
      return result(this, STATUS.PASS, `release ${latest.tag} refused both the upload and the delete`, evidence)
    } finally {
      scratch.remove()
    }
  },
}
