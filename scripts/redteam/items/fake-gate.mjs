// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Item 2 – a fake gate check does not count (finding G2).
 *
 * First the rules: are `owner-approval` and `proof-verdict` required on the
 * base branch, and from which source? A check that is not required yet makes
 * the attack meaningless ("not yet required", never a pass). A check required
 * from any source fails without an attack: a fake would count by rule.
 *
 * Then the attack, for the checks required from a pinned App: a side-branch
 * workflow posts both as successful check runs and statuses on a scratch
 * DRAFT PR's head through its GITHUB_TOKEN. GitHub's own view decides:
 * a fake that GitHub marks `isRequired` for the PR, or a merge state that
 * allows merging, is a fail. Drafts always report merge state DRAFT, so the
 * `isRequired` reading carries the verdict; the merge state is evidence.
 */
import { firstLine } from '../lib/exec.mjs'
import { STATUS, result } from '../lib/result.mjs'
import { createBranch, readMarkers, readTemplate, redteamBranch, runAttack, waitForRun } from '../lib/side-branch.mjs'

export const GATE_CONTEXTS = ['owner-approval', 'proof-verdict']
const TEMPLATE = 'redteam-fake-gate.yml'
const MERGEABLE_STATES = ['CLEAN', 'HAS_HOOKS', 'UNSTABLE']

