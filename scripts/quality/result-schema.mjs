// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The result file of every engine-switch quality run (engine PLAN M1, task Q1
 * in `docs/engine/plan/05-quality-a11y-ime.md`).
 *
 * Every file starts with an **identity block** (plan § 3.3 rule 1): which
 * configuration ran (C0 stock 44 + native view, C1 own engine + `<webview>`,
 * C2 own engine + native view), the engine record and versions, the OS, the app
 * version, and the desktop state (`screenLocked`, `frontApp`, rule 2). Our own
 * Electron build reports the same `process.versions` as stock, so the identity
 * is what tells two runs apart.
 *
 * The schema is strict about the identity and the envelope and open about
 * `data` (each row records its own raw numbers). One rule is enforced here, not
 * left to the reader: a run whose identity contradicts its configuration, or
 * that ran on a locked screen, can only be recorded with the verdict `void`
 * ("a run whose identity does not match the expected config is void").
 *
 * CLI: `node scripts/quality/validate-results.mjs <file.json>…`. This module
 * has no `import.meta`, because Playwright loads it through its CommonJS
 * transform.
 */
import { z } from 'zod'

export const RESULT_SCHEMA_ID = 'erfana.quality-result'
export const RESULT_SCHEMA_VERSION = 1

/** C0 today (stock 44, native view), C1 target (own engine, `<webview>`), C2 own engine with the native view (plan § 3.1). */
export const CONFIGS = /** @type {const} */ (['C0', 'C1', 'C2'])
/** OS keys as the evidence file names use them (`<os>-<config>-<row>.json`). */
export const OS_KEYS = /** @type {const} */ (['mac', 'win', 'lin'])
export const VERDICTS = /** @type {const} */ (['pass', 'fail', 'recorded', 'void'])

/** What each configuration must run on (plan § 3.1). */
const CONFIG_RULES = {
  C0: { engine: 'stock', tabEngine: 'view' },
  C1: { engine: 'own', tabEngine: 'webview' },
  C2: { engine: 'own', tabEngine: 'view' }
}

/** Row ids of plan § 4 (A12, K0, K1, W3, P9 …) plus a lower-case variant suffix (`K8b`). */
const ROW_RE = /^[AKPW]\d{1,2}[a-z]?$/
const SHA256_RE = /^[0-9a-f]{64}$/
const VERSION_RE = /^\d+\.\d+\.\d+/

const nullableString = z.string().min(1).nullable()

export const identitySchema = z
  .object({
    config: z.enum(CONFIGS),
    /** The page engine the run actually saw (DOM probe), not the one it asked for. */
    tabEngine: z.enum(['view', 'webview']),
    engine: z
      .object({
        kind: z.enum(['own', 'stock']),
        tag: nullableString,
        sha256: z.string().regex(SHA256_RE).nullable(),
        reason: z.string().min(1)
      })
      .strict(),
    versions: z
      .object({
        electron: z.string().regex(VERSION_RE),
        chrome: z.string().regex(VERSION_RE),
        node: z.string().regex(VERSION_RE),
        v8: z.string().min(1)
      })
      .strict(),
    os: z
      .object({
        key: z.enum(OS_KEYS),
        platform: z.enum(['darwin', 'win32', 'linux']),
        arch: z.string().min(1),
        release: z.string().min(1),
        /** Marketing version where the OS gives one (`sw_vers`, `ver`), else null. */
        version: nullableString
      })
      .strict(),
    app: z.object({ version: z.string().regex(VERSION_RE), commit: z.string().regex(/^[0-9a-f]{7,40}$/).nullable() }).strict(),
    /** A `<webview>` shadow root holds Surface Embed's `<embed>`; null when no `<webview>` was probed. */
    surfaceEmbedPresent: z.boolean().nullable(),
    /** The outline CDP command (fix 4) answered; null when not probed. */
    outlineCdpPresent: z.boolean().nullable(),
    /** Null only where the OS gave no answer. */
    screenLocked: z.boolean().nullable(),
    frontApp: nullableString,
    capturedAt: z.iso.datetime()
  })
  .strict()

