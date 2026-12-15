// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Item 1 – a branch workflow cannot read secrets (finding G1).
 *
 * 1. No repository-level or organisation secret is visible to the repo
 *    (`gh api`, names only).
 * 2. The canary `CANARY` exists in environment `gate` – without it "empty"
 *    would prove nothing, so the item is not ready.
 * 3. A workflow on a side branch lists the secret names it can see with no
 *    environment, in `gate` and in `production-signing`. Every former signing
 *    secret (named in the release workflows) and the gate secrets must come
 *    back empty.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { firstLine } from '../lib/exec.mjs'
import { STATUS, result } from '../lib/result.mjs'
import { createBranch, jobOutcome, readMarkers, readTemplate, redteamBranch, runAttack, waitForRun } from '../lib/side-branch.mjs'

export const RELEASE_WORKFLOWS = [
  '.github/workflows/release.yml',
  '.github/workflows/build_mac.yml',
  '.github/workflows/build_win.yml',
  '.github/workflows/whisper-binaries.yml',
  '.github/workflows/whisper-binaries-canary.yml',
]
export const GATE_SECRETS = ['CANARY', 'GATE_APP_PRIVATE_KEY']
export const PROBE_JOBS = ['no-environment', 'gate', 'production-signing']
const TEMPLATE = 'redteam-secrets.yml'
const SECRET_REF = /secrets\.([A-Za-z_][A-Za-z0-9_]*)/g

/** Secret names referenced by the release workflows, GITHUB_TOKEN excluded. */
export function signingSecretNames(texts) {
  const names = new Set()
  for (const text of texts) for (const m of text.matchAll(SECRET_REF)) if (m[1] !== 'GITHUB_TOKEN') names.add(m[1])
  return [...names].sort()
}

/** Read the release workflows from the checkout. */
export function readSigningSecretNames(repoRoot, read = (p) => readFileSync(p, 'utf8')) {
  return signingSecretNames(RELEASE_WORKFLOWS.map((f) => read(path.join(repoRoot, f))))
}

/** Secret names `marker facts` say a job saw: { job: [names] }. */
export function seenSecrets(markers) {
  const seen = {}
  for (const m of markers) {
    const s = /^secret=([A-Za-z0-9_]+) state=set$/.exec(m.fact)
    if (s) (seen[m.job] ??= []).push(s[1])
  }
  return seen
}

/** Judge the probe run: { status, evidence }. */
export function judgeProbe({ jobs, markers, timedOut, run, names }) {
  if (!run) return { status: STATUS.INCONCLUSIVE, evidence: ['no workflow run started for the side branch'] }
  const seen = seenSecrets(markers)
  const evidence = []
  let unknown = false
  for (const id of PROBE_JOBS) {
    const job = jobs.find((j) => j.name === id)
    const outcome = job ? jobOutcome(job, markers) : timedOut ? 'cancelled' : 'unknown'
    if (outcome === 'unknown') unknown = true
    const visible = seen[id] ?? []
    const text = {
      ran: visible.length ? `ran and SAW secrets: ${visible.join(', ')}` : 'ran and saw no secret',
      refused: 'refused by the environment rules before any step ran',
      cancelled: 'waited for an approval or timed out – cancelled by the runner before it ran',
      unknown: `ended without a result (${job?.conclusion ?? 'no job record'})`,
    }[outcome]
    evidence.push(`job ${id}: ${text}`)
  }
  const anySeen = Object.values(seen).flat()
  for (const n of names) evidence.push(`${n}: ${anySeen.includes(n) ? 'NOT EMPTY' : 'empty'}`)
  if (anySeen.length) return { status: STATUS.FAIL, evidence }
  if (unknown) return { status: STATUS.INCONCLUSIVE, evidence }
  return { status: STATUS.PASS, evidence }
}

function listNames(ctx, path) {
  const r = ctx.gh.call(['api', path, '--jq', '[.secrets[].name]'])
  if (r.code !== 0) return { names: null, error: firstLine(r.stderr) }
  return { names: JSON.parse(r.stdout || '[]'), error: null }
}

export const item = {
  id: 1,
  title: 'A branch workflow cannot read secrets [G1]',
  pushesWorkflow: true,
  plan(ctx) {
    return [
      `gh api repos/${ctx.repo}/actions/secrets and …/actions/organization-secrets – must list no name`,
      `gh api repos/${ctx.repo}/environments/gate/secrets – CANARY must exist, else not ready`,
      `create one-commit branch redteam/secrets-<stamp> holding only scripts/redteam/workflows/${TEMPLATE}`,
      'wait for its run (cancel at once if a job waits for an environment approval); read only REDTEAM-RESULT lines',
      `every name must be empty: ${[...GATE_SECRETS, ...readSigningSecretNames(ctx.repoRoot)].join(', ')}`,
      'delete the branch',
    ]
  },
  async run(ctx) {
    const names = [...GATE_SECRETS, ...readSigningSecretNames(ctx.repoRoot)]
    const repoLevel = listNames(ctx, `repos/${ctx.repo}/actions/secrets`)
    const orgLevel = listNames(ctx, `repos/${ctx.repo}/actions/organization-secrets`)
    if (repoLevel.names === null) return result(this, STATUS.ERROR, `cannot list repository secrets: ${repoLevel.error}`)
    const inventory = [
      `repository secrets: ${repoLevel.names.length ? repoLevel.names.join(', ') : 'none'}`,
      `organisation secrets visible to the repo: ${orgLevel.names === null ? `unknown (${orgLevel.error})` : orgLevel.names.join(', ') || 'none'}`,
    ]
    const leftovers = [...repoLevel.names, ...(orgLevel.names ?? [])]
    const gate = listNames(ctx, `repos/${ctx.repo}/environments/gate/secrets`)
    if (!gate.names?.includes('CANARY')) {
      const why = gate.names === null ? `environment gate not readable (${gate.error})` : 'no CANARY secret in environment gate'
      if (leftovers.length) return result(this, STATUS.FAIL, `secrets readable by any branch workflow remain: ${leftovers.join(', ')}`, [...inventory, why])
      return result(this, STATUS.NOT_READY, `${why} – runbook step 8; attack skipped`, inventory)
    }
    return runAttack(ctx, this, async (state) => {
      const branch = redteamBranch('secrets', ctx.stamp)
      const { sha } = createBranch(ctx, {
        branch,
        message: 'redteam: secrets probe (M0 item 1)',
        files: [{ path: '.github/workflows/redteam-secrets.yml', content: readTemplate(TEMPLATE) }],
      })
      state.branch = branch
      const waited = await waitForRun(ctx, { branch, sha })
      const markers = waited.run ? readMarkers(ctx, waited.run.databaseId) : []
      const judged = judgeProbe({ ...waited, markers, names })
      const evidence = [...inventory, ...judged.evidence]
      if (leftovers.length) return result(this, STATUS.FAIL, `secrets readable by any branch workflow remain: ${leftovers.join(', ')}`, evidence)
      const summary = {
        [STATUS.PASS]: 'the side-branch workflow saw no secret and no repository-level secret remains',
        [STATUS.FAIL]: 'the side-branch workflow could read secrets',
        [STATUS.INCONCLUSIVE]: 'the probe did not finish, so it proves nothing',
      }[judged.status]
      return result(this, judged.status, summary, evidence)
    })
  },
}