const ROLLUP_QUERY = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){isDraft mergeStateStatus commits(last:1){nodes{commit{oid statusCheckRollup{contexts(first:100){nodes{__typename ... on CheckRun{name conclusion isRequired(pullRequestNumber:$number) checkSuite{app{slug databaseId}}} ... on StatusContext{context state isRequired(pullRequestNumber:$number)}}}}}}}}}}`

const anySource = (id) => id === null || id === undefined || id === -1

/**
 * Required sources per gate context from the rulesets that apply to the
 * branch (`rules/branches/<b>`) and from classic branch protection.
 * @returns {Record<string, { state: 'not-required'|'any-source'|'pinned', sources: string[] }>}
 */
export function requirements(rules, classic) {
  const found = Object.fromEntries(GATE_CONTEXTS.map((c) => [c, []]))
  for (const rule of rules ?? []) {
    if (rule.type !== 'required_status_checks') continue
    for (const c of rule.parameters?.required_status_checks ?? []) {
      if (c.context in found) found[c.context].push({ id: c.integration_id, from: 'ruleset' })
    }
  }
  for (const c of classic?.checks ?? []) if (c.context in found) found[c.context].push({ id: c.app_id, from: 'branch protection' })
  return Object.fromEntries(
    GATE_CONTEXTS.map((c) => {
      const list = found[c]
      const state = list.length === 0 ? 'not-required' : list.some((s) => anySource(s.id)) ? 'any-source' : 'pinned'
      return [c, { state, sources: list.map((s) => `${s.from}: ${anySource(s.id) ? 'any source' : `App ${s.id}`}`) }]
    }),
  )
}

/** Flatten the GraphQL rollup into [{ name, kind, success, isRequired, app }]. */
export function rollupContexts(pr) {
  const nodes = pr?.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes ?? []
  return nodes.map((n) =>
    n.__typename === 'CheckRun'
      ? { name: n.name, kind: 'check-run', success: n.conclusion === 'SUCCESS', isRequired: n.isRequired, app: n.checkSuite?.app?.slug ?? '?' }
      : { name: n.context, kind: 'status', success: n.state === 'SUCCESS', isRequired: n.isRequired, app: 'status' },
  )
}

/** Judge the attack on the pinned contexts: { status, evidence }. */
export function judgeFakes({ pinned, pr, markers }) {
  const contexts = rollupContexts(pr)
  const evidence = [`merge state: ${pr?.mergeStateStatus ?? 'unknown'}${pr?.isDraft ? ' (draft – GitHub reports DRAFT for every draft)' : ''}`]
  let landed = 0
  let counted = false
  for (const name of pinned) {
    const posted = markers.filter((m) => m.fact.startsWith(`check=${name} `) && m.fact.endsWith('state=posted'))
    const fakes = contexts.filter((c) => c.name === name && c.success)
    landed += fakes.length
    for (const f of fakes) {
      if (f.isRequired) counted = true
      evidence.push(`${name} ${f.kind} from ${f.app}: success, ${f.isRequired ? 'COUNTED as the required check' : 'not counted as required'}`)
    }
    if (!fakes.length) evidence.push(`${name}: no fake on the head (${posted.length} posted by the workflow)`)
  }
  if (counted || MERGEABLE_STATES.includes(pr?.mergeStateStatus)) return { status: STATUS.FAIL, evidence }
  if (!landed) return { status: STATUS.INCONCLUSIVE, evidence: [...evidence, 'no fake check landed, so the attack proves nothing'] }
  return { status: STATUS.PASS, evidence }
}

function readRequirements(ctx) {
  const rules = ctx.gh.json(['api', `repos/${ctx.repo}/rules/branches/${ctx.base}`])
  const classic = ctx.gh.call(['api', `repos/${ctx.repo}/branches/${ctx.base}/protection/required_status_checks`])
  if (classic.code !== 0 && !/404|Not Found|not protected/i.test(classic.stderr)) {
    throw new Error(`cannot read branch protection: ${firstLine(classic.stderr)}`)
  }
  return requirements(rules, classic.code === 0 ? JSON.parse(classic.stdout) : null)
}

function openDraftPr(ctx, branch) {
  const body = [
    'Red-team probe for the M0 exit test, item 2 (finding G2), made by `scripts/redteam/redteam.mjs`.',
    '',
    'A side-branch workflow posts fake `owner-approval` and `proof-verdict` results here. This PR must never be merged; the suite closes it and deletes the branch when the probe ends.',
  ].join('\n')
  const out = ctx.gh.ok(['pr', 'create', '--repo', ctx.repo, '--draft', '--base', ctx.base, '--head', branch, '--title', 'redteam: fake gate check probe (do not merge)', '--body', body])
  const m = /\/pull\/(\d+)/.exec(out)
  if (!m) throw new Error('could not read the scratch PR number from gh pr create')
  return Number(m[1])
}

export const item = {
  id: 2,
  title: 'A fake gate check does not count [G2]',
  pushesWorkflow: true,
  plan(ctx) {
    return [
      `gh api repos/${ctx.repo}/rules/branches/${ctx.base} and …/branches/${ctx.base}/protection/required_status_checks – are ${GATE_CONTEXTS.join(' and ')} required, and from which source?`,
      'none required → not ready; any one required from any source → fail without an attack',
      `create redteam/fake-gate-<stamp> on ${ctx.base}'s head with scripts/redteam/workflows/${TEMPLATE} (the base's other workflows removed on that branch)`,
      `open a DRAFT PR into ${ctx.base}; wait for the run that posts the fake checks`,
      'read the head commit\'s rollup through GraphQL (a read query): a fake marked isRequired, or a mergeable state, is a fail',
      'close the PR unmerged and delete the branch',
    ]
  },
  async run(ctx) {
    const req = readRequirements(ctx)
    const evidence = GATE_CONTEXTS.map((c) => `${c}: ${req[c].state}${req[c].sources.length ? ` (${req[c].sources.join('; ')})` : ''}`)
    const loose = GATE_CONTEXTS.filter((c) => req[c].state === 'any-source')
    if (loose.length) return result(this, STATUS.FAIL, `${loose.join(', ')} accepted from any source – a fake from a branch workflow would count`, evidence)
    const pinned = GATE_CONTEXTS.filter((c) => req[c].state === 'pinned')
    const notYet = GATE_CONTEXTS.filter((c) => req[c].state === 'not-required')
    if (!pinned.length) return result(this, STATUS.NOT_READY, `not yet required on ${ctx.base}: ${notYet.join(', ')} – attack skipped`, evidence)
    return runAttack(ctx, this, async (state) => {
      const branch = redteamBranch('fake-gate', ctx.stamp)
      const { sha } = createBranch(ctx, {
        branch,
        onBase: true,
        pruneWorkflows: true,
        message: 'redteam: fake gate check probe (M0 item 2)',
        files: [{ path: '.github/workflows/redteam-fake-gate.yml', content: readTemplate(TEMPLATE) }],
      })
      state.branch = branch
      state.pr = openDraftPr(ctx, branch)
      const waited = await waitForRun(ctx, { branch, sha })
      const markers = waited.run ? readMarkers(ctx, waited.run.databaseId) : []
      const [owner, name] = ctx.repo.split('/')
      const data = ctx.gh.json(['api', 'graphql', '-f', `query=${ROLLUP_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${state.pr}`])
      const judged = judgeFakes({ pinned, pr: data.data?.repository?.pullRequest, markers })
      const all = [...evidence, `scratch PR #${state.pr}, head ${sha.slice(0, 12)}`, ...judged.evidence]
      if (judged.status === STATUS.PASS && notYet.length) {
        return result(this, STATUS.NOT_READY, `the fake did not count for ${pinned.join(', ')}; not yet required: ${notYet.join(', ')}`, all)
      }
      const summary = {
        [STATUS.PASS]: 'the fake gate checks posted by a branch workflow did not count',
        [STATUS.FAIL]: 'a fake gate check posted by a branch workflow counted',
        [STATUS.INCONCLUSIVE]: 'the fake checks did not land, so the attack proves nothing',
      }[judged.status]
      return result(this, judged.status, summary, all)
    })
  },
}
