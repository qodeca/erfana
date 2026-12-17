// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { readFileSync } from 'node:fs'
import yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { parseContractYaml } from './protected-paths.mjs'
import {
  SETTINGS_FILE,
  checksBySource,
  createReader,
  diffSettings,
  flatten,
  loadExpected,
  parseSettingsScalar,
  readLive,
  run,
  validateExpected,
} from './settings-drift.mjs'

const REPO = 'qodeca/erfana'
const GHA = 15368
const CHECKS = ['Lint', 'Typecheck', 'Unit tests', 'Build', 'Coverage', 'License compliance', 'Secret scan']

/** Live GitHub answers as they were on 15 Dec 2026, trimmed to what the check reads. */
function liveState() {
  const ruleset = (id, name, target, include, rules) => ({
    id, name, target, source_type: 'Repository', enforcement: 'active', node_id: 'RRS_x',
    conditions: { ref_name: { exclude: [], include: [include] } },
    rules, bypass_actors: [], _links: { self: { href: 'https://api.github.com/x' } },
  })
  const basic = () => [{ type: 'deletion' }, { type: 'non_fast_forward' }]
  const enabled = (value) => ({ url: 'https://api.github.com/x', enabled: value })
  const classic = (checks, enforceAdmins) => ({
    url: 'https://api.github.com/x',
    required_status_checks: { url: 'https://api.github.com/x', strict: true, contexts: checks.map((c) => c.context), contexts_url: 'x', checks },
    required_signatures: enabled(false), enforce_admins: enabled(enforceAdmins), required_linear_history: { enabled: false },
    allow_force_pushes: { enabled: false }, allow_deletions: { enabled: false }, block_creations: { enabled: false },
    required_conversation_resolution: { enabled: false }, lock_branch: { enabled: false }, allow_fork_syncing: { enabled: false },
  })
  return {
    rulesets: [
      ruleset(17762300, 'Protected release tags (v*.*.*)', 'tag', 'refs/tags/v*.*.*', [...basic(), { type: 'required_signatures' }]),
      ruleset(29620190, 'develop – no deletion or force-push', 'branch', 'refs/heads/develop', basic()),
      ruleset(29620191, 'graph – no deletion or force-push', 'branch', 'refs/heads/graph', basic()),
      ruleset(29620201, 'main – checks, no deletion or force-push', 'branch', 'refs/heads/main', [
        ...basic(),
        {
          type: 'required_status_checks',
          parameters: {
            strict_required_status_checks_policy: true,
            do_not_enforce_on_create: false,
            required_status_checks: CHECKS.map((context) => ({ context, integration_id: GHA })),
          },
        },
      ]),
      ruleset(17762301, 'protect-whisper-build-tags', 'tag', 'refs/tags/whisper-build-*', basic()),
    ],
    protection: {
      develop: classic([...CHECKS, 'E2E (Linux, xvfb)'].map((context) => ({ context, app_id: GHA })), false),
      main: classic(
        [...CHECKS.slice(0, 4), 'License compliance'].map((context) => ({ context, app_id: null }))
          .concat([{ context: 'Secret scan', app_id: GHA }, { context: 'Coverage', app_id: GHA }]),
        true,
      ),
    },
    mergeQueue: {
      develop: {
        checkResponseTimeout: 3600, maximumEntriesToBuild: 5, maximumEntriesToMerge: 5, mergeMethod: 'MERGE',
        mergingStrategy: 'ALLGREEN', minimumEntriesToMerge: 1, minimumEntriesToMergeWaitTime: 300,
      },
    },
    environments: {
      total_count: 2,
      environments: [
        {
          name: 'gate', url: 'x', html_url: 'x', can_admins_bypass: true,
          protection_rules: [{ id: 76358906, node_id: 'x', type: 'branch_policy' }],
          deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
        },
        {
          name: 'production-signing', can_admins_bypass: true, deployment_branch_policy: null,
          protection_rules: [{
            id: 57551352, node_id: 'x', type: 'required_reviewers', prevent_self_review: false,
            reviewers: [{ type: 'User', reviewer: { login: 'marcinobel', id: 7283716, url: 'x' } }],
          }],
        },
      ],
    },
    branchPolicies: { gate: [{ id: 1, node_id: 'x', name: 'develop', type: 'branch' }, { id: 2, node_id: 'x', name: 'graph', type: 'branch' }] },
    actions: { enabled: true, allowed_actions: 'all', sha_pinning_required: false },
    workflow: { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false },
    forkApproval: { approval_policy: 'all_external_contributors' },
    immutable: { enabled: true, enforced_by_owner: false },
  }
}

