// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Shows what the command guard does with six commands. The old guard gave 4 wrong answers; the full list is in scripts/agent-guard/cases.json. Run: node docs/claude-code/faster-sdlc/tools/guard-probe.mjs */
import console from 'node:console'
import { judgeLine } from '../../../../scripts/agent-guard/guard.mjs'

const CASES = [
  ['ask', 'git push origin main'],
  ['ask', 'git -c user.name=Qodeca push origin main'],
  ['ask', 'git -C /x push origin develop'],
  ['refuse', 'git push --force origin feature/x'],
  ['allow', 'git push origin feature/x'],
  ['allow', 'gh pr create --body "Steps: a && git push origin main now"'],
]
for (const [wanted, command] of CASES) {
  const got = judgeLine(command)?.decision ?? 'allow'
  console.log(`${got === wanted ? 'ok   ' : 'WRONG'} wanted ${wanted}, got ${got}: ${command}`)
}
