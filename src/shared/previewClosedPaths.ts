// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The project paths a preview never opens: the secret block list of spec 026
 * (026-FR-003, 026-FR-004), a second list of sign-in files, and Erfana's own
 * `.erfana` folders.
 *
 * Every other dot folder and dotfile is a file like any other. A page that may
 * reach a web host can send out what it reads, so this list is what keeps
 * secrets in, and every layer asks this one module: the protocol handler, the
 * links in a page, the watch set, the frame map and the eligibility check.
 *
 * It fails closed. A name is compared in a folded form that is wider than any
 * file system's own rule, so a name that only might reach a listed file is
 * refused too. It reads the path as text, so a caller with a file system must
 * ask twice: for the path as asked, and for the real path (links, 8.3 names).
 */

/** `secret`: one of the two lists, or a path that cannot be normalised. `internal`: Erfana's own data. */
export type ClosedPathReason = 'secret' | 'internal'

/** Whole names; a folder's name closes everything below it. */
const SECRET_NAMES: ReadonlySet<string> = new Set(['.git', '.aws', '.ssh', '.npmrc', '.yarnrc.yml', '.netrc'])
const SECRET_PREFIXES = ['.env', 'id_rsa'] as const
const SECRET_SUFFIXES = ['.pem', '.key', '.p12', '.pfx', '.crt', '.cer', '.der'] as const

/*
 * Not in 026-FR-003. These files hold sign-in data. No preview could read them
 * while every dot path was closed, and opening dot folders must not hand them to
 * a page. The owner decided on 2026-12-28 that they stay closed.
 */
const SIGN_IN_NAMES: ReadonlySet<string> = new Set([
  '.git-credentials', '.pypirc', '.pgpass', '.vault-token', '.mcp.json', '.kube', '.azure', '.gnupg',
  '.dev.vars', '.htpasswd', '.my.cnf', '.s3cfg', '.boto', '.dockercfg', '.terraformrc', '.sentryclirc',
  '.claude.json', '.gitconfig', '.mylogin.cnf', '.databrickscfg', '.kaggle', '.aider.conf.yml', '.serverlessrc',
  // Start files of a shell, where many people keep tokens
  '.zshrc', '.zshenv', '.zprofile', '.zlogin', '.bashrc', '.bash_profile', '.bash_login', '.profile',
  // Shell history that the pattern below does not name
  '.histfile', 'mongosh_repl_history', '.history', '.zhistory', 'fish_history', 'consolehost_history.txt', '.bash_sessions', '.zsh_sessions'
])
/**
 * Names in a row; the last one may be a file or a folder. The files of `.aws`, `.ssh`, `.kube`, `.azure` and `gh` are
 * named too: a project can be such a folder itself, and then only the row sees it.
 */
const SIGN_IN_PATHS = [
  ['.docker', 'config.json'],
  ['.claude', 'settings.local.json'],
  ['.claude', '.credentials.json'],
  ['.codex', 'auth.json'],
  ['.codex', 'config.toml'],
  ['.gemini', 'oauth_creds.json'],
  ['.gemini', 'settings.json'],
  ['.continue', 'config.json'],
  ['.continue', 'config.yaml'],
  ['.roo', 'mcp.json'],
  ['.kiro', 'settings', 'mcp.json'],
  ['.amazonq', 'mcp.json'],
  ['.vscode', 'mcp.json'],
  ['.vscode', 'sftp.json'],
  ['.cursor', 'mcp.json'],
  ['.idea', 'datasources.xml'],
  ['.idea', 'datasources.local.xml'],
  ['.idea', 'webservers.xml'],
  ['.cargo', 'credentials'],
  ['.cargo', 'credentials.toml'],
  ['.composer', 'auth.json'],
  ['.gem', 'credentials'],
  ['.m2', 'settings.xml'],
  ['.m2', 'settings-security.xml'],
  ['.gradle', 'gradle.properties'],
  ['.bundle', 'config'],
  ['.dbt', 'profiles.yml'],
  ['.streamlit', 'secrets.toml'],
  ['.terraform.d', 'credentials.tfrc.json'],
  ['.terraform', 'terraform.tfstate'],
  ['.pulumi', 'credentials.json'],
  ['.fly', 'config.yml'],
  ['.cache', 'huggingface', 'token'],
  ['.aws', 'credentials'],
  ['.aws', 'config'],
  ['.aws', 'sso'],
  ['.aws', 'cli'],
  ['.ssh', 'config'],
  ['.ssh', 'known_hosts'],
  ['.ssh', 'authorized_keys'],
  ['.kube', 'config'],
  ['.kube', 'cache'],
  ['.azure', 'msal_token_cache.json'],
  ['.azure', 'accesstokens.json'],
  ['.config', 'gh'],
  ['.config', 'gh', 'hosts.yml'],
  ['.config', 'op'],
  ['.config', 'gws'],
  ['.config', 'rclone'],
  ['.config', 'hub'],
  ['.config', 'glab-cli'],
  ['.config', 'github-copilot'],
  ['.config', 'sops'],
  ['.config', 'containers', 'auth.json'],
  ['.config', 'gcloud'],
  ['.config', 'git', 'credentials']
] as const
/** How many names over the project can belong to such a row. */
const LONGEST_PAIR = Math.max(...SIGN_IN_PATHS.map((path) => path.length)) - 1
/** `.bash_history`, `.zsh_history`, `.python_history` and the copies a shell leaves (`.bash_history-123.tmp`). */
const HISTORY_FILE = /^\.(?:[a-z_]+_history\b|(?:ba|z|k|fi)?sh_history|(?:python|psql|mysql|sqlite|node_repl|rediscli)_history)/
/** Private SSH keys by name; `id_rsa` is on the spec's list. The public half is no secret. */
const PRIVATE_KEY = /^id_(?:dsa|ecdsa|ed25519)(?!.*\.pub$)/