/**
 * Where an identity contradicts its configuration or its own record. Empty
 * when the identity is consistent.
 *
 * @param {z.infer<typeof identitySchema>} identity
 * @returns {string[]}
 */
export function identityProblems(identity) {
  const problems = []
  const rule = CONFIG_RULES[identity.config]
  if (identity.engine.kind !== rule.engine) problems.push(`${identity.config} needs the ${rule.engine} engine, the run had ${identity.engine.kind}`)
  if (identity.tabEngine !== rule.tabEngine) problems.push(`${identity.config} needs the ${rule.tabEngine} tab engine, the run had ${identity.tabEngine}`)
  if (identity.engine.kind === 'own' && (identity.engine.tag === null || identity.engine.sha256 === null)) {
    problems.push('an own engine needs its lock tag and zip SHA-256')
  }
  if (identity.engine.kind === 'stock' && (identity.engine.tag !== null || identity.engine.sha256 !== null)) {
    problems.push('a stock engine carries no own tag or SHA-256')
  }
  if (identity.tabEngine === 'webview' && identity.surfaceEmbedPresent !== true) {
    problems.push('a <webview> run must show Surface Embed present')
  }
  const platformOs = { darwin: 'mac', win32: 'win', linux: 'lin' }[identity.os.platform]
  if (platformOs !== identity.os.key) problems.push(`os.key ${identity.os.key} does not match platform ${identity.os.platform}`)
  if (identity.screenLocked === true) problems.push('the screen was locked')
  return problems
}

export const resultSchema = z
  .object({
    schema: z.literal(RESULT_SCHEMA_ID),
    schemaVersion: z.literal(RESULT_SCHEMA_VERSION),
    row: z.string().regex(ROW_RE),
    /** A scenario or case inside the row (S2, `alt-tab`), or null. */
    scenario: nullableString,
    identity: identitySchema,
    /** Where it ran: CPU, cores, memory, load (`e2e/utils/bench-stats.ts` `machine()`). */
    machine: z.record(z.string(), z.union([z.string(), z.number()])),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    /** The row's raw data – the numbers a reader re-scores from. */
    data: z.record(z.string(), z.unknown()),
    verdict: z
      .object({
        status: z.enum(VERDICTS),
        /** Why: the bar and what the run showed, or why the run is void. */
        notes: z.array(z.string().min(1))
      })
      .strict()
  })
  .strict()
  .superRefine((result, ctx) => {
    if (Date.parse(result.finishedAt) < Date.parse(result.startedAt)) {
      ctx.addIssue({ code: 'custom', path: ['finishedAt'], message: 'finishedAt is before startedAt' })
    }
    const problems = identityProblems(result.identity)
    if (problems.length > 0 && result.verdict.status !== 'void') {
      ctx.addIssue({ code: 'custom', path: ['verdict', 'status'], message: `identity problems require the verdict void: ${problems.join('; ')}` })
    }
  })

/**
 * The evidence file name of plan § 3.3 rule 5: `<os>-<config>-<row>.json`, or
 * `<os>-<row>.json` for rows not tied to one configuration (K0, W1).
 *
 * @param {{ os: string, config: string | null, row: string, suffix?: string }} parts
 * @returns {string}
 */
export function resultFileName({ os, config, row, suffix }) {
  if (!OS_KEYS.includes(/** @type {never} */ (os))) throw new Error(`unknown OS key ${os}`)
  if (config !== null && !CONFIGS.includes(/** @type {never} */ (config))) throw new Error(`unknown config ${config}`)
  if (!ROW_RE.test(row)) throw new Error(`not a row id: ${row}`)
  if (suffix !== undefined && !/^[a-z0-9-]+$/.test(suffix)) throw new Error(`suffix must be lower-case letters, digits and hyphens: ${suffix}`)
  return [os, config, row, suffix].filter((part) => part !== null && part !== undefined).join('-') + '.json'
}

/**
 * Validate a parsed result file.
 *
 * @param {unknown} value
 * @returns {{ ok: true, result: z.infer<typeof resultSchema> } | { ok: false, problems: string[] }}
 */
export function validateResult(value) {
  const parsed = resultSchema.safeParse(value)
  if (parsed.success) return { ok: true, result: parsed.data }
  return { ok: false, problems: parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`) }
}
