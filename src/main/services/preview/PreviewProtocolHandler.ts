// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `erfana-preview://` protocol handler (Issue #74, work item 20; design §2.4,
 * §2.5, §2.6 / GHSA-4p4r-m79c-wq3v).
 *
 * `attach` registers a `protocol.handle` listener ON THE PASSED PARTITION
 * SESSION — never the global `protocol` — so a previewed page's local reads are
 * served only inside its own sealed, in-memory session. The returned function
 * detaches the handler.
 *
 * The handler implements design §2.4's request→response algorithm exactly, in
 * this order: parse the URL (404 on malformed) → method GET/HEAD (405) →
 * empty port + userinfo (404) → `registry.resolve(hostname)` (404 on an
 * unknown/revoked token) → `decodeURIComponent` each path segment (400 on a
 * `URIError`) → `resolveConfined` (which owns steps 6–9: safe-segment,
 * realpath confinement and the bounded read, mapping to 400/403/404/413) →
 * `unsupported-asset-type` badge on a MIME fallthrough for a `script`/`style`
 * request (still 200) → `buildResponseHeaders(contentType, entry.csp)` as
 * the SINGLE CSP application site → `new Response(body, { headers })`.
 *
 * The request KIND (issue #124 WI-12, design part 2 §2.2) comes from the
 * session's request-kind ledger, never from the request: `protocol.handle` sees
 * no `sec-fetch-dest` and an empty `destination` (spike S1), so the header read
 * this handler used to do returned `''` in the real app and its document and
 * asset-type badges never fired. The request filter notes each preview-scheme
 * URL with webRequest's `resourceType`; the handler takes that note once per
 * request. What a refusal records depends on the kind: the page's own document
 * is badged on the page it belongs to (`recordDocumentFailure` – the page main
 * is loading, which still commits with its error status, S15); a frame's
 * document is listed as a frame refusal on the page on screen; any other
 * subresource is left to the page's console. An unknown kind badges nothing –
 * the bytes and the confinement never depend on it.
 *
 * `buildResponseHeaders` throws `PREVIEW_CSP_INVALID` on an empty or unwired
 * CSP; the handler catches it, records a `csp-missing` failure entry and
 * returns 500 rather than shipping a page with no sandbox (design §1.1, §2.6).
 *
 * HTML Preview comments (docs/designs/comments/html-preview-comments.md §4.2, §6): when
 * the session carries a comment context, step 12 asks it for the body. It
 * serves an instrumented COPY of a page – an element token on every eligible
 * start tag – only for a document load of an `.html` file that comments are
 * expected for, and the raw bytes otherwise (`comments/commentInstrumentation.ts`).
 * The file on disk is never written, and the CSP is the same either way.
 *
 * Trust model: the request URL is untrusted DATA. It is parsed, decoded,
 * confined and served — never executed, and NO requested path, decoded segment,
 * filename, query string or request header ever reaches a response header value
 * (design §2.6). Response header values are compile-time literals plus the CSP,
 * which is authored solely by `buildPreviewCsp`.
 */

import type { Session } from 'electron'
import { AppError, ErrorCode } from '../../../shared/errors'
import { PREVIEW } from '../../../shared/constants'
import { logger } from '../LoggingService'
import { redactedLogError } from '../../utils/redactUserInput'
import type { PreviewFailureInput, PreviewFailureType } from '../../../shared/ipc/preview-types'
import type { PreviewFrameRefusalType } from './previewFrameRefusals'
import type { PreviewCommentServing } from './comments/commentInstrumentation'
import { resolveConfined, type PreviewResolveResult } from './previewPathResolve'
import {
  requestClassOf,
  requestKind,
  type PreviewRequestKind,
  type PreviewRequestKindLedger
} from './PreviewRequestKindLedger'
import {
  buildResponseHeaders,
  isKnownAssetType,
  mimeForExtension
} from './previewResponseHeaders'

/**
 * The local scheme (design §2.1). Declared as a literal rather than imported
 * from `previewScheme.ts` (item 9): item 20's dependency set is {11,13,14,15}
 * and does NOT include item 9, so declaring it here keeps the graph compilable
 * at each step and avoids a runtime `electron` import for a constant string. The
 * value is the shared URL-scheme contract; changing it is a coordinated change.
 */
const PREVIEW_SCHEME = 'erfana-preview'

/**
 * The subset of a resolved `PreviewRootEntry` (design §1.1) the handler needs.
 *
 * ASSUMPTION: `PreviewRootRegistry.ts` (item 14, built in parallel) is not yet
 * present, so its `PreviewRootEntry` type cannot be imported. This local mirror
 * matches the §1.1 declaration (`realRoot` + `csp`, both readonly). When item 14
 * lands, replace this with an import of its `PreviewRootEntry`.
 */
export interface PreviewRootEntryLike {
  readonly realRoot: string
  readonly csp: string
}

/**
 * Everything the handler needs from the rest of the feature, injected so the
 * handler stays free of a direct dependency on the registry (item 14) and the
 * failure log (item 15) implementations.
 */
export interface PreviewProtocolContext {
  /**
   * Resolve a URL host (the opaque root token) to its entry, or `null` for an
   * unknown or revoked token — a revoked token yields 404, not 403 (design §2.1).
   */
  resolve(token: string): PreviewRootEntryLike | null
  /**
   * Record a diagnostic on the page on screen: a subresource's `csp-missing`,
   * read-budget shed or `unsupported-asset-type`.
   */
  recordFailure(input: PreviewFailureInput): void
  /**
   * Record why a MAIN-FRAME document was not served, on the page that document
   * belongs to – the page main is loading, else the page on screen (the page
   * scopes' `forMainDocument()`, issue #124 WI-29). A refused page still
   * commits, with its error status (S15), so its badge must outlive the page it
   * replaces.
   */
  recordDocumentFailure(input: PreviewFailureInput): void
  /** List a refused frame document on the page on screen, one entry per address. */
  recordFrameRefusal(type: PreviewFrameRefusalType, address: string): void
  /** The session's request-kind notes, left by the request filter (S1). */
  readonly ledger: Pick<PreviewRequestKindLedger, 'take'>
  /**
   * HTML Preview comments for this session: picks the body of a served
   * document and is disposed with the handler. Absent: every body is raw.
   */
  readonly comments?: Pick<PreviewCommentServing, 'bodyFor' | 'dispose'>
}

/** Build a bodyless error response for a non-2xx status (no CSP, no leak). */
function errorResponse(status: number, headers?: Record<string, string>): GlobalResponse {
  return new Response(null, { status, headers })
}

/** Acquire/release token pair bounding concurrent work. */
export interface ConcurrencyLimiter {
  /** `false` when the wait queue is full and nothing was acquired. */
  acquire(): Promise<boolean>
  release(): void
}

/**
 * A PROCESS-WIDE bound on how many asset reads buffer at once, with a bounded
 * wait queue.
 *
 * Each read is capped at `MAX_ASSET_BYTES`, so limiting concurrency bounds the
 * peak main-process memory a hostile page can force. The bound is global rather
 * than per session (sd-074b §4.7): with several previews live, a per-session
 * limit multiplies by the number of previews, which is exactly the amplification
 * it was meant to prevent.
 *
 * The queue is bounded because a global limiter with an unbounded queue lets one
 * page park every other preview's reads indefinitely. Over the queue bound the
 * request is shed with 503 and recorded as a failure, so the user sees a badge
 * entry instead of a page that silently never finishes loading.
 *
 * The token is handed straight to the next waiter on release, so the active
 * count can never exceed `max`.
 */
export function createConcurrencyLimiter(max: number, maxQueued: number): ConcurrencyLimiter {
  let active = 0
  const waiters: Array<() => void> = []
  return {
    async acquire(): Promise<boolean> {
      if (active < max) {
        active += 1
        return true
      }
      if (waiters.length >= maxQueued) {
        return false
      }
      await new Promise<void>((resolve) => waiters.push(resolve))
      // The token was handed over by release(); `active` already counts it.
      return true
    },
    release(): void {
      const next = waiters.shift()
      if (next) {
        next() // hand the slot to the next waiter; active stays the same
      } else {
        active -= 1
      }
    }
  }
}

/**
 * The limiter every preview session shares. Module scope is deliberate: the
 * point of §4.7 is that the bound does NOT scale with the number of previews.
 */
const sharedAssetReadLimiter = createConcurrencyLimiter(
  PREVIEW.MAX_CONCURRENT_ASSET_READS,
  PREVIEW.MAX_QUEUED_ASSET_READS
)

/**
 * Record a diagnostic about the request itself: a main-frame document's goes
 * to the page that document belongs to, anything else to the page on screen.
 */
function recordForRequest(
  kind: PreviewRequestKind,
  ctx: PreviewProtocolContext,
  input: PreviewFailureInput
): void {
  if (kind === 'document') {
    ctx.recordDocumentFailure(input)
  } else {
    ctx.recordFailure(input)
  }
}

/**
 * The frame form of a resolver refusal (part 2 §2.2), or `null` for a reason a
 * frame entry has no form for.
 */
function frameRefusalType(reason: PreviewFailureType): PreviewFrameRefusalType | null {
  switch (reason) {
    case 'path-escape':
      return 'frame-escape'
    case 'excluded-path':
      return 'frame-excluded'
    case 'missing-local-file':
    case 'asset-too-large':
      return reason
    default:
      return null
  }
}

/**
 * Record why the resolver refused a request. The ENTRY document failing to
 * resolve used to leave no trace (a blank preview, no badge); a frame's
 * document is listed once per address, and so is a secret file, whatever asked
 * for it. A missing image, stylesheet or script is not recorded, and nothing else badges it either: the console classifier
 * (`previewConsoleClassify.ts`) takes only uncaught errors and unresolved module
 * specifiers, so a broken `<img>` leaves no badge entry – by design (#124).
 */
function recordRefusal(
  kind: PreviewRequestKind,
  ctx: PreviewProtocolContext,
  pathname: string,
  reason: PreviewFailureType
): void {
  if (kind === 'document') {
    ctx.recordDocumentFailure({
      type: reason,
      resourceUrlOrHost: pathname,
      reasonCode:
        reason === 'missing-local-file'
          ? ErrorCode.PREVIEW_LOCAL_FILE_MISSING
          : ErrorCode.PREVIEW_LINK_BLOCKED
    })
    return
  }
  // Every refused secret is listed (026-FR-003), whatever asked for it. Through
  // the per-address set, so a page that asks in a loop cannot flood the badge.
  if (reason === 'secret-file') {
    ctx.recordFrameRefusal('secret-file', pathname)
    return
  }
  const frameType = kind === 'iframe' ? frameRefusalType(reason) : null
  if (frameType !== null) {
    ctx.recordFrameRefusal(frameType, pathname)
  }
}

/**
 * The request→response algorithm of design §2.4, wrapped so that any unexpected
 * throw (a rejection from `resolveConfined`, `mimeForExtension`, `new Response`,
 * …) becomes a bodyless 500 with no diagnostic leak, rather than escaping to
 * `protocol.handle` as an unlabelled network failure.
 */
async function handleRequest(
  request: GlobalRequest,
  ctx: PreviewProtocolContext,
  limiter: ConcurrencyLimiter
): Promise<GlobalResponse> {
  try {
    return await handleRequestInner(request, ctx, limiter)
  } catch (error) {
    // A Node error quotes the path it failed on; the logged copy has it cut.
    logger.error('Preview protocol handler error', redactedLogError(error))
    return errorResponse(500)
  }
}

/**
 * Steps 6–9 again, for a document whose bytes were lent to the comment parse
 * worker and lost with it (a timeout or a crash – `bodyFor` answers
 * `undefined`): the same confined read under the same limiter, served raw.
 * `undefined` when the file cannot be read now.
 */
async function rereadRaw(
  realRoot: string,
  segments: readonly string[],
  limiter: ConcurrencyLimiter
): Promise<Buffer | undefined> {
  if (!(await limiter.acquire())) return undefined
  try {
    const again = await resolveConfined(realRoot, segments)
    return again.ok ? again.body : undefined
  } finally {
    limiter.release()
  }
}

/** The request→response algorithm of design §2.4. */
async function handleRequestInner(
  request: GlobalRequest,
  ctx: PreviewProtocolContext,
  limiter: ConcurrencyLimiter
): Promise<GlobalResponse> {
  // The request's kind, from the note the request filter left (S1). Taken
  // first and exactly once, whatever the outcome below, so the ledger's queue
  // for this URL stays in step with the requests that reach the handler. Only
  // a note of the request's own class matches: a document load carries no
  // `user-agent` header, a fetch or subresource always does (S1e).
  const requestClass = requestClassOf(request.headers as Headers | undefined)
  const noteType = ctx.ledger.take(request.url, requestClass)
  const kind = requestKind(noteType)

  // Step 1: parse the URL. A URL the platform cannot parse is a 404.
  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return errorResponse(404)
  }

  // Step 2: only GET and HEAD are served.
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return errorResponse(405, { Allow: 'GET, HEAD' })
  }

  // Step 3: no port, no userinfo — a port or credentials in the authority is a
  // malformed preview URL (design §2.3).
  if (url.port !== '' || url.username !== '' || url.password !== '') {
    return errorResponse(404)
  }

  // Step 4: resolve the opaque root token. Unknown/revoked ⇒ 404, never 403.
  const entry = ctx.resolve(url.hostname)
  if (!entry) {
    return errorResponse(404)
  }

  // Step 5: decode each non-empty path segment. A malformed percent-escape
  // (URIError) is a 400.
  const rawSegments = url.pathname.split('/').filter((segment) => segment.length > 0)
  let segments: string[]
  try {
    segments = rawSegments.map((segment) => decodeURIComponent(segment))
  } catch {
    // A path that cannot be decoded cannot be checked against the block list (026-FR-004)
    recordRefusal(kind, ctx, url.pathname, 'secret-file')
    return errorResponse(400)
  }

  // Steps 6–9: safe-segment check, realpath confinement and the bounded read
  // live in `resolveConfined`, which maps every failure to its §2.4 status. The
  // buffering read runs under a per-session concurrency bound so many large
  // in-repo assets fetched at once cannot exhaust main-process memory.
  if (!(await limiter.acquire())) {
    // Shed rather than queue without bound: a page that asks for hundreds of
    // assets at once must not stall every other preview (sd-074b §4.7).
    recordForRequest(kind, ctx, {
      type: 'network-error',
      resourceUrlOrHost: segments.join('/'),
      reasonCode: ErrorCode.PREVIEW_READ_BUDGET_EXCEEDED
    })
    return errorResponse(503)
  }
  let resolved: PreviewResolveResult
  try {
    resolved = await resolveConfined(entry.realRoot, segments)
  } finally {
    limiter.release()
  }
  if (!resolved.ok) {
    // The resolver already names the reason; what gets recorded depends on
    // what the request was.
    recordRefusal(kind, ctx, url.pathname, resolved.reason)
    return errorResponse(resolved.status)
  }

  // Step 10: a MIME fallthrough (octet-stream) for a script/style request is
  // the "needs a bundler" case (AC7). Badge it, but still serve the bytes (200).
  if (!isKnownAssetType(resolved.ext) && (kind === 'script' || kind === 'style')) {
    ctx.recordFailure({
      type: 'unsupported-asset-type',
      resourceUrlOrHost: url.pathname,
      reasonCode: ErrorCode.UNKNOWN_ERROR
    })
  }

  // Step 11: the SINGLE CSP application site. An empty or unwired CSP throws
  // PREVIEW_CSP_INVALID ⇒ 500 + a `csp-missing` badge, never an unprotected page.
  let headers: Record<string, string>
  try {
    headers = buildResponseHeaders(mimeForExtension(resolved.ext), entry.csp)
  } catch (error) {
    // Only an invalid/unwired CSP is the `csp-missing` case. Any OTHER throw is
    // unexpected and re-thrown to the outer catch-all (a bodyless 500), so it is
    // never mislabelled as a CSP failure.
    if (!(error instanceof AppError) || error.code !== ErrorCode.PREVIEW_CSP_INVALID) {
      throw error
    }
    recordForRequest(kind, ctx, {
      type: 'csp-missing',
      resourceUrlOrHost: url.pathname,
      reasonCode: ErrorCode.PREVIEW_CSP_INVALID
    })
    return errorResponse(500)
  }

  // Step 12: serve the confined bytes with the header set built above – or,
  // for a page that comments are expected for, its instrumented copy (the
  // comment context never throws; any failure there serves the raw bytes,
  // read again when the parse worker they were lent to lost them). A
  // Node `Buffer` is a valid `BodyInit` at runtime (undici accepts a
  // `Uint8Array`), but its `Buffer<ArrayBufferLike>` static type does not
  // satisfy the DOM lib's `BufferSource<ArrayBuffer>` union member, so the
  // value is cast to `BodyInit`.
  const body =
    ctx.comments === undefined
      ? resolved.body
      : ((await ctx.comments.bodyFor({
          body: resolved.body,
          ext: resolved.ext,
          realPath: resolved.realPath,
          method: request.method,
          noteType,
          requestClass
        })) ?? (await rereadRaw(entry.realRoot, segments, limiter)))
  if (body === undefined) return errorResponse(503)
  return new Response(body as unknown as BodyInit, { status: 200, headers })
}

/**
 * Register the preview protocol handler on `session`'s own protocol and return a
 * detach function.
 *
 * The registration is on `session.protocol.handle`, NOT the global
 * `protocol.handle`: the sealed preview partition is the only place these local
 * reads are served (design §0, §2.5).
 */
export function attach(session: Session, ctx: PreviewProtocolContext): () => void {
  // The limiter is SHARED across sessions: a per-session bound would multiply by
  // the number of live previews (sd-074b §4.7).
  session.protocol.handle(PREVIEW_SCHEME, (request) =>
    handleRequest(request, ctx, sharedAssetReadLimiter)
  )
  return () => {
    session.protocol.unhandle(PREVIEW_SCHEME)
    // The session's token tables live exactly as long as its handler.
    ctx.comments?.dispose()
  }
}
