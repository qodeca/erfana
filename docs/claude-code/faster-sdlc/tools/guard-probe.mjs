// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Shows what the command guard does today with commands it should refuse or allow. Run: node docs/claude-code/faster-sdlc/tools/guard-probe.mjs */
import console from 'node:console'
import { checkLine } from '../../../../scripts/agent-guard/guard.mjs'

const CASES = [
  ['refuse', 'git push origin main'],
  ['refuse', 'git -c user.name=Qodeca push origin main'],
  ['refuse', 'git -C /x push origin develop'],
  ['refuse', 'git push --force origin feature/x'],
  ['allow', 'git push origin feature/x'],
  ['allow', 'gh pr create --body "Steps: a && git push origin main now"'],
]
for (const [wanted, command] of CASES) {
  const got = checkLine(command) ? 'refuse' : 'allow'
  console.log(`${got === wanted ? 'ok   ' : 'WRONG'} wanted ${wanted}, got ${got}: ${command}`)
}
