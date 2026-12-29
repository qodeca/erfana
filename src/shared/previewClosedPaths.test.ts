// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The names no preview opens: each entry of the requirement, and each way the requirement names to spell one differently. */
import { describe, expect, it } from 'vitest'
import { closedPathReason } from './previewClosedPaths'

const ROOT = '/work/project'

describe('closedPathReason', () => {
  it.each([
    '.env', '.env.local', '.environment', '.git/config', '.git',
    'a.pem', 'a.key', 'a.p12', 'a.pfx', 'a.crt', 'a.cer', 'a.der', 'id_rsa', 'id_rsa.pub',
    '.npmrc', '.yarnrc.yml', '.netrc', '.aws/credentials', '.ssh/config'
  ])('closes %s, at the root and at depth', (rel) => {
    expect(closedPathReason(rel, ROOT)).toBe('secret')
    expect(closedPathReason(`sub/.claude/${rel}`, ROOT)).toBe('secret')
    expect(closedPathReason(`sub\\${rel.replaceAll('/', '\\')}`, ROOT)).toBe('secret')
  })

  // Not in the requirement: closed by the owner's decision of 2026-12-28
  it.each([
    '.git-credentials', '.pypirc', '.pgpass', '.vault-token', '.mcp.json', '.kube/config', '.kube/cache/token',
    '.docker/config.json', '.claude/settings.local.json', '.config/gh/hosts.yml', '.config/gcloud/credentials.db', '.config/git/credentials',
    '.config/gcloud/application_default_credentials.json',
    '.azure/msal_token_cache.json', '.gnupg/secring.gpg', '.dev.vars', '.htpasswd', '.my.cnf', '.s3cfg', '.boto',
    '.dockercfg', '.terraformrc', '.sentryclirc', '.claude/.credentials.json', '.codex/auth.json', '.vscode/mcp.json',
    '.vscode/sftp.json', '.cursor/mcp.json', '.cargo/credentials', '.cargo/credentials.toml', '.composer/auth.json',
    '.gem/credentials', '.m2/settings.xml', '.streamlit/secrets.toml', '.terraform.d/credentials.tfrc.json',
    '.bash_history', '.zsh_history', '.python_history', '.node_repl_history', '.bash_history-123.tmp', '.sh_history',
    '.history', '.zhistory', '.local/share/fish/fish_history', 'PSReadLine/ConsoleHost_history.txt', '.zsh_sessions/a.history',
    'id_dsa', 'id_ecdsa', 'id_ed25519', 'id_ed25519_work', 'id_ecdsa.bak',
    // Added after the security review of PR #725
    '.terraform/terraform.tfstate', '.bundle/config', '.gradle/gradle.properties', '.m2/settings-security.xml', '.aider.conf.yml',
    '.gemini/oauth_creds.json', '.gemini/settings.json', '.codex/config.toml', '.continue/config.json', '.continue/config.yaml',
    '.roo/mcp.json', '.kiro/settings/mcp.json', '.amazonq/mcp.json', '.idea/dataSources.xml', '.idea/dataSources.local.xml',
    '.idea/webServers.xml', '.pulumi/credentials.json', '.databrickscfg', '.dbt/profiles.yml', '.zshrc', '.zshenv', '.zprofile',
    '.zlogin', '.bashrc', '.bash_profile', '.bash_login', '.profile', '.claude.json', '.gitconfig', '.serverlessrc', '.config/op/config',
    '.config/gws/token.json', '.config/rclone/rclone.conf', '.config/hub', '.config/glab-cli/config.yml', '.config/github-copilot/hosts.json',
    '.config/containers/auth.json', '.config/sops/age/keys.txt', '.cache/huggingface/token', '.kaggle/kaggle.json', '.fly/config.yml',
    '.mylogin.cnf', '.histfile', '.bash_history_old', '.zsh_history_backup', '.mongodb/mongosh/mongosh_repl_history'
  ])('keeps the sign-in file %s closed, at the root and at depth', (rel) => {
    expect(closedPathReason(rel, ROOT)).toBe('secret')
    expect(closedPathReason(`sub/${rel}`, ROOT)).toBe('secret')
    expect(closedPathReason(`sub\\${rel.replaceAll('/', '\\')}`, ROOT)).toBe('secret')
  })

  it.each([
    ['letter case', '.Docker/Config.JSON'],
    ['a stream', '.claude/settings.local.json::$DATA'],
    ['a stream named like a public key', 'id_ed25519:x.pub'],
    ['trailing dots and spaces', '.config./gh /hosts.yml'],
    ['an empty segment', '.docker//config.json'],
    ['a /. segment', '.docker/./config.json'],
    ['an invisible character', '.kub\u200ce/config']
  ])('closes a sign-in file behind %s', (_label, rel) => {
    expect(closedPathReason(rel, ROOT)).toBe('secret')
  })

  it.each([
    ['letter case', '.ENV'],
    ['letter case in a folder', '.Git/config'],
    ['letter case in an ending', 'A.PEM'],
    ['an NTFS stream', 'a.pem::$DATA'],
    ['an NTFS stream on a folder', '.git::$INDEX_ALLOCATION/config'],
    ['an ending behind a colon, an ordinary name on macOS and Linux', 'a:b.pem'],
    ['a trailing dot', '.npmrc.'],
    ['a trailing space', '.git /config'],
    ['dots and spaces, then a stream', 'a.pem. .::$DATA'],
    ['a second encoding', '%2Eenv'],
    ['an invisible character', '.g\u200cit/config'],
    ['a long s, which macOS reads as an s', '.aw\u017f/credentials'],
    ['a Kelvin sign, which lowercases to a k', 'a.\u212aey'],
    ['a full-width letter', '.\uff45nv'],
    ['a sharp s, which some disks read as ss', '.\u00dfh/config'],
    ['a capital sharp s', '.pgpa\u1e9e'],
    ['an i without a dot', '.g\u0131t/config'],
    ['a capital i with a dot', '.G\u0130T/config']
  ])('closes a name behind %s', (_label, rel) => {
    expect(closedPathReason(rel, ROOT)).toBe('secret')
  })

  it("closes Erfana's own folder, but not as a secret", () => {
    expect(closedPathReason('.erfana/settings.json', ROOT)).toBe('internal')
    expect(closedPathReason('sub/.Erfana./browser/x', ROOT)).toBe('internal')
    expect(closedPathReason('.erfana/.env', ROOT)).toBe('secret')
  })

  it.each([
    '', 'index.html', '.claude/report.html', '.local/a/b.css', '.page.html', '.gitignore', '.github/x.yml', 'my.git/x',
    'env/a.js', 'a.env.js', 'keys/a.txt', 'monkey', 'a.key.md', 'my_id_rsa', '100%.html', 'a:b.html', '.erfana-notes/x.html',
    '.idea/notes.html', '.terraform/readme.html', '.next/server/page.html', 'a..b/x.html', '.profile.html', 'stra\u00dfe.html',
    '.claude/settings.json', '.claude/reports/a.html', '.docker/readme.html', '.config/app/x.json', 'config.json', 'gh/x.html',
    'id_ed25519.pub', 'id_ecdsa.pub', 'id_dsa.pub', 'mcp.json', 'docs/history.html', '.my_history_report.html'
  ])('leaves %j open', (rel) => {
    expect(closedPathReason(rel, ROOT)).toBeNull()
  })

  it.each([
    ['/home/me/.claude', '.credentials.json'],
    ['/home/me/.claude', 'settings.local.json'],
    ['/home/me/.codex', 'auth.json'],
    ['/home/me/.config', 'gh/hosts.yml'],
    ['/home/me/.config/git', 'credentials'],
    ['C:\\Users\\me\\.Docker', 'Config.json'],
    ['/home/me/.aws', 'credentials'],
    ['/home/me/.aws', 'sso/cache/token.json'],
    ['/home/me/.ssh', 'config'],
    ['/home/me/.ssh', 'known_hosts'],
    ['/home/me/.kube', 'config'],
    ['/home/me/.azure', 'msal_token_cache.json'],
    ['/home/me/.config/gh', 'hosts.yml']
  ])('closes a sign-in file when the project %s is itself the listed folder', (root, rel) => {
    expect(closedPathReason(rel, root)).toBe('secret')
  })

  it.each([
    ['/home/me/.claude', 'report.html'],
    ['/home/me/.config/gh/docs', 'index.html'],
    ['/home/me/.config/gh', 'index.html'],
    ['/home/me/.ssh/site', 'index.html']
  ])('does not close a whole project because %s sits in a listed folder', (root, rel) => {
    expect(closedPathReason(rel, root)).toBeNull()
  })
})
