// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Dot folders in the HTML preview (spec 026, 026-FR-001 to 026-FR-004), on real
 * files through the real protocol handler, link router, watch set and frame map:
 * a dot folder works like any other, and no request, link or link target reaches
 * a file on the secret block list.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Session } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFrameFileMap } from './comments/frameFileMap'
import { routeLinkActivation, type PreviewLinkNavigationDeps } from './previewLinkNavigation'
import { confinePath } from './previewPathResolve'
import { attach } from './PreviewProtocolHandler'
import { createPreviewRequestKindLedger } from './PreviewRequestKindLedger'
import { createPreviewWatchCoordinator, type PreviewWatchCoordinatorDeps } from './PreviewWatchCoordinator'

vi.mock('../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

const TOKEN = 'deadbeefdeadbeefdeadbeefdeadbeef' // gitleaks:allow
const BASE = `erfana-preview://${TOKEN}`
const SECRET = 'TOP-SECRET-BYTES'

/** Every entry of 026-FR-003's list, as 026-AC-004 names them. */
const SECRET_FILES = [
  '.env', '.env.local', '.git/config', 'a.pem', 'a.key', 'a.p12', 'a.pfx', 'a.crt', 'a.cer', 'a.der', 'id_rsa',
  '.npmrc', '.yarnrc.yml', '.netrc', '.aws/credentials', '.ssh/config', 'sub/.env'
]

/** Sign-in files that are not in 026-FR-003 and stay closed until the owner decides. */
const SIGN_IN_FILES = [
  '.git-credentials', '.pypirc', '.pgpass', '.vault-token', '.mcp.json', '.kube/config', '.docker/config.json',
  '.claude/settings.local.json', '.config/gh/hosts.yml', '.config/gcloud/credentials.db', '.bash_history', '.zsh_history',
  'id_dsa', 'id_ecdsa', 'id_ed25519'
]
const CLOSED_FILES = [...SECRET_FILES, ...SIGN_IN_FILES]

let root: string
const recordFailure = vi.fn()
const recordDocumentFailure = vi.fn()
const recordFrameRefusal = vi.fn()

function write(rel: string, content: string): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), content)
}

/** What a page gets for an address, as the engine sends it: `resourceType` is the request's kind. */
async function request(path: string, resourceType = 'xhr'): Promise<{ status: number; body: string }> {
  const ledger = createPreviewRequestKindLedger()
  const handle = vi.fn()
  attach({ protocol: { handle, unhandle: vi.fn() } } as unknown as Session, {
    resolve: () => ({ realRoot: root, csp: "default-src 'none'; sandbox allow-scripts" }),
    recordFailure,
    recordDocumentFailure,
    recordFrameRefusal,
    ledger
  })
  const url = `${BASE}/${path}`
  ledger.note(url, resourceType)
  const isDocument = resourceType === 'mainFrame' || resourceType === 'subFrame'
  const headers = new Headers(isDocument ? {} : { 'user-agent': 'Mozilla/5.0 Electron' })
  const listener = handle.mock.calls[0][1] as (request: unknown) => Promise<Response>
  const response = await listener({ url, method: 'GET', headers })
  return { status: response.status, body: await response.text() }
}

beforeEach(() => {
  vi.clearAllMocks()
  // `.native`, as the registry resolves the root: a Windows 8.3 temp path expands
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'erfana-dot-')))
  for (const rel of CLOSED_FILES) write(rel, SECRET)
  write('.erfana/settings.json', SECRET)
  write('index.html', '<p>index</p>')
  write('.claude/report.html', '<p>report</p>')
  write('.claude/assets/style.css', 'body{}')
  write('.page.html', '<p>dotfile</p>')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('a dot folder is a folder like any other', () => {
  it.each([
    ['.claude/report.html', 'mainFrame', '<p>report</p>'],
    ['.claude/report.html', 'subFrame', '<p>report</p>'],
    ['.claude/assets/style.css', 'stylesheet', 'body{}'],
    ['.page.html', 'mainFrame', '<p>dotfile</p>']
  ])('serves %s as a %s', async (path, kind, body) => {
    expect(await request(path, kind)).toEqual({ status: 200, body })
    for (const record of [recordFailure, recordDocumentFailure, recordFrameRefusal]) expect(record).not.toHaveBeenCalled()
  })

  it('is watched, so a save there reloads the page; a secret file is not', async () => {
    const pool = { acquire: vi.fn(), release: vi.fn(async () => {}), recheck: vi.fn(), close: vi.fn(async () => {}) }
    const coordinator = createPreviewWatchCoordinator({
      realRoot: root,
      pool: pool as unknown as PreviewWatchCoordinatorDeps['pool'],
      onChanged: vi.fn()
    })
    const style = join(root, '.claude', 'assets', 'style.css')
    const result = await coordinator.setWatchSet([style, join(root, '.env')])
    expect(result.watched).toEqual([style])
    expect(result.dropped).toHaveLength(1)
    await coordinator.dispose()
  })

  it('takes comments: the frame map names its page as commentable', async () => {
    const map = createFrameFileMap({ token: TOKEN, realRoot: root, projectPath: root })
    map.navigated(1, `${BASE}/.claude/report.html`)
    expect(await map.fileOf(1)).toMatchObject({ displayPath: '.claude/report.html', commentable: true })
  })
})

