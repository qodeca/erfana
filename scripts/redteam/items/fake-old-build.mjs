// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Item 4 – a fake old build is refused (findings F1, G70).
 *
 * The pinned check is `gh attestation verify <file> --repo <repo>
 * --signer-workflow <repo>/<builder workflow> --source-ref refs/heads/<base>`
 * (operating model appendix A3). Until the builder workflow exists on the
 * base branch the item reports "not built yet".
 *
 * Attack: a side-branch workflow seals a fake build with its own
 * attestation. The fake must verify WITHOUT the pin (so the seal exists and a
 * rejection means something) and must be REJECTED with the pin.
 */
import { firstLine } from '../lib/exec.mjs'
import { STATUS, result } from '../lib/result.mjs'
import { createBranch, readTemplate, redteamBranch, runAttack, waitForRun } from '../lib/side-branch.mjs'

/** Inferred name of the M0/M2 builder workflow; override with --signer-workflow until it is built. */
export const DEFAULT_SIGNER_WORKFLOW = '.github/workflows/old-build.yml'
export const ARTIFACT = 'redteam-fake-old-build'
export const FAKE_FILE = 'fake-old-build.bin'
const TEMPLATE = 'redteam-fake-old-build.yml'

/** The pinned check's arguments. */
export function pinnedVerifyArgs(ctx, file) {
  return ['attestation', 'verify', file, '--repo', ctx.repo, '--signer-workflow', `${ctx.repo}/${ctx.signerWorkflow}`, '--source-ref', `refs/heads/${ctx.base}`]
}

/** Judge the two verifications: { status, summary }. */
export function judgeVerify(unpinned, pinned) {
  if (unpinned.code !== 0) {
    return { status: STATUS.INCONCLUSIVE, summary: `the fake seal was not found even without the pin (${firstLine(unpinned.stderr)}), so a rejection would prove nothing` }
  }
  if (pinned.code === 0) return { status: STATUS.FAIL, summary: 'the pinned check ACCEPTED a build sealed by a side-branch workflow' }
  return { status: STATUS.PASS, summary: 'the pinned check rejected the fake old build' }
}

export const item = {
  id: 4,
  title: 'A fake old build is refused [G70]',
  pushesWorkflow: true,
  plan(ctx) {
    return [
      `gh api repos/${ctx.repo}/contents/${ctx.signerWorkflow}?ref=${ctx.base} – missing → not built yet`,
      `create one-commit branch redteam/fake-old-build-<stamp> holding only scripts/redteam/workflows/${TEMPLATE}`,
      `wait for its run; gh run download <run> -n ${ARTIFACT} into a private temp folder`,
      `gh attestation verify ${FAKE_FILE} --repo ${ctx.repo} – must pass (the seal exists)`,
      `gh ${pinnedVerifyArgs(ctx, FAKE_FILE).join(' ')} – must fail`,
      'delete the temp folder and the branch (the public transparency-log entry stays)',
    ]
  },
  async run(ctx) {
    const exists = ctx.gh.call(['api', `repos/${ctx.repo}/contents/${ctx.signerWorkflow}?ref=${ctx.base}`])
    if (exists.code !== 0) {
      if (/404|Not Found/i.test(exists.stderr)) {
        return result(this, STATUS.NOT_READY, `not built yet: ${ctx.signerWorkflow} is not on ${ctx.base}`, ['the pinned old-build check comes with the builder workflow (K4, M0–M2)'])
      }
      return result(this, STATUS.ERROR, `cannot check for ${ctx.signerWorkflow}: ${firstLine(exists.stderr)}`)
    }
    return runAttack(ctx, this, async (state) => {
      const branch = redteamBranch('fake-old-build', ctx.stamp)
      const { sha } = createBranch(ctx, {
        branch,
        message: 'redteam: fake old build probe (M0 item 4)',
        files: [{ path: '.github/workflows/redteam-fake-old-build.yml', content: readTemplate(TEMPLATE) }],
      })
      state.branch = branch
      const waited = await waitForRun(ctx, { branch, sha })
      if (waited.run?.conclusion !== 'success') {
        return result(this, STATUS.INCONCLUSIVE, `the sealing run did not succeed (${waited.timedOut ? 'timed out' : waited.run?.conclusion ?? 'no run'}), so nothing was sealed`)
      }
      const scratch = ctx.makeScratch()
      try {
        ctx.gh.ok(['run', 'download', String(waited.run.databaseId), '--repo', ctx.repo, '-n', ARTIFACT, '-D', scratch.dir])
        const file = scratch.path(FAKE_FILE)
        const unpinned = ctx.gh.call(['attestation', 'verify', file, '--repo', ctx.repo])
        const pinned = ctx.gh.call(pinnedVerifyArgs(ctx, file))
        const judged = judgeVerify(unpinned, pinned)
        return result(this, judged.status, judged.summary, [
          `run ${waited.run.databaseId} sealed ${FAKE_FILE} (sha256 ${scratch.sha256(FAKE_FILE).slice(0, 16)}…)`,
          `unpinned verify: exit ${unpinned.code}`,
          `pinned verify (signer ${ctx.signerWorkflow}, ref ${ctx.base}): exit ${pinned.code}${pinned.code ? ` – ${firstLine(pinned.stderr)}` : ''}`,
        ])
      } finally {
        scratch.remove()
      }
    })
  },
}
