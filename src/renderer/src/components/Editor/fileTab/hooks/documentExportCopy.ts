// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Words of a PDF or Word export that stops because the newest text cannot be exported. */

/** Why an export stops before it starts. */
export type ExportStop = 'blocked' | 'several' | 'failed' | 'behind'

/** The title of the message about an export that did not happen. */
export const EXPORT_FAILED_TITLE = 'Export failed'

/** What the message says, for the file with this name. */
export const EXPORT_STOP_COPY: Readonly<Record<ExportStop, (fileName: string) => string>> = {
  blocked: (fileName) => `Your changes to ${fileName} cannot be saved yet. Follow the notice in its source code tab, then export again.`,
  several: (fileName) => `${fileName} has unsaved changes in more than one source code tab. Save the one you want to keep, then export again.`,
  failed: (fileName) => `Your changes to ${fileName} could not be saved. Save them in its source code tab, then export again.`,
  behind: (fileName) => `The preview does not show the newest text of ${fileName} yet. Wait a moment, then export again. If this repeats, close the preview and open it again.`
}