const ok = (value) => ({ status: 0, stdout: JSON.stringify(value), stderr: '' })
const notFound = (message) => ({ status: 1, stdout: JSON.stringify({ message, status: '404' }), stderr: `gh: ${message} (HTTP 404)` })

/** A fake `gh`: answers the read-only calls the check makes from `state`; records every call. */
function fakeGh(state, calls = []) {
  return (args) => {
    calls.push(args)
    if (args[1] === 'graphql') {
      const branch = args.find((a) => a.startsWith('branch=')).slice('branch='.length)
      const config = state.mergeQueue[branch]
      return ok({ data: { repository: { mergeQueue: config ? { configuration: config } : null } } })
    }
    if (args[1] === '--paginate') {
      return { status: 0, stdout: state.rulesets.map((r) => JSON.stringify({ id: r.id, name: r.name })).join('\n') + '\n', stderr: '' }
    }
    const path = args[1].slice(`repos/${REPO}/`.length)
    let m
    if ((m = /^rulesets\/(\d+)$/.exec(path))) return ok(state.rulesets.find((r) => r.id === Number(m[1])))
    if ((m = /^branches\/([^/]+)\/protection$/.exec(path))) {
      return state.protection[m[1]] ? ok(state.protection[m[1]]) : notFound('Branch not protected')
    }
    if (path === 'environments?per_page=100') return ok(state.environments)
    if ((m = /^environments\/([^/]+)\/deployment-branch-policies/.exec(path))) {
      return ok({ total_count: 2, branch_policies: state.branchPolicies[decodeURIComponent(m[1])] ?? [] })
    }
    if (path === 'actions/permissions') return ok(state.actions)
    if (path === 'actions/permissions/workflow') return ok(state.workflow)
    if (path === 'actions/permissions/fork-pr-contributor-approval') return ok(state.forkApproval)
    if (path === 'immutable-releases') return ok(state.immutable)
    return notFound('Not Found')
  }
}

const expected = loadExpected()
const drift = (state) => diffSettings(expected, readLive(createReader(REPO, fakeGh(state)), expected))

describe('expected-settings file', () => {
  it('reads exactly as js-yaml reads it', () => {
    const text = readFileSync(SETTINGS_FILE, 'utf8')
    expect(parseContractYaml(text, { scalar: parseSettingsScalar })).toEqual(yaml.load(text))
  })

  it('names the five rulesets by id', () => {
    expect(Object.values(expected.rulesets).map((r) => r.id).sort()).toEqual([17762300, 17762301, 29620190, 29620191, 29620201])
  })
})

describe('parseSettingsScalar', () => {
  it.each([
    ['true', true],
    ['false', false],
    ['[]', []],
    ['{}', {}],
    ['none', 'none'],
    ["'E2E (Linux, xvfb)'", 'E2E (Linux, xvfb)'],
    ['3600', 3600],
  ])('%s', (raw, want) => expect(parseSettingsScalar(raw, 1)).toEqual(want))

  it.each(['yes', 'off', 'null', '[a]'])('rejects %s with the line number', (raw) => {
    expect(() => parseSettingsScalar(raw, 9)).toThrow(/line 9/)
  })
})

describe('validateExpected', () => {
  const base = () => JSON.parse(JSON.stringify(expected))

  it('accepts the real file', () => expect(validateExpected(base())).toBeTruthy())

  it.each([
    ['an unknown top-level key', (d) => { d.extra = 1 }, /unknown key\(s\): extra/],
    ['a missing section', (d) => { delete d.actions }, /no "actions:" section/],
    ['another version', (d) => { d.version = 2 }, /unsupported settings version/],
    ['a bad repository', (d) => { d.repository = 'erfana' }, /bad repository/],
    ['a duplicate ruleset id', (d) => { d.rulesets.develop.id = 29620191 }, /listed twice/],
    ['a ruleset without an id', (d) => { delete d.rulesets.main.id }, /rulesets\.main\.id/],
    ['an unknown check source', (d) => { d.branch_protection.develop.required_status_checks.checks.gate = ['x'] }, /unknown app/],
    ['a check source that is not a list', (d) => { d.rulesets.main.rules.required_status_checks.required_status_checks.github_actions = 'Lint' }, /list of check names/],
    ['an app named "any"', (d) => { d.apps.any = 1 }, /apps\.any/],
  ])('rejects %s', (_, mutate, error) => {
    const doc = base()
    mutate(doc)
    expect(() => validateExpected(doc)).toThrow(error)
  })
})

