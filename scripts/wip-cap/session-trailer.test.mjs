// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HOOK_SHIM, addTrailer, hasContent, install, sessionId } from './session-trailer.mjs'

const SCRIPT = fileURLToPath(new URL('./session-trailer.mjs', import.meta.url))
const ID = 'd5b0dfce-50cb-405b-a397-f121389dae5f'

describe('session trailer', () => {
  let dir
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'session-trailer-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })
  const msg = (text) => {
    const file = path.join(dir, 'COMMIT_EDITMSG')
    writeFileSync(file, text)
    return file
  }

  it('takes the id only from a Claude Code session, and only a safe one', () => {
    expect(sessionId({ CLAUDE_CODE_SESSION_ID: ID })).toBe(ID)
    expect(sessionId({})).toBeNull()
    expect(sessionId({ CLAUDE_CODE_SESSION_ID: '  ' })).toBeNull()
    expect(sessionId({ CLAUDE_CODE_SESSION_ID: 'a\nSigned-off-by: x' })).toBeNull()
    expect(sessionId({ CLAUDE_CODE_SESSION_ID: 'x'.repeat(129) })).toBeNull()
  })

  it('treats a message of comments and blank lines as empty', () => {
    expect(hasContent('\n# Please enter\n\n')).toBe(false)
    expect(hasContent('fix: a\n# comment')).toBe(true)
  })

  it('adds the line after the existing trailers and before the comments', () => {
    const file = msg('feat: x\n\nbody\n\nCo-Authored-By: A <a@b>\n# Please enter the commit message\n')
    expect(addTrailer(file, { CLAUDE_CODE_SESSION_ID: ID })).toBe('added')
    expect(readFileSync(file, 'utf8')).toBe(
      `feat: x\n\nbody\n\nCo-Authored-By: A <a@b>\nClaude-Session: ${ID}\n# Please enter the commit message\n`,
    )
  })

  it('keeps an existing Claude-Session line as it is', () => {
    const text = 'feat: y\n\nClaude-Session: https://claude.ai/code/session_1\n'
    const file = msg(text)
    expect(addTrailer(file, { CLAUDE_CODE_SESSION_ID: ID })).toBe('added')
    expect(readFileSync(file, 'utf8')).toBe(text)
  })

  it('does nothing outside a session or on an empty message', () => {
    const calls = []
    const run = (...a) => calls.push(a)
    expect(addTrailer(msg('fix: a\n'), {}, run)).toBe('no-session')
    expect(addTrailer(msg('# only comments\n'), { CLAUDE_CODE_SESSION_ID: ID }, run)).toBe('empty-message')
    expect(calls).toEqual([])
  })

  it('never fails the commit: a git error is a warning and exit 0', () => {
    const r = spawnSync(process.execPath, [SCRIPT, path.join(dir, 'missing')], {
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_CODE_SESSION_ID: ID },
    })
    expect(r.status).toBe(0)
    expect(r.stderr).toMatch(/no Claude-Session line added/)
  })

  it('installs the shim once and refuses to replace a different hook', () => {
    const hooks = path.join(dir, 'hooks')
    expect(install(hooks)).toBe('installed')
    expect(readFileSync(path.join(hooks, 'prepare-commit-msg'), 'utf8')).toBe(HOOK_SHIM)
    expect(install(hooks)).toBe('already-installed')
    writeFileSync(path.join(hooks, 'prepare-commit-msg'), '#!/bin/sh\necho mine\n')
    expect(() => install(hooks)).toThrow(/different hook/)
  })
})
