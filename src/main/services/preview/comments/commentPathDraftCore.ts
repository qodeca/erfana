// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A draft for an element named by where it sits, not by a token (#530 slice
 * 13, plan T18): the built-in browser's Add comment on a project page.
 *
 * The browser shows the file as written, with no element tokens, so its pick
 * names the element by its anchor steps (`overlayCore/htmlAnchor.ts`) – tag,
 * place among same-tag siblings and `id`, from the document element down.
 * Here the steps are walked down a fresh parse of the file: each must name an
 * element of that tag at that place, with the same `id`. Anything else – a
 * script added, moved or renamed an element on the way – means the page is
 * not the file there, and the answer is "not here" (`draft: null`): Add
 * comment greys out, with no reason line (owner, 2026-12-14). An element
 * that is found must also be one that can take a block (eligible in the
 * index: its own start tag, not in `head`).
 *
 * Then the element is drafted exactly as the HTML Preview drafts a token's
 * element (`runDraftJob`): the same placement, anchor and words. Runs in the
 * comment parse worker as the HTML kind's `pathDraft` job. Pure: no Electron,
 * no file system.
 */
import type { AnchorStep } from '../../../../shared/comments/overlayCore/htmlAnchor'
import { attributeOf, type Parse5Element } from '../../../../shared/htmlComments/htmlIndex'
import type { JobDocument } from '../../comments/commentJobDocs'
import { runDraftJob, type DraftJobResult, type DraftPickPart } from './commentDraftCore'

/** The steps' `id` as the browser's read cuts it (`PICK_STRING_MAX` in `cdpPickFunctions.ts`). */
export const PATH_DRAFT_ID_MAX_CHARS = 500

/** Draft the element the steps name. */
export interface PathDraftJob {
  readonly kind: 'pathDraft'
  /** The document element first, the element last. */
  readonly steps: readonly AnchorStep[]
  /** What the parse needs of the pick: the selected words, when the pick was for them. */
  readonly pick: DraftPickPart
}

/** The draft, or `null` when the steps name no element of the file that can take a comment. */
export interface PathDraftJobResult {
  readonly kind: 'pathDraft'
  readonly draft: DraftJobResult | null
}

type ParentNode = { readonly childNodes: readonly unknown[] }

function isElement(node: unknown): node is Parse5Element {
  return typeof node === 'object' && node !== null && 'tagName' in node
}

/** The element child of `parent` with `step`'s tag at `step`'s place, if its `id` is the step's. */
function childAt(parent: ParentNode, step: AnchorStep): Parse5Element | null {
  let seen = 0
  for (const child of parent.childNodes) {
    if (!isElement(child) || child.tagName !== step.tag) continue
    seen += 1
    if (seen < step.nth) continue
    const id = (attributeOf(child, 'id') ?? '').slice(0, PATH_DRAFT_ID_MAX_CHARS)
    return id === step.id ? child : null
  }
  return null
}

/**
 * The parse5 element `steps` name from the document down, or null at the
 * first step the file does not hold.
 */
export function elementAtSteps(document: ParentNode, steps: readonly AnchorStep[]): Parse5Element | null {
  let at: ParentNode = document
  let found: Parse5Element | null = null
  for (const step of steps) {
    found = childAt(at, step)
    if (found === null) return null
    at = found
  }
  return found
}

/** The `pathDraft` job. Never throws for a file or a page that cannot take the draft. */
export function runPathDraftJob(document: JobDocument, job: PathDraftJob): PathDraftJobResult {
  if (!document.ok) return { kind: 'pathDraft', draft: { kind: 'draft', ok: false, refusal: document.refusal } }
  const { index } = document.doc
  const node = job.steps.length === 0 ? null : elementAtSteps(index.document, job.steps)
  const el = node === null ? undefined : index.elementOf(node)
  if (el === undefined) return { kind: 'pathDraft', draft: null }
  const entry = { startOffset: el.start, tagName: el.tag, fileHash: document.hash }
  return { kind: 'pathDraft', draft: runDraftJob(document, { kind: 'draft', entry, pick: job.pick }) }
}
