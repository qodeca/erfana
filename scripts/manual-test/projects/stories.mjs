// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// The project of docs/testing/manual/stories.md.

const BRIEF = `# Brief

The first paragraph of the brief.

The second paragraph of the brief.

The last paragraph of the brief.
`

export default {
  project: 'story-test',
  neededBy: 'STORY',
  git: true,
  files: {
    'brief.md': BRIEF,
    'notes/old.md': '# Old notes\n\nThe harbour opens at nine.\n'
  }
}
