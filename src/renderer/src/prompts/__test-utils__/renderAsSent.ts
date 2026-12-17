// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { getPrompt } from '../registry'
import { promptRenderer } from '../renderer'
import { pickBrowserCaptureVariables } from '../browserCaptureFooter'
import { pickHtmlPreviewVariables } from '../htmlPreviewCapture'
import { pickMarkdownPreviewVariables } from '../markdownPreviewCapture'
import { pickEditorVariables } from '../editorCapture'
import { composePromptTemplate } from '../previewCaptureFooter'
import type { PromptVariables } from '../types'

/** The fence token every {@link renderAsSent} call uses, so a test can split at the fence lines. */
export const TEST_FENCE_TOKEN = 'fedcba9876543210fedcba9876543210'

/**
 * Render a registered template the way `executePromptTemplate` renders it:
 * its footers composed on, and only the variables its flags allow, with the
 * fenced block built from the caller's variables.
 *
 * @throws Error when no template has `id`.
 */
export function renderAsSent(id: string, variables: PromptVariables): string {
  const config = getPrompt(id)
  if (config === null) throw new Error(`missing template ${id}`)
  const picked = config.browserCapture
    ? pickBrowserCaptureVariables(variables)
    : config.htmlPreviewCapture
      ? pickHtmlPreviewVariables(variables, TEST_FENCE_TOKEN)
      : config.markdownPreviewCapture
        ? pickMarkdownPreviewVariables(variables, TEST_FENCE_TOKEN, { mutatesDocument: config.mutatesDocument === true })
        : config.editorCapture
          ? pickEditorVariables(variables, TEST_FENCE_TOKEN, { mutatesDocument: config.mutatesDocument === true })
          : variables
  return promptRenderer.render(composePromptTemplate(config.template, config), picked)
}
