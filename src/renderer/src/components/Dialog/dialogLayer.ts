// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The layer the app's dialogs paint at: `DialogContext` stacks each new
 * dialog one above this, and a host that renders a dialog itself (the
 * browser's Select mode prompt dialog, #530 slice 6) uses it as it is.
 */
export const DIALOG_BASE_ZINDEX = 10000
