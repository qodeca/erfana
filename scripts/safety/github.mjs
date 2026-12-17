// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The few GitHub REST calls the safety-system checks make, through the `gh`
 * CLI (preinstalled on GitHub runners; authenticated by GH_TOKEN there, by
 * `gh auth login` locally). `run` is injectable so tests never touch GitHub.
 *
 * Paginated lists use `--jq '.[] | @json'`, so each item arrives as one line
 * of JSON whatever the page boundaries are.
 */
import { execFileSync } from 'node:child_process'

/** Run `gh` with `args` (and optional stdin); return stdout. Throws on a non-zero exit. */
export function runGh(args, input) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    input,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'inherit'],
  })
}

function jsonLines(text) {
  return text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l))
}

export function createGitHub(repo, run = runGh) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? '')) throw new Error(`bad repository name ${JSON.stringify(repo)}`)
  const list = (path, jq) => jsonLines(run(['api', '--paginate', path, '--jq', `.[] | ${jq} | @json`]))
  return {
    /** Open PRs: { number, createdAt, isDraft, baseRefName }. */
    openPulls() {
      return list(
        `repos/${repo}/pulls?state=open&per_page=100`,
        '{number, createdAt: .created_at, isDraft: .draft, baseRefName: .base.ref, author: .user.login}',
      )
    },
    /** One PR: { number, body, headSha, isDraft, baseRefName }. */
    pull(number) {
      const jq = '{number, body, headSha: .head.sha, isDraft: .draft, baseRefName: .base.ref} | @json'
      return JSON.parse(run(['api', `repos/${repo}/pulls/${number}`, '--jq', jq]))
    },
    /**
     * Changed files of a PR: { filename, previousFilename, status, additions,
     * deletions, patch }. GitHub returns at most 3000 files; `patch` is null
     * for binary or very large diffs.
     */
    pullFiles(number) {
      return list(
        `repos/${repo}/pulls/${number}/files?per_page=100`,
        '{filename, previousFilename: .previous_filename, status, additions, deletions, patch}',
      )
    },
    /** Issue comments on a PR: { id, author, body }. */
    comments(number) {
      return list(`repos/${repo}/issues/${number}/comments?per_page=100`, '{id, author: .user.login, body}')
    },
    createComment(number, body) {
      run(['api', '-X', 'POST', `repos/${repo}/issues/${number}/comments`, '--input', '-'], JSON.stringify({ body }))
    },
    updateComment(id, body) {
      run(['api', '-X', 'PATCH', `repos/${repo}/issues/comments/${id}`, '--input', '-'], JSON.stringify({ body }))
    },
  }
}
