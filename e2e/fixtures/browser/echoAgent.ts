// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser tests' echo stand-in agent: a program typed into the app's
 * terminal that is not a shell (so the send guard reads it as an agent) and
 * echoes every line it reads.
 *
 * macOS and Linux use `cat` with the tty's echo turned off first, so a sent
 * prompt shows once – `cat`'s copy. With echo on, the kernel echoes a pasted
 * prompt's later lines while `cat` is already writing back its earlier ones,
 * and the two copies interleave and split each other (a ~2 KB prompt split
 * the instruction about 1 in 1000 sends in a plain Linux pty, more under CI
 * load), so a count of the prompt's text could read 1 instead of 2.
 *
 * Windows uses `node`, not `cat`: under Git Bash `cat.exe` is an MSYS program
 * whose Windows parent has already exited, so main finds it only through the
 * console's process list (#723, covered by
 * `terminal-running-program-windows.e2e.ts`). A native Windows program – a real
 * agent such as `claude` or
 * `node` – keeps its parent, so `node` copying stdin to stdout reads as an
 * agent. Its console keeps its own echo of the line, so there a prompt shows
 * twice: the console's echo, then `node`'s copy.
 */
export interface EchoAgent {
  /** The command line typed into the terminal. */
  readonly command: string
  /** The process name the target status shows for it. */
  readonly name: string
  /** How many times one sent line shows in the terminal. */
  readonly copiesPerLine: number
}

export const ECHO_AGENT: EchoAgent =
  process.platform === 'win32'
    ? { command: 'node -e "process.stdin.pipe(process.stdout)"', name: 'node', copiesPerLine: 2 }
    : { command: 'stty -echo; cat', name: 'cat', copiesPerLine: 1 }