/** Holds the browser profile's signed files, page captures and the allowlist. */
const INTERNAL_FOLDER = '.erfana'

/** Callers decode a path once, so an escape that is left was encoded twice. */
const LEFT_OVER_ESCAPE = /%[0-9a-f]{2}/i
/** Characters some file systems (HFS+) skip when they compare names. */
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu
/** Accents: `.\u015fsh` is no listed name, but refusing one name too many is the safe side. */
const MARKS = /\p{M}/gu
/** Windows drops these at the end of a name. */
const TRAILING_DOTS_AND_SPACES = /[. ]+$/

/**
 * The spellings one name is checked under: the whole name, and the part before
 * a `:` (`.env::$DATA` is an NTFS stream of `.env`). Both, because on macOS and
 * Linux `a:b.pem` is an ordinary name whose end counts.
 */
function spellings(segment: string): string[] {
  // NFKC first: it turns look-alikes such as U+017F and the Kelvin sign into the letters a disk may match
  // The sharp s and the i without a dot (or with a mark) are letters that toLowerCase keeps and a disk may match
  const folded = segment
    .normalize('NFKD')
    .replace(MARKS, '')
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .toLowerCase()
    .replaceAll('\u00df', 'ss')
    .replaceAll('\u0131', 'i')
  return [folded, folded.split(':', 1)[0]].map((name) => name.replace(TRAILING_DOTS_AND_SPACES, ''))
}

function isSecretName(name: string): boolean {
  return (
    SECRET_NAMES.has(name) ||
    SECRET_PREFIXES.some((prefix) => name.startsWith(prefix)) ||
    SECRET_SUFFIXES.some((suffix) => name.endsWith(suffix))
  )
}

function isSignInName(name: string): boolean {
  return SIGN_IN_NAMES.has(name) || HISTORY_FILE.test(name) || PRIVATE_KEY.test(name)
}

/**
 * Whether the path runs through one of {@link SIGN_IN_PATHS}, at any depth. The
 * first `above` segments are folders over the project: a match has to end below
 * them, so `auth.json` is closed in a project that is `.codex` itself.
 */
function holdsSignInPath(segments: readonly string[][], above: number): boolean {
  return SIGN_IN_PATHS.some((path) =>
    segments.some(
      (_, start) =>
        start + path.length > above && path.every((name, offset) => segments[start + offset]?.includes(name))
    )
  )
}

/** Each name of a path under its spellings; empty names (`//`, `/./`) go, so that they cannot part two names that belong together. */
function segmentsOf(path: string): string[][] {
  return path.split(/[/\\]/).map(spellings).filter((names) => names[0] !== '')
}

/**
 * Why a preview may not open `rel`, or `null` when it may.
 *
 * @param rel - A path relative to the project root, decoded once, with either
 *   separator. Never an absolute path: a project may sit below a listed folder.
 * @param root - The project root. Only the folder pairs of the sign-in list look
 *   at its last names, because the project can be the first folder of a pair.
 */
export function closedPathReason(rel: string, root: string): ClosedPathReason | null {
  if (LEFT_OVER_ESCAPE.test(rel)) return 'secret'
  const segments = segmentsOf(rel)
  const above = segmentsOf(root).slice(-LONGEST_PAIR)
  const names = segments.flat()
  if (names.some((name) => isSecretName(name) || isSignInName(name)) || holdsSignInPath([...above, ...segments], above.length)) {
    return 'secret'
  }
  return names.includes(INTERNAL_FOLDER) ? 'internal' : null
}
