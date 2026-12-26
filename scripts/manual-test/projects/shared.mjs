// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Folders that several chapters share. `outside` is beside the projects: nothing in it belongs to a project.

import { platform } from 'node:os'
import { link } from '../lib/build.mjs'

/** A folder that Erfana refuses to open. It exists on every machine and holds nothing private. */
const SYSTEM_FOLDER = platform() === 'win32' ? 'C:\\Windows' : '/etc'

export default [
  {
    project: 'outside',
    neededBy: 'TREE-S6, TERM-S5, TERM-S6, PV-S3, HP-S4',
    files: {
      'plain.md': '# Plain\n\nA file that is in no project.\n',
      'page.html': '<!doctype html><title>Outside page</title><h1>Outside page</h1>\n'
    }
  },
  { project: 'links', neededBy: 'APP-S1', files: { 'system-folder': link(SYSTEM_FOLDER) } },
  { project: 'exports', neededBy: 'EX-S1', files: {} },
  { project: 'downloads', neededBy: 'BRW-S18', files: {} }
]