describe('checksBySource', () => {
  it('groups by app name, "any" for no source and app-<id> for an unknown app', () => {
    const list = [{ context: 'A', app_id: GHA }, { context: 'B', app_id: null }, { context: 'C', app_id: 7 }, { context: 'D' }]
    expect(checksBySource(list, 'app_id', { github_actions: GHA })).toEqual({ github_actions: ['A'], any: ['B', 'D'], 'app-7': ['C'] })
  })

  it('is empty for no checks', () => expect(checksBySource(undefined, 'app_id', {})).toEqual({}))
})

describe('flatten', () => {
  it('sorts plain lists and keeps empty blocks as leaves', () => {
    expect(Object.fromEntries(flatten({ a: { b: ['y', 'x'], c: {}, d: [] }, e: null }))).toEqual({
      'a.b': '["x", "y"]', 'a.c': '{}', 'a.d': '[]', e: 'null',
    })
  })
})

describe('drift against a fake gh', () => {
  it('finds no drift when GitHub matches the file', () => {
    expect(drift(liveState())).toEqual([])
  })

  it('only reads: every call is a GET or a GraphQL query', () => {
    const calls = []
    readLive(createReader(REPO, fakeGh(liveState(), calls)), expected)
    expect(calls.length).toBeGreaterThan(10)
    for (const args of calls) {
      expect(args).not.toContain('-X')
      expect(args).not.toContain('--method')
      expect(args).not.toContain('--input')
      if (args[1] === 'graphql') expect(args.find((a) => a.startsWith('query='))).toMatch(/^query=query\(/)
    }
  })

  it('reports a switched setting', () => {
    const state = liveState()
    state.protection.main.enforce_admins.enabled = false
    expect(drift(state)).toEqual([
      { path: 'branch_protection.main.enforce_admins', kind: 'changed', expected: 'true', live: 'false' },
    ])
  })

  it('reports a dropped required check', () => {
    const state = liveState()
    state.protection.develop.required_status_checks.checks.pop()
    const [d] = drift(state)
    expect(d.path).toBe('branch_protection.develop.required_status_checks.checks.github_actions')
    expect(d.expected).toContain('E2E (Linux, xvfb)')
    expect(d.live).not.toContain('E2E')
  })

  it('reports a check whose source changed to "any"', () => {
    const state = liveState()
    state.rulesets[3].rules[2].parameters.required_status_checks[0].integration_id = null
    expect(drift(state).map((d) => d.path)).toEqual([
      'rulesets.main.rules.required_status_checks.required_status_checks.any',
      'rulesets.main.rules.required_status_checks.required_status_checks.github_actions',
    ])
  })

  it('reports a bypass actor, a removed rule and a disabled ruleset', () => {
    const state = liveState()
    state.rulesets[1].bypass_actors = [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }]
    state.rulesets[2].rules.pop()
    state.rulesets[4].enforcement = 'disabled'
    expect(drift(state)).toEqual([
      { path: 'rulesets.develop.bypass_actors', kind: 'changed', expected: '[]', live: '["RepositoryRole:5:always"]' },
      { path: 'rulesets.graph.rules.non_fast_forward', kind: 'missing', expected: '{}' },
      { path: 'rulesets.whisper-build-tags.enforcement', kind: 'changed', expected: '"active"', live: '"disabled"' },
    ])
  })

  it('reports a new ruleset once, and a deleted one once', () => {
    const state = liveState()
    state.rulesets.splice(4, 1, { ...state.rulesets[1], id: 99 })
    expect(drift(state)).toEqual([
      { path: 'rulesets.id-99', kind: 'unexpected', live: '(a block of settings)' },
      { path: 'rulesets.whisper-build-tags', kind: 'missing', expected: '(a block of settings)' },
    ])
  })

  it('reports removed classic protection and a removed merge queue once each', () => {
    const state = liveState()
    delete state.protection.develop
    delete state.mergeQueue.develop
    expect(drift(state)).toEqual([
      { path: 'branch_protection.develop', kind: 'changed', expected: '(a block of settings)', live: '"none"' },
      { path: 'merge_queue.develop', kind: 'changed', expected: '(a block of settings)', live: '"none"' },
    ])
  })

  it('reports classic protection added where the file says none', () => {
    const state = liveState()
    state.protection.graph = state.protection.develop
    expect(drift(state)).toEqual([
      { path: 'branch_protection.graph', kind: 'changed', expected: '"none"', live: '(a block of settings)' },
    ])
  })

  it('reports a new pull-request rule on classic protection', () => {
    const state = liveState()
    state.protection.main.required_pull_request_reviews = { url: 'x', required_approving_review_count: 1 }
    expect(drift(state)).toEqual([
      { path: 'branch_protection.main.required_pull_request_reviews.required_approving_review_count', kind: 'unexpected', live: '1' },
    ])
  })

  it('reports environment changes: reviewer removed, branch policy added, new environment', () => {
    const state = liveState()
    state.environments.environments[1].protection_rules = []
    state.branchPolicies.gate.push({ name: 'feature/*', type: 'branch' })
    state.environments.environments.push({ name: 'ci-writer', can_admins_bypass: true, protection_rules: [] })
    state.environments.total_count = 3
    expect(drift(state).map((d) => [d.path, d.kind])).toEqual([
      ['environments.ci-writer', 'unexpected'],
      ['environments.gate.branch_policies', 'changed'],
      ['environments.production-signing.protection_rules', 'changed'],
    ])
  })

  it('reports Actions, token, fork-approval and immutable-release changes', () => {
    const state = liveState()
    state.workflow.default_workflow_permissions = 'write'
    state.forkApproval.approval_policy = 'first_time_contributors'
    state.immutable.enabled = false
    state.actions.allowed_actions = 'selected'
    state.actions.selected_actions_url = 'x'
    const fake = fakeGh(state)
    const gh = (args) => (args[1] === `repos/${REPO}/actions/permissions/selected-actions`
      ? ok({ github_owned_allowed: true, patterns_allowed: [] })
      : fake(args))
    const diffs = diffSettings(expected, readLive(createReader(REPO, gh), expected))
    expect(diffs.map((d) => d.path)).toEqual([
      'actions.allowed_actions',
      'actions.default_workflow_permissions',
      'actions.fork_pr_contributor_approval',
      'actions.selected_actions',
      'immutable_releases.enabled',
    ])
  })
})

