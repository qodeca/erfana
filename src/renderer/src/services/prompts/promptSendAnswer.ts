// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What a prompt dialog's send answers (#530 slice 6), in the services layer
 * with the send that produces it (`guardedPromptSend.ts`); the dialog
 * (`components/Dialog/types.ts`) reads it from here (QG-6).
 *
 * - `null` – it went: the dialog closes and the draft is cleared;
 * - `{ error }` – refused: the dialog stays open with the words kept and the
 *   error under the field (#dialog-send-error);
 * - `{ keepDraft: true }` – nothing was sent and the host closed the dialog
 *   (the browser's held capture went stale, plan D32): the draft is kept for
 *   the next dialog.
 */
export type PromptSendAnswer = { readonly error: string } | { readonly keepDraft: true } | null
