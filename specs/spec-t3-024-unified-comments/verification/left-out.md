<!-- SPDX-License-Identifier: GPL-3.0-only -->
<!-- SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o. -->

# Left out

P1 changes of comments-v2 that are not built, each with its reason and what the user sees instead (024-FR-018, 024-AC-019). Each row is listed in the pull request.

| Item | Reason | What the user sees instead |
|---|---|---|
| C-18 – non-modal anchored window in Markdown | Built, then withdrawn in #530 (slice 7): the owner's Select mode UAT asked for one comment dialog everywhere (UAT 3; [select-mode UAT design](../../../docs/designs/2026-12-13-select-mode-uat/2026-12-13-select-mode-uat.html), rows A8, D4 and D6). The docked, non-modal Markdown window – margin placement, edge tab, F6 between window and preview, outside click kept – was removed with its placement code and its `C-18` tests. | The same centred modal prompt dialog as the HTML Preview, in both previews: `aria-modal`, focus stays inside, Esc closes, and on close focus returns to the page the window was opened from. Covered by the "one centred dialog in both previews (#530 slice 7, replaces C-18 docking)" tests in `src/renderer/src/components/Comments/CommentWindow.v2.threads.test.tsx`. |