describe('createReader', () => {
  it('stops on a failure that is not the named "absent" state', () => {
    const gh = createReader(REPO, () => notFound('Not Found'))
    expect(() => gh.get('branches/develop/protection', { absent: 'Branch not protected' })).toThrow(/HTTP 404/)
  })

  it('stops on a missing right', () => {
    const gh = createReader(REPO, () => ({ status: 1, stdout: '{"message":"Resource not accessible"}', stderr: 'gh: Resource not accessible (HTTP 403)' }))
    expect(() => gh.get('immutable-releases')).toThrow(/HTTP 403/)
  })

  it('refuses a bad repository name', () => {
    expect(() => createReader('a/b; rm', () => ok({}))).toThrow(/bad repository/)
  })
})

describe('run', () => {
  it('exits 0 and says so when there is no drift', () => {
    const lines = []
    expect(run({ gh: fakeGh(liveState()), log: (l) => lines.push(l) })).toBe(0)
    expect(lines).toEqual(['Settings drift: none – qodeca/erfana matches the expected settings.'])
  })

  it('exits 1 and lists each difference', () => {
    const state = liveState()
    state.immutable.enabled = false
    const lines = []
    expect(run({ gh: fakeGh(state), log: (l) => lines.push(l) })).toBe(1)
    expect(lines).toEqual([
      'changed     immutable_releases.enabled: expected true, GitHub has false',
      'Settings drift: 1 difference(s) between qodeca/erfana and the expected settings.',
    ])
  })

  it('throws when GitHub cannot be read, so the CLI exits 2', () => {
    const gh = () => ({ status: 4, stdout: '', stderr: 'gh: To get started with GitHub CLI, please run: gh auth login' })
    expect(() => run({ gh, log: () => {} })).toThrow(/gh auth login/)
  })
})