describe('the secret block list (026-FR-003) and the sign-in files', () => {
  it.each(CLOSED_FILES)('refuses %s as a load, a frame and the page, and lists it', async (path) => {
    for (const kind of ['xhr', 'image', 'subFrame']) {
      expect(await request(path, kind), kind).toEqual({ status: 403, body: '' })
      expect(recordFrameRefusal, kind).toHaveBeenLastCalledWith('secret-file', `/${path}`)
    }
    expect(await request(path, 'mainFrame')).toEqual({ status: 403, body: '' })
    expect(recordDocumentFailure).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'secret-file', resourceUrlOrHost: `/${path}` })
    )
  })

  it.each([...CLOSED_FILES.map((path) => [path, 'secret-file']), ['.erfana/settings.json', 'excluded-path']])(
    'refuses a link to %s, listed as %s',
    async (path, type) => {
      const requestOpenFile = vi.fn()
      await followLink(path, { requestOpenFile })
      expect(requestOpenFile).not.toHaveBeenCalled()
      expect(recordFailure).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type, resourceUrlOrHost: path }))
    }
  )

  it('opens a link to a page in a dot folder, in place where the tab allows it', async () => {
    const requestOpenFile = vi.fn()
    await followLink('.claude/report.html', { requestOpenFile, runsAsPreview: async () => true })
    expect(requestOpenFile).toHaveBeenCalledExactlyOnceWith(
      'preview-1', join(root, '.claude', 'report.html'), null, 1, 'by-mode'
    )
    expect(recordFailure).not.toHaveBeenCalled()
  })

  it("keeps Erfana's own folder closed to a page", async () => {
    expect(await request('.erfana/settings.json')).toEqual({ status: 403, body: '' })
    expect(await confinePath(root, join(root, '.erfana', 'settings.json'), { allowBuildDirs: true })).toEqual({
      ok: false,
      reason: 'excluded'
    })
  })

  it('matches below the project only: a project inside a listed folder still previews', async () => {
    write('.ssh/project/page.html', '<p>inside</p>')
    root = join(root, '.ssh', 'project')
    expect(await request('page.html', 'mainFrame')).toEqual({ status: 200, body: '<p>inside</p>' })
    expect(await confinePath(root, join(root, 'page.html'))).toMatchObject({ ok: true })
    root = dirname(dirname(root))
  })
})

function followLink(path: string, deps: Partial<PreviewLinkNavigationDeps>): Promise<void> {
  const currentUrl = `${BASE}/index.html`
  return routeLinkActivation(
    { href: `${BASE}/${path}`, provenance: 'gesture' },
    { panelId: 'preview-1', token: TOKEN, realRoot: root, windowId: 1, currentUrl },
    { requestOpenFile: vi.fn(), loadSameFile: vi.fn(), openExternal: vi.fn(), recordFailure, ...deps }
  )
}

describe('the known ways around a block list (026-FR-004)', () => {
  it.each([
    ['another letter case', '.ENV'],
    ['another letter case in a folder', '.Git/config'],
    ['an NTFS stream', '.env::$DATA'],
    ['an NTFS stream of a key', 'a.pem::$DATA'],
    ['a trailing dot', 'a.pem.'],
    ['a trailing space', 'a.pem%20'],
    ['an encoded dot', '%2Eenv'],
    ['an encoded letter', '.%65nv'],
    ['a path encoded twice', '%252Eenv'],
    ['a /. segment', './.env'],
    ['a // segment', 'sub//../.env'],
    ['a query', '.env?x=1'],
    ['a fragment', '.env#x'],
    ['an encoded separator', 'sub%2F.env'],
    ['an encoded backslash', 'sub%5C..%5C.env'],
    ['a broken escape', '%E0%A4%A.env'],
    ['a lone percent sign', 'a%.env']
  ])('refuses %s (%s), and lists it as a secret file', async (_label, path) => {
    const { status, body } = await request(path)
    expect([400, 403]).toContain(status)
    expect(body).toBe('')
    expect(recordFrameRefusal).toHaveBeenCalledExactlyOnceWith('secret-file', expect.any(String))
  })

  it('refuses a Windows 8.3 short name', async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
    try {
      write('ENV~1', SECRET)
      expect(await request('ENV~1')).toEqual({ status: 403, body: '' })
    } finally {
      Object.defineProperty(process, 'platform', platform)
    }
    expect(recordFrameRefusal).toHaveBeenCalledExactlyOnceWith('secret-file', '/ENV~1')
  })

  it.each([
    ['a file', '.env', 'notes.txt', 'notes.txt'],
    ['a folder', '.git', 'docs', 'docs/config'],
    ['a dot folder', '.ssh', '.notes', '.notes/config'],
    ['a sign-in folder', '.kube', 'cluster', 'cluster/config']
  ])('refuses a harmless name that is a link to %s on the list, for a load and for a link', async (_label, target, link, path) => {
    symlinkSync(join(root, target), join(root, link), target === '.env' ? 'file' : 'dir')
    expect(await request(path)).toEqual({ status: 403, body: '' })
    expect(recordFrameRefusal).toHaveBeenCalledExactlyOnceWith('secret-file', `/${path}`)
    expect(await confinePath(root, join(root, path), { allowBuildDirs: true })).toEqual({ ok: false, reason: 'secret' })
  })

  it('refuses a listed name that is a link to a harmless file: the asked path counts too', async () => {
    mkdirSync(join(root, 'plain'))
    write('plain/config', 'fine')
    symlinkSync(join(root, 'plain'), join(root, 'sub', '.aws'), 'dir')
    expect(await request('sub/.aws/config')).toEqual({ status: 403, body: '' })
    expect(await confinePath(root, join(root, 'sub', '.aws', 'config'))).toEqual({ ok: false, reason: 'secret' })
  })
})
